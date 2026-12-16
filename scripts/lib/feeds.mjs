import { XMLParser } from "fast-xml-parser";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text", processEntities: false });

const txt = (v) => {
  if (v == null) return "";
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === "object") return txt(v["#text"] ?? v.name ?? "");
  return String(v);
};
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", pound: "£", euro: "€" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const strip = (s) => decode(decode(s.replace(/<!\[CDATA\[|\]\]>/g, "")).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

// Returns [{ title, summary, link, author, date }] for RSS 2.0 or Atom (YouTube) feeds.
export function parseFeed(xml) {
  const doc = parser.parse(xml);
  if (doc.rss?.channel) {
    return arr(doc.rss.channel.item).map((i) => ({
      title: strip(txt(i.title)),
      summary: strip(txt(i.description)).slice(0, 400),
      link: decode(txt(i.link) || txt(i.guid)).trim(),
      author: strip(txt(i["dc:creator"]) || txt(i.author)),
      date: new Date(txt(i.pubDate) || txt(i["dc:date"]) || Date.now()).toISOString(),
    }));
  }
  if (doc.feed) {
    return arr(doc.feed.entry).map((e) => {
      const links = arr(e.link);
      const link = links.find((l) => l["@rel"] === "alternate")?.["@href"] || links[0]?.["@href"] || "";
      return {
        title: strip(txt(e.title)),
        summary: strip(txt(e["media:group"]?.["media:description"]) || txt(e.summary)).slice(0, 400),
        link,
        author: strip(txt(e.author?.name) || txt(e.author)),
        date: new Date(txt(e.published) || txt(e.updated) || Date.now()).toISOString(),
      };
    });
  }
  if (doc["rdf:RDF"]) {
    return arr(doc["rdf:RDF"].item).map((i) => ({
      title: strip(txt(i.title)), summary: strip(txt(i.description)).slice(0, 400), link: txt(i.link),
      author: strip(txt(i["dc:creator"])), date: new Date(txt(i["dc:date"]) || Date.now()).toISOString(),
    }));
  }
  throw new Error("Not an RSS or Atom feed");
}

export async function fetchText(url, timeoutMs = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": "TransferGossipBot/0.1 (+https://o0magik0o.github.io/transfer-gossip/)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

// Journalists' own Bluesky posts, via the free public API. Only accounts with a valid Bluesky verification are read.
const BSKY = "https://public.api.bsky.app/xrpc/";
export async function fetchBluesky(accounts) {
  const items = [], status = [];
  const getJson = async (u) => JSON.parse(await fetchText(u, 15000));
  const verified = new Map();
  for (let i = 0; i < accounts.length; i += 25) {
    const q = accounts.slice(i, i + 25).map((a) => "actors=" + encodeURIComponent(a.handle)).join("&");
    const r = await getJson(BSKY + "app.bsky.actor.getProfiles?" + q);
    for (const p of r.profiles || []) verified.set(p.handle, p.verification?.verifiedStatus === "valid");
  }
  await Promise.all(accounts.map(async (a) => {
    const st = { id: "bsky-" + a.handle.split(".")[0], outlet: a.name + " (Bluesky)", ok: false, items: 0 };
    status.push(st);
    if (!verified.get(a.handle)) { st.error = "account not verified, skipped"; return; }
    try {
      const r = await getJson(BSKY + "app.bsky.feed.getAuthorFeed?filter=posts_no_replies&limit=30&actor=" + encodeURIComponent(a.handle));
      for (const f of r.feed || []) {
        if (f.reason) continue; // reposts of someone else
        const p = f.post, text = (p.record?.text || "").trim();
        if (!text) continue;
        const rkey = p.uri.split("/").pop();
        items.push({ account: a, text, link: `https://bsky.app/profile/${a.handle}/post/${rkey}`, date: p.record.createdAt || p.indexedAt });
        st.items++;
      }
      st.ok = true;
    } catch (e) { st.error = String(e.message || e).slice(0, 120); }
  }));
  return { items, status };
}
