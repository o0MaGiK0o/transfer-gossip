// Fetches every feed, extracts transfer claims, scores sources and writes the site's data.
// Usage: node scripts/update.mjs            (live feeds)
//        FIXTURES=test/fixtures node scripts/update.mjs   (local test files named <feed id>.xml)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseFeed, fetchText, fetchBluesky } from "./lib/feeds.mjs";
import { extract, extractAnnouncement, normName, setNotPlayers } from "./lib/extract.mjs";
import { buildSources, findConfirmations, scoreSources, buildStories, publicSources, sourceId } from "./lib/score.mjs";
import { ALL } from "./lib/clubs.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DATA = process.env.DATA_DIR || path.join(ROOT, "data");
const OUT = process.env.OUT_DIR || path.join(ROOT, "site", "data");
const FIX = process.env.FIXTURES;
const NOW = process.env.NOW ? Date.parse(process.env.NOW) : Date.now();
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "sources.json"), "utf8"));
setNotPlayers(JSON.parse(fs.readFileSync(path.join(ROOT, "config", "not-players.json"), "utf8")).names);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v));

// Premier League squads from the free Fantasy Premier League API, so we recognise current players.
async function loadPlayers() {
  const cache = path.join(DATA, "players.json");
  let raw = null;
  if (FIX && fs.existsSync(path.join(FIX, "fpl.json"))) raw = readJson(path.join(FIX, "fpl.json"));
  else if (!FIX) {
    try { raw = JSON.parse(await fetchText("https://fantasy.premierleague.com/api/bootstrap-static/", 30000)); }
    catch (e) { console.warn("FPL fetch failed, using cache:", e.message); }
  }
  let list;
  if (raw?.elements) {
    const teams = Object.fromEntries(raw.teams.map((t) => [t.id, t.short_name]));
    const POS = { 1: "Goalkeeper", 2: "Defender", 3: "Midfielder", 4: "Forward" };
    list = raw.elements.map((e) => ({ id: e.id, name: `${e.first_name} ${e.second_name}`, web: e.web_name, last: e.second_name, team: teams[e.team], pos: POS[e.element_type] || "" }));
    writeJson(cache, list);
  } else list = readJson(cache, []);
  const byName = new Map(), bySurname = new Map(), clash = new Set();
  for (const p of list) {
    byName.set(normName(p.name), p);
    const web = normName(p.web.replace(/\./g, ""));
    if (web.includes(" ")) byName.set(web, p);
    for (const s of new Set([normName(p.last), web])) {
      if (!s || s.length < 4) continue;
      if (bySurname.has(s) && bySurname.get(s).id !== p.id) clash.add(s); else bySurname.set(s, p);
    }
  }
  for (const s of clash) bySurname.delete(s);
  return { byName, bySurname, count: list.length };
}

async function main() {
  const players = await loadPlayers();
  // Raw headlines are kept (items.json) and re-read every run, so better reading rules apply to the past too.
  const items = readJson(path.join(DATA, "items.json"), []);
  const haveLink = new Set(items.map((i) => i.feed + "|" + i.link));
  const status = [];
  let added = 0;

  await Promise.all(cfg.feeds.map(async (feed) => {
    const st = { id: feed.id, outlet: feed.outlet, ok: false, items: 0 };
    status.push(st);
    try {
      const xml = FIX ? fs.readFileSync(path.join(FIX, feed.id + ".xml"), "utf8") : await fetchText(feed.url);
      const got = parseFeed(xml);
      st.ok = true; st.items = got.length;
      for (const it of got) {
        if (!it.title || !it.link || haveLink.has(feed.id + "|" + it.link)) continue;
        haveLink.add(feed.id + "|" + it.link); added++;
        items.push({ feed: feed.id, title: it.title, summary: it.summary.slice(0, 200), link: it.link, author: it.author, date: new Date(Math.min(Date.parse(it.date) || NOW, NOW)).toISOString() });
      }
    } catch (e) {
      st.error = String(e.message || e).slice(0, 120);
    }
  }));

  if (!FIX && cfg.bluesky?.length) {
    try {
      const bs = await fetchBluesky(cfg.bluesky);
      status.push(...bs.status);
      for (const b of bs.items) {
        if (haveLink.has("bsky|" + b.link)) continue;
        haveLink.add("bsky|" + b.link); added++;
        items.push({ feed: "bsky", author: b.account.name, title: b.text.slice(0, 400), summary: "", link: b.link, date: new Date(Math.min(Date.parse(b.date) || NOW, NOW)).toISOString() });
      }
    } catch (e) { status.push({ id: "bluesky", outlet: "Bluesky", ok: false, error: String(e.message || e).slice(0, 120) }); }
  }

  const claims = [];
  const bskyFeed = { id: "bsky", outlet: "Bluesky", kind: "Journalist", platform: "Bluesky" };
  const feedById = Object.fromEntries(cfg.feeds.map((f) => [f.id, f]));
  for (const it of items) {
    const feed = it.feed === "bsky" ? { ...bskyFeed, outlet: cfg.journalists[it.author]?.outlet || "Bluesky", tier: cfg.journalists[it.author]?.tier } : feedById[it.feed];
    if (!feed) continue;
    if (feed.club) { // official club channel: only clear signing announcements count
      const x = extractAnnouncement(it.title, feed.club, players);
      if (x) claims.push({ id: crypto.createHash("sha1").update(it.link + "|" + x.playerKey).digest("hex").slice(0, 16), feed: feed.id, outlet: feed.outlet, platform: feed.platform, author: "", src: "club-" + feed.club.toLowerCase(), title: it.title, link: it.link, date: it.date, official: true, ...x });
      continue;
    }
    if (/\bgossip\b/i.test(it.title) && feed.kind !== "Aggregator") continue; // round-ups of other papers' claims
    const segs = feed.platform === "Bluesky" ? it.title.split(/\n+|(?<=[.!?])\s+/).map((x) => x.replace(/https?:\/\/\S+|@[\w.-]+/g, "").trim()).filter((x) => x.length > 15).slice(0, 3)
      : feed.platform === "YouTube" && !/here we go/i.test(it.title) ? it.title.replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, "").split(/[!?+|:]|,\s|\s(?:and|AND|&)\s/).map((x) => x.trim()).filter((x) => x.length > 8) : [it.title];
    let author = feed.author || it.author || "";
    // Credit a tracked journalist named in the headline or summary, e.g. "David Ornstein's ..." in The Athletic.
    if (!feed.author) { const named = Object.keys(cfg.journalists).find((n) => (it.title + " " + it.summary).includes(n) && (!cfg.journalists[n].outlet || cfg.journalists[n].outlet === feed.outlet)); if (named) author = named; }
    author = author.replace(/^.*?@\S+\s*\((.*)\)\s*$/, "$1").replace(/\s+(at|in)\s+.*$/, "");
    author = author.split(/\s*(?:,| and | & |\|)\s*/)[0].replace(/^by\s+/i, "").trim();
    if (author.length > 40 || /\b(sport|staff|reporter|correspondent|agency|pa|reuters|media)\b/i.test(author)) author = "";
    for (const seg of segs) {
      const x = extract(seg, it.summary, players);
      if (!x) continue;
      // Bluesky posts are chattier than headlines: plain "interest" only counts when flagged as news.
      if (feed.platform === "Bluesky" && x.stage === "I" && !/🚨|\bEXCL|BREAKING/i.test(it.title)) continue;
      const id = crypto.createHash("sha1").update(it.link + "|" + x.playerKey).digest("hex").slice(0, 16);
      claims.push({ id, feed: feed.id, outlet: feed.outlet, platform: feed.platform, author, src: sourceId(feed, author), title: seg, link: it.link, date: it.date, ...x });
    }
  }
  // Surname-only mentions ("Nusa signs") join the full-name story when exactly one name fits.
  const fullKeys = [...new Set(claims.map((c) => c.playerKey).filter((k) => k.includes(" ")))];
  for (const c of claims) {
    if (c.playerKey.includes(" ") || c.playerKey.startsWith("fpl")) continue;
    const m = fullKeys.filter((k) => k.endsWith(" " + c.playerKey));
    if (m.length === 1) { const ref = claims.find((x) => x.playerKey === m[0]); c.playerKey = m[0]; c.player = ref.player; }
  }
  // Weak club announcements ("Welcome, X") need an earlier press claim about the same player.
  const pressKeys = new Set(claims.filter((c) => !c.official).map((c) => c.playerKey));
  for (let i = claims.length - 1; i >= 0; i--) if (claims[i].official && claims[i].weak && !pressKeys.has(claims[i].playerKey)) claims.splice(i, 1);
  const pruned = items.filter((i) => NOW - Date.parse(i.date) < 800 * 864e5);

  // Same source, same player, same stage within two days: keep the earliest.
  claims.sort((a, b) => a.date.localeCompare(b.date));
  const recentKey = {};
  const kept = claims.filter((c) => {
    if (NOW - Date.parse(c.date) > 800 * 864e5) return false;
    const k = c.src + "|" + c.playerKey + "|" + c.stage + "|" + c.to;
    const prev = recentKey[k];
    if (prev && Date.parse(c.date) - Date.parse(prev.date) < 2 * 864e5) return false;
    recentKey[k] = c;
    return true;
  });

  const sources = buildSources(kept, cfg);
  const confirmations = findConfirmations(kept, cfg);
  scoreSources(kept, sources, confirmations, NOW);
  const stories = buildStories(kept, sources, confirmations, NOW);
  const used = new Set(stories.flatMap((s) => s.c.map((c) => c.src)));
  const clubs = Object.fromEntries(Object.values(ALL).map((c) => [c.code, [c.name, c.color, c.pl ? 1 : 0]]));

  writeJson(path.join(DATA, "items.json"), pruned);
  writeJson(path.join(OUT, "stories.json"), {
    generated: new Date(NOW).toISOString(), clubs, stories,
    sources: publicSources(sources),
    feeds: status.sort((a, b) => a.id.localeCompare(b.id)),
    stats: { claims: kept.length, settled: confirmations.length, players: players.count },
  });
  console.log(`feeds ok ${status.filter((s) => s.ok).length}/${status.length}, new headlines ${added}, headlines kept ${pruned.length}, claims ${kept.length}, stories ${stories.length}, confirmed ${confirmations.length}`);
  for (const s of status) if (!s.ok) console.log(`  ! ${s.id}: ${s.error}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
