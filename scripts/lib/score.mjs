// Trust scores (per source) and likelihood (per story), following the approved trust score design.
import { normName } from "./extract.mjs";

export const STAGE_W = { I: 0.25, T: 0.5, A: 1, D: 1.5, N: 0.75 };
const RANK = { I: 1, T: 2, A: 4, D: 5, N: 3 };
const K = 7; // how strongly a new source is pulled toward its starting tier
const HALF_LIFE_DAYS = 730;
const PROVISIONAL_UNDER = 15;
const SETTLE_WITHIN_DAYS = 200;
const EXPIRE_AFTER_DAYS = 150;
const DAY = 864e5;

// Only clear completion wording from a confirming outlet counts as official confirmation.
export const CONFIRM_RE = /\b(complete(s|d)? (his |a |the )?(move|transfer|signing|loan|switch)|completes signing|sign(s|ed)? for|has signed|have signed|joins?|joined|confirm(s|ed)? (the )?(signing|arrival|deal)|unveil(s|ed)?|officially)\b/i;
const HEDGE_RE = /\b(set to|close to|could|would|poised|nearing|verge|expected|likely|wants?|agree|talks|bid|medical|here we go)\b/i;

export const sourceId = (feed, author) => (author ? "j-" + normName(author).replace(/[^a-z]+/g, "-") : "o-" + feed.id.replace(/-.*/, ""));

export function buildSources(claims, cfg) {
  const prior = cfg.tierPrior;
  const src = {};
  for (const c of claims) {
    const feed = cfg.feeds.find((f) => f.id === c.feed) || { id: c.feed, outlet: c.outlet || c.feed, tier: null, kind: "Media", platform: "Article" };
    const id = c.src;
    if (!src[id]) {
      const j = c.author ? cfg.journalists[c.author] : null;
      const tier = j?.tier ?? feed.tier;
      src[id] = {
        id, name: c.author || feed.outlet, outlet: c.author && c.author !== feed.outlet ? feed.outlet : "",
        role: j?.role || (c.author ? "Writer" : feed.kind === "Aggregator" ? "Rumour round-up" : "News desk"),
        kind: feed.kind === "Aggregator" ? "Aggregator" : c.author ? "Journalist" : "Media outlet",
        tier, prior: tier ? prior[tier] : prior.unrated, plat: new Set(), outlets: new Set(), aggregator: feed.kind === "Aggregator",
      };
    }
    src[id].plat.add(c.platform || feed.platform || "Article");
    src[id].outlets.add(c.outlet || feed.outlet);
    if (c.official) Object.assign(src[id], { name: feed.outlet, kind: "Official", role: "Official club channel", official: true, outlet: "" });
  }
  // Every outlet we read and every named journalist we track is listed, even before their first claim.
  for (const feed of cfg.feeds) {
    const id = feed.club ? "club-" + feed.club.toLowerCase() : feed.author ? sourceId(feed, feed.author) : sourceId(feed, "");
    if (feed.club && !src[id]) { src[id] = { id, name: feed.outlet, outlet: "", role: "Official club channel", kind: "Official", official: true, tier: null, prior: 100, plat: new Set([feed.platform]), outlets: new Set([feed.outlet]), aggregator: false }; continue; }
    if (src[id]) continue;
    src[id] = { id, name: feed.author || feed.outlet, outlet: "", role: feed.author ? cfg.journalists[feed.author]?.role || "Journalist" : feed.kind === "Aggregator" ? "Rumour round-up" : "News desk",
      kind: feed.kind === "Aggregator" ? "Aggregator" : feed.author ? "Journalist" : "Media outlet", tier: feed.tier, prior: prior[feed.tier] ?? prior.unrated,
      plat: new Set([feed.platform || "Article"]), outlets: new Set([feed.outlet]), aggregator: feed.kind === "Aggregator" };
  }
  for (const [name, j] of Object.entries(cfg.journalists)) {
    const id = sourceId({ id: "x" }, name);
    if (src[id]) continue;
    src[id] = { id, name, outlet: j.outlet || "", role: j.role, kind: "Journalist", tier: j.tier, prior: prior[j.tier], plat: new Set(["Article"]), outlets: new Set(j.outlet ? [j.outlet] : []), aggregator: false };
  }
  return src;
}

export function findConfirmations(claims, cfg) {
  const confirming = new Set(cfg.feeds.filter((f) => f.confirms).map((f) => f.id));
  const out = [];
  for (const c of claims) {
    if (!confirming.has(c.feed) || c.stage !== "D" || !c.to) continue;
    if (!c.official && (!CONFIRM_RE.test(c.title) || HEDGE_RE.test(c.title))) continue;
    out.push({ playerKey: c.playerKey, to: c.to, date: c.date, claimId: c.id, by: c.outlet });
  }
  // Earliest confirmation per player+club.
  const best = {};
  for (const x of out) { const k = x.playerKey + "|" + x.to; if (!best[k] || x.date < best[k].date) best[k] = x; }
  return Object.values(best);
}

// Decides hit / miss / pending for each claim, then turns hits into trust scores.
export function scoreSources(claims, sources, confirmations, now = Date.now()) {
  const byPlayer = {};
  for (const x of confirmations) (byPlayer[x.playerKey] ||= []).push(x);
  const confirmIds = new Set(confirmations.map((x) => x.claimId));
  const sorted = [...claims].sort((a, b) => a.date.localeCompare(b.date));
  const seen = {}; // earliest claim per player+club+stage, to spot repeaters

  for (const c of sorted) {
    c.outcome = "pending";
    if (confirmIds.has(c.id) || c.official) { c.outcome = "official"; continue; }
    const t = Date.parse(c.date);
    const conf = (byPlayer[c.playerKey] || []).filter((x) => Date.parse(x.date) >= t - DAY && Date.parse(x.date) - t < SETTLE_WITHIN_DAYS * DAY);
    const same = conf.find((x) => x.to === c.to);
    const other = conf.find((x) => x.to !== c.to);
    if (same) c.outcome = c.stage === "N" ? "miss" : "hit";
    else if (other) c.outcome = c.stage === "N" ? "hit" : c.stage === "I" ? "void" : "miss";
    else if (now - t > EXPIRE_AFTER_DAYS * DAY) c.outcome = c.stage === "A" || c.stage === "D" ? "miss" : "void";

    const key = c.playerKey + "|" + c.to;
    const earlier = seen[key]?.find((e) => e.src !== c.src && RANK[e.stage] >= RANK[c.stage] && t - Date.parse(e.date) > 6 * 3600e3);
    c.repeat = !!earlier;
    (seen[key] ||= []).push(c);
  }

  for (const s of Object.values(sources)) Object.assign(s, { w: 0, hitW: 0, rates: { I: [0, 0], T: [0, 0], A: [0, 0], D: [0, 0] }, claims: 0 });
  for (const c of sorted) {
    const s = sources[c.src];
    if (!s) continue;
    s.claims++;
    if (c.outcome !== "hit" && c.outcome !== "miss") continue;
    const age = (now - Date.parse(c.date)) / DAY;
    const w = STAGE_W[c.stage] * Math.pow(0.5, age / HALF_LIFE_DAYS) * (c.repeat ? 0.25 : 1) * (s.aggregator ? 0 : 1);
    s.w += w;
    if (c.outcome === "hit") s.hitW += w;
    if (s.rates[c.stage]) { s.rates[c.stage][1]++; if (c.outcome === "hit") s.rates[c.stage][0]++; }
  }
  for (const s of Object.values(sources)) {
    if (s.official) { s.score = 100; s.settled = 0; s.provisional = false; continue; }
    s.score = Math.round((K * s.prior + 100 * s.hitW) / (K + s.w));
    s.settled = Math.round(s.w * 10) / 10;
    s.provisional = s.w < PROVISIONAL_UNDER;
  }
}

const FEE_RE = /(£|€|\$)\s?(\d+(?:\.\d+)?)\s?(m\b|million|bn|billion)/i;
const fee = (t) => { const m = t.match(FEE_RE); return m ? `${m[1]}${m[2]}${/^b/i.test(m[3]) ? "bn" : "m"}` : ""; };

export function buildStories(claims, sources, confirmations, now = Date.now(), days = 30) {
  const recent = claims.filter((c) => now - Date.parse(c.date) < days * DAY);
  const trusted = (s) => s && (s.official || (s.score >= 50 && !s.aggregator));
  const groups = {};
  for (const c of recent) (groups[c.playerKey] ||= []).push(c);
  const stories = [];
  for (const [key, cs] of Object.entries(groups)) {
    cs.sort((a, b) => b.date.localeCompare(a.date));
    const conf = confirmations.filter((x) => x.playerKey === key && now - Date.parse(x.date) < days * DAY).sort((a, b) => b.date.localeCompare(a.date))[0];
    const pos = cs.filter((c) => c.stage !== "N");
    const tPos = pos.filter((c) => trusted(sources[c.src]));
    const rankOf = (c) => RANK[c.stage] * 1000 + (sources[c.src]?.score || 0);
    const best = [...(tPos.length ? tPos : pos)].sort((a, b) => rankOf(b) - rankOf(a))[0];
    const to = conf?.to || best?.to || cs.find((c) => c.to)?.to || null;
    const from = cs.find((c) => c.from && c.from !== to)?.from || null;
    let lv, pct;
    if (conf) { lv = "Official"; pct = 100; }
    else if (!best) { lv = "Speculative"; pct = 8; } // only "deal off" claims
    else {
      const s = sources[best.src];
      const base = { I: 22, T: 42, A: 72, D: 84 }[best.stage];
      const backers = new Set(tPos.filter((c) => c.to === best.to && c.src !== best.src && RANK[c.stage] >= 2).map((c) => c.src)).size;
      pct = Math.round(base * (0.55 + 0.45 * (s.score / 85)) + Math.min(18, backers * 6));
      if (!trusted(s)) pct = Math.min(pct, 34);
      pct = Math.max(3, Math.min(97, pct));
      const neg = cs.find((c) => c.stage === "N" && c.to === best.to && trusted(sources[c.src]) && c.date > best.date);
      const rival = tPos.find((c) => c.to && c.to !== best.to && RANK[c.stage] >= 4);
      if ((neg && RANK[best.stage] >= 4) || (rival && RANK[best.stage] >= 4)) { lv = "Disputed"; pct = 50; }
      else {
        if (neg) pct = Math.min(pct, 20);
        lv = pct >= 80 ? "Very likely" : pct >= 60 ? "Likely" : pct >= 35 ? "Possible" : "Speculative";
      }
    }
    // First reported: earliest non-aggregator claim about this move.
    const firstC = [...cs].reverse().find((c) => c.stage !== "N" && !sources[c.src]?.aggregator && (!to || c.to === to));
    stories.push({
      id: key.replace(/[^a-z0-9]+/gi, "-"), p: cs.find((c) => c.playerKey === key).player, pos: cs.find((c) => c.pos)?.pos || "",
      from, to, fee: cs.map((c) => fee(c.title)).find(Boolean) || "", lv, pct, upd: cs[0].date,
      conf: conf ? { by: conf.by, date: conf.date } : null,
      c: cs.slice(0, 25).map((c) => ({ src: c.src, st: conf && c.id === conf.claimId ? "O" : c.stage, tx: c.title, d: c.date, pl: c.platform, link: c.link, to: c.to, first: c === firstC ? 1 : 0, out: c.outcome })),
    });
  }
  return stories.sort((a, b) => b.upd.localeCompare(a.upd));
}

export function publicSources(sources) {
  return Object.values(sources).map((s) => ({
    id: s.id, name: s.name, role: s.role, outlet: s.outlet, kind: s.kind, plat: [...s.plat].join(", "), outlets: [...s.outlets],
    score: s.score, prior: s.prior, tier: s.tier, settled: s.settled, provisional: s.provisional, aggregator: s.aggregator, official: !!s.official, claims: s.claims,
    rates: Object.fromEntries(Object.entries(s.rates).map(([k, [h, n]]) => [k, n >= 3 ? Math.round((100 * h) / n) : null])),
  }));
}
