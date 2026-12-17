// Transfer Gossip front end. Reads data/stories.json, written several times an hour by the GitHub Action.
(async () => {
const $ = (i) => document.getElementById(i);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

$("list").innerHTML = `<div class="loading">Loading the latest transfer news…</div>`;
let D;
try {
  const r = await fetch("data/stories.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" });
  D = await r.json();
} catch (e) {
  $("list").innerHTML = `<div class="empty"><strong>Couldn't load the news.</strong><br>Please refresh in a minute.</div>`;
  return;
}

const CLUBS = D.clubs; // code -> [name, colour, isPL]
const NOW = Date.now();
const LV = ["Official", "Very likely", "Likely", "Possible", "Speculative", "Disputed"];
const STAGES = { I: "Interest", T: "Talks or bid", A: "Agreement", D: "Done deal", N: "Deal off", O: "Confirmed" };
const S = D.sources;
const SRC = Object.fromEntries(S.map((s) => [s.id, s]));
const ST = D.stories.map((s) => ({ ...s, upd: Math.max(0, Math.round((NOW - Date.parse(s.upd)) / 6e4)), c: s.c.map((c) => ({ ...c, m: Math.max(0, Math.round((NOW - Date.parse(c.d)) / 6e4)) })) }));

const clubName = (c) => (c ? CLUBS[c]?.[0] || c : "Unknown club");
const clubCol = (c) => (c && CLUBS[c]?.[1]) || "#6b7470";
const crest = (c, sz) => `<span class="crest" style="background:${clubCol(c)}${sz ? `;width:${sz}px;height:${sz}px` : ""}" aria-hidden="true">${esc(c ? c.slice(0, 3) : "?")}</span>`;
const src = (id) => SRC[id] || { id, name: id, kind: "Unknown", score: 40, provisional: true, settled: 0, rates: {}, plat: "", outlets: [] };
const band = (s) => s >= 85 ? ["Gold standard", "--t-gold"] : s >= 70 ? ["Reliable", "--t-grn"] : s >= 50 ? ["Mixed", "--t-amb"] : s >= 30 ? ["Often wrong", "--t-org"] : ["Low track record", "--t-red"];
let store = {}; try { store = JSON.parse(localStorage.getItem("tg") || "{}"); } catch (e) {}
const save = () => { try { localStorage.setItem("tg", JSON.stringify(store)); } catch (e) {} };
store.r = store.r || {}; store.pred = store.pred || {}; store.flag = store.flag || {};

// Shared reader ratings (Supabase, see supabase/schema.sql). Each browser gets an invisible
// anonymous sign-in, so one reader counts once per source and can change their stars.
// Without config, or offline, stars stay on this device and sync later.
const SB = window.TG_SUPABASE || {}, SHARED = !!(SB.url && SB.key), MIN_READERS = 3;
let RS = {}; // source id -> { avg, n }
store.rq = store.rq || {}; // stars waiting to be sent
const sbFetch = (p, o = {}, tok) => fetch(SB.url.replace(/\/+$/, "") + p, { ...o, headers: { apikey: SB.key, "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}), ...(o.headers || {}) } });
async function sbSession() {
  const s = store.sb, now = Date.now() / 1000;
  if (s?.at && s.exp > now + 60) return s;
  let r = s?.rt ? await sbFetch("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: s.rt }) }) : null;
  if (!r || (r.status >= 400 && r.status < 500)) r = await sbFetch("/auth/v1/signup", { method: "POST", body: JSON.stringify({ data: {} }) });
  if (!r.ok) throw new Error("Sign-in failed: " + r.status);
  const j = await r.json();
  store.sb = { at: j.access_token, rt: j.refresh_token, exp: j.expires_at || Math.floor(now) + (j.expires_in || 3600), uid: j.user?.id };
  save(); return store.sb;
}
async function sendStars() {
  const ids = Object.keys(store.rq); if (!ids.length) return;
  const s = await sbSession();
  const r = await sbFetch("/rest/v1/ratings?on_conflict=source_id,user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(ids.map((id) => ({ source_id: id, user_id: s.uid, stars: store.rq[id] }))) }, s.at);
  if (r.status === 401) { store.sb.exp = 0; save(); }
  if (!r.ok) throw new Error("Saving stars failed: " + r.status);
  ids.forEach((id) => { if (store.rq[id] === store.r[id]) delete store.rq[id]; }); save();
}
async function loadRatings() {
  const r = await sbFetch("/rest/v1/rpc/rating_summary", { method: "POST", body: "{}" });
  if (r.ok) RS = Object.fromEntries((await r.json()).map((x) => [x.source_id, { avg: +x.avg, n: +x.n }]));
}
const readers = (s) => { const c = RS[s.id]; return c && c.n >= MIN_READERS ? c : null; };
const shield = (s, cls = "", lbl = true) => {
  if (s.official) return `<span class="sh off ${cls}" style="--sc:var(--c-off)" title="Official club source"><b>✓</b>${lbl ? "<span>Official</span>" : ""}</span>`;
  const sc = s.score, [l, c] = band(sc);
  return s.provisional
    ? `<span class="sh prov ${cls}" title="Starting estimate: not enough settled claims yet"><b>${sc}</b>${lbl ? "<span>New source</span>" : ""}</span>`
    : `<span class="sh ${cls}" style="--sc:var(${c})" title="${l}"><b>${sc}</b>${lbl ? `<span>${l}</span>` : ""}</span>`;
};
const trusted = (s) => s.official || (!s.aggregator && s.score >= 50);
const ago = (m) => m < 1 ? "just now" : m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
const LC = { Official: "--c-off", "Very likely": "--c-vl", Likely: "--c-l", Possible: "--c-p", Speculative: "--c-s", Disputed: "--c-d" };
const lc = (l) => `var(${LC[l]})`;
const topLv = ["Official", "Very likely", "Likely", "Possible", "Disputed"];
const avCols = ["#0b5a37", "#7a3fb0", "#1f63c6", "#c2410c", "#0f766e", "#9d174d", "#4d7c0f", "#b45309"];
const av = (s) => { const i = [...s.id].reduce((a, c) => a + c.charCodeAt(0), 0); const ini = s.name.replace(/[^\p{L} ]/gu, "").split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?"; return `<span class="av" style="background:${avCols[i % avCols.length]}">${esc(ini)}</span>`; };
const ring = (s, size = 72) => {
  const r = 15, C = 2 * Math.PI * r; let arcs;
  if (s.lv === "Disputed") arcs = `<circle cx="18" cy="18" r="${r}" fill="none" stroke="var(--c-vl)" stroke-width="5" stroke-dasharray="${C * .47} ${C}"/><circle cx="18" cy="18" r="${r}" fill="none" stroke="var(--c-d)" stroke-width="5" stroke-dasharray="${C * .47} ${C}" stroke-dashoffset="${-C * .5}"/>`;
  else arcs = `<circle cx="18" cy="18" r="${r}" fill="none" stroke="${lc(s.lv)}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C * s.pct / 100} ${C}"/>`;
  const v = s.lv === "Official" ? "✓" : s.lv === "Disputed" ? "?" : s.pct + "%";
  return `<span class="ring" style="width:${size}px;height:${size}px" role="img" aria-label="${s.lv}${s.lv === "Official" || s.lv === "Disputed" ? "" : ", " + s.pct + "% likely"}"><svg viewBox="0 0 36 36" style="width:${size}px;height:${size}px"><circle cx="18" cy="18" r="${r}" fill="none" stroke="var(--line)" stroke-width="5"/>${arcs}</svg><span class="rv" style="color:${lc(s.lv)}"><span>${v}<small>${s.lv === "Official" ? "Done" : s.lv === "Disputed" ? "Split" : "likely"}</small></span></span></span>`;
};
const arrow = `<svg width="22" height="14" viewBox="0 0 22 14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 7h19M14 1l6 6-6 6"/></svg>`;

let st = { trusted: true, clubs: [], q: "", lvl: "", stype: "" };
const ORDER = { O: 6, D: 5, A: 4, N: 3, T: 2, I: 1 };
function bestClaim(s) { return [...s.c].filter((c) => !st.trusted || trusted(src(c.src)) || c.st === "O").sort((a, b) => (b.st === "O") - (a.st === "O") || (trusted(src(b.src)) - trusted(src(a.src))) || (ORDER[b.st] - ORDER[a.st]) || (src(b.src).score - src(a.src).score))[0]; }
const sub = (s) => [s.pos, ago(s.upd)].filter(Boolean).join(" · ");
const deal = (s) => `${s.from ? `${crest(s.from)}<span class="cn">${esc(clubName(s.from))}</span><span class="ar">${arrow}</span>` : ""}${crest(s.to)}<span class="cn">${esc(clubName(s.to))}</span>${s.fee ? `<span class="feepill">${esc(s.fee)}</span>` : ""}`;
function card(s) {
  const dim = !topLv.includes(s.lv); const b = bestClaim(s); const bs = b && src(b.src);
  const others = s.c.filter((c) => c !== b); const vis = others.filter((c) => !st.trusted || trusted(src(c.src))), hid = others.length - vis.length;
  return `<article class="sc${dim ? " dim" : ""}" style="--lc:${lc(s.lv)}">
  <button data-story="${s.id}" aria-label="Open story: ${esc(s.p)}, ${s.lv}"><div class="scr"><div>
   <div class="lvtag"><i></i>${s.lv}</div><h3>${esc(s.p)}</h3><div class="sub">${esc(sub(s))}</div>
   <div class="deal">${deal(s)}</div>
  </div>${ring(s)}</div></button>
  ${b ? `<div class="best">${shield(bs, "sm", false)}<div class="bt"><strong>${esc(bs.name)}</strong><span class="tags"><span class="stg">${STAGES[b.st]}</span>${b.first ? '<span class="first">First</span>' : ""}</span><div class="q">${esc(b.tx)}</div></div></div>` : ""}
  <button class="foot" data-story="${s.id}" tabindex="-1"><span class="stack">${vis.slice(0, 4).map((c) => av(src(c.src))).join("")}</span><span>${vis.length ? `+${vis.length} more report${vis.length > 1 ? "s" : ""}` : "Only report so far"}${hid ? ` · ${hid} hidden` : ""}</span><span class="go">Full story ›</span></button>
  </article>`;
}
function filtered() {
  const q = st.q.trim().toLowerCase();
  return ST.filter((s) => (!st.clubs.length || st.clubs.includes(s.from) || st.clubs.includes(s.to)) && (!q || s.p.toLowerCase().includes(q) || clubName(s.to).toLowerCase().includes(q) || clubName(s.from).toLowerCase().includes(q)) && (!st.lvl || s.lv === st.lvl));
}
// Trusted only: Possible or above, and at least one report from a source scoring 50+.
const okTrusted = (s) => topLv.includes(s.lv) && s.c.some((c) => trusted(src(c.src)));
function renderFeed() {
  const base = filtered(); const shown = base.filter((s) => !st.trusted || okTrusted(s)).sort((a, b) => a.upd - b.upd); const hidden = base.length - shown.length;
  $("nt").textContent = base.filter(okTrusted).length; $("na").textContent = base.length;
  $("m-t").setAttribute("aria-pressed", st.trusted); $("m-a").setAttribute("aria-pressed", !st.trusted);
  $("hint").innerHTML = st.trusted ? (hidden ? `${hidden} lower-confidence ${hidden > 1 ? "stories" : "story"} hidden. <button id="showall">Show all rumours</button>` : "Showing stories at Possible or above, from sources scoring 50+.") : "Showing every rumour. Faded cards are unlikely or come only from low-rated sources.";
  $("showall")?.addEventListener("click", () => { st.trusted = false; renderFeed(); });
  const latest = st.trusted && !shown.length && base.length ? [...base].sort((a, b) => a.upd - b.upd).slice(0, 6) : [];
  $("list").innerHTML = shown.length ? shown.map(card).join("") : latest.length
    ? `<div class="empty" style="margin-bottom:14px"><strong>Nothing from trusted sources is at Possible or above yet.</strong><br>That's normal before the window opens. Here are the latest rumours, faded because they're less certain.</div>` + latest.map(card).join("") + `<p class="hint"><button id="showall2">See all ${base.length} rumours</button></p>`
    : `<div class="empty"><strong>No stories match.</strong><br>${ST.length ? "Try another club, clear the search or switch to All rumours." : "No Premier League transfer stories in the last 30 days yet. Check back soon."}</div>`;
  $("showall2")?.addEventListener("click", () => { st.trusted = false; renderFeed(); });
  document.querySelectorAll("#clubs .cb").forEach((b) => b.setAttribute("aria-pressed", b.dataset.c === "ALL" ? !st.clubs.length : st.clubs.includes(b.dataset.c)));
  document.querySelectorAll("#lvls .lp").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.l || "") === st.lvl));
}
function renderStatic() {
  const pl = Object.keys(CLUBS).filter((c) => CLUBS[c][2]).sort((a, b) => CLUBS[a][0].localeCompare(CLUBS[b][0]));
  $("clubs").innerHTML = `<button class="cb" data-c="ALL"><span class="crest all">ALL</span>All</button>` + pl.map((c) => `<button class="cb" data-c="${c}">${crest(c)}${esc(CLUBS[c][0])}</button>`).join("");
  $("lvls").innerHTML = `<button class="lp" data-l="">Any</button>` + LV.map((l) => `<button class="lp" data-l="${l}" style="color:${lc(l)}"><i style="background:${lc(l)}"></i><span style="color:var(--ink)">${l}</span></button>`).join("");
  const LD = { Official: "Announced by the club, or reported as completed by BBC Sport or Sky Sports", "Very likely": "80% or more", Likely: "60 to 79%", Possible: "35 to 59%", Speculative: "Under 35%", Disputed: "Trusted sources disagree" };
  const lg = LV.map((l) => `<div><i style="background:${lc(l)}"></i><strong>${l}</strong><span class="fine">${LD[l]}</span></div>`).join(""); $("legend").innerHTML = lg; $("legend2").innerHTML = lg;
  $("bands").innerHTML = [[92, "85+"], [77, "70 to 84"], [60, "50 to 69"], [40, "30 to 49"], [18, "Under 30"]].map(([v, r]) => `<div>${shield({ score: v })}<span>${r}</span></div>`).join("") + `<div>${shield({ score: 58, provisional: true })}<span>New: starting estimate</span></div>`;
  const hot = ST.filter((s) => s.lv === "Official" || s.lv === "Very likely").sort((a, b) => b.pct - a.pct || a.upd - b.upd).slice(0, 12);
  $("rail").innerHTML = hot.length ? hot.map((s) => `<button class="hc" data-story="${s.id}" style="background:linear-gradient(135deg,${clubCol(s.to)} 0%,${clubCol(s.to)}cc 55%,#0008 140%)"><span class="lv">${s.lv === "Official" ? "✓ Official" : "Very likely · " + s.pct + "%"}</span>${s.fee ? `<span class="fee">${esc(s.fee)}</span>` : ""}<div><h3>${esc(s.p)}</h3><div class="mv">${s.from ? `${crest(s.from, 30)}${esc(clubName(s.from))} ${arrow} ` : ""}${crest(s.to, 30)}${esc(clubName(s.to))}</div></div></button>`).join("") : `<p style="opacity:.8;margin:0">Nothing close to done yet. Big moves will appear here.</p>`;
  if (!hot.length) $("prev").parentElement.hidden = true;
  const t = new Date(), o = new Date(t.getFullYear() + (t.getMonth() === 11 ? 1 : 0), 0, 1), d = Math.ceil((o - t) / 864e5);
  $("cnt").innerHTML = t.getMonth() === 11 ? `<b>${d}</b>day${d > 1 ? "s" : ""} until the January window opens` : `<b>${ST.length}</b>live stor${ST.length === 1 ? "y" : "ies"}`;
  const okFeeds = D.feeds.filter((f) => f.ok);
  const outlets = [...new Set(okFeeds.map((f) => f.outlet))];
  const mins = Math.round((NOW - Date.parse(D.generated)) / 6e4);
  $("upd").textContent = `${ST.length} stor${ST.length === 1 ? "y" : "ies"} from ${outlets.length} outlet${outlets.length === 1 ? "" : "s"} · updated ${ago(mins)}`;
  $("feeds").innerHTML = [...new Set(D.feeds.map((f) => f.outlet))].map((o) => { const fs = D.feeds.filter((f) => f.outlet === o); const ok = fs.some((f) => f.ok); return `<div class="feedrow"><span>${esc(o)}</span><span>${ok ? "✓ reading" : "Not reachable right now"}</span></div>`; }).join("");
  if (store.tipHidden) $("tip").hidden = true;
}
const myStars = (s) => store.r[s.id] || 0;
function renderSide() {
  const row = (s) => { const r = myStars(s), c = readers(s); return `<button class="srow" data-src="${s.id}">${shield(s)}<span class="nm"><strong>${esc(s.name)}</strong><span>${esc(s.kind)}${s.outlet ? " · " + esc(s.outlet) : ""} · ${s.claims ? s.claims + " claim" + (s.claims > 1 ? "s" : "") : "no claims yet"}</span></span><span class="rd">${c ? `<b>${c.avg.toFixed(1)}★</b>${c.n} readers` : `<b>${r ? r + "★" : "–"}</b>${r ? "you" : "rate"}`}</span></button>`; };
  $("topsrc").innerHTML = [...S].filter((s) => !s.aggregator && !s.official).sort((a, b) => b.score - a.score || b.claims - a.claims).slice(0, 5).map(row).join("") + `<p class="fine" style="margin:10px 0 0">Striped shields are starting estimates. They become earned scores once enough of a source's claims are settled.</p>`;
  const kinds = ["", ...new Set(S.map((s) => s.kind))];
  $("stype").innerHTML = kinds.map((k) => `<button class="lp" data-k="${k}" aria-pressed="${k === st.stype}">${k || "All"}</button>`).join("");
  $("slist").innerHTML = S.filter((s) => !st.stype || s.kind === st.stype).sort((a, b) => (a.official - b.official) || b.score - a.score || b.claims - a.claims).map(row).join("") || `<p class="fine">No sources yet.</p>`;
}

// sheet
const sh = $("sheet"), scrim = $("scrim"); let lastFocus = null;
function open(html) { if (!sh.classList.contains("on")) lastFocus = document.activeElement; sh.innerHTML = html; sh.classList.add("on"); scrim.classList.add("on"); sh.scrollTop = 0; document.body.style.overflow = "hidden"; sh.querySelector(".x").focus({ preventScroll: true }); }
function close() { sh.classList.remove("on"); scrim.classList.remove("on"); document.body.style.overflow = ""; lastFocus?.focus?.({ preventScroll: true }); }
scrim.onclick = close; addEventListener("keydown", (e) => { if (e.key === "Escape" && sh.classList.contains("on")) close(); });
const toast = (t) => { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2800); };
const head = (bg, title, sub) => `<div class="shd" style="background:${bg}"><div class="grab"></div><button class="x" aria-label="Close">×</button><h2 id="dtitle">${title}</h2>${sub}</div>`;
const OUT = { hit: ["Came true", "hit"], miss: ["Wrong", "miss"], official: ["Official", "hit"], void: ["Not scored", "pen"], pending: ["Pending", "pen"] };

let curSrc = null;
function openSource(id) {
  const s = src(id), [l, bc] = band(s.score), mine = myStars(s), c = readers(s), allN = RS[s.id]?.n || 0;
  curSrc = id;
  if (s.official) { open(head("var(--pitch2)", esc(s.name), `<div style="opacity:.85;margin-top:4px">${esc(s.role)}</div>`) + `<div class="sbd" style="text-align:center">${shield(s, "lg")}<p>Official club channels aren't scored. Their signing announcements are what settle everyone else's claims.</p><p class="fine">We read: ${esc(s.plat)}</p></div>`); return; }
  const cl = ST.flatMap((t) => t.c.filter((c) => c.src === s.id).map((c) => ({ t, c })));
  const rates = { I: "Interest", T: "Talks or bid", A: "Agreement", D: "Done deal" };
  open(head(`var(${s.provisional ? "--t-gry" : bc})`, esc(s.name), `<div style="opacity:.9;margin-top:4px">${esc(s.role || s.kind)}${s.outlet ? ", " + esc(s.outlet) : ""}</div>`) + `<div class="sbd">
   <div class="kv"><div class="kt"><span class="k">Trust score</span>${shield(s, "lg")}</div>
   <div class="kt"><span class="k">Your rating</span><span class="v">${mine || "–"}</span><span class="bigstars">${"★".repeat(mine)}${"☆".repeat(5 - mine)}</span><span class="fine">${SHARED ? "Counts once · never changes the score" : "Saved on this device · never changes the score"}</span></div></div>
   ${SHARED ? `<p class="rdline">${c ? `Readers rate ${esc(s.name)} <b>${c.avg.toFixed(1)}★</b> from ${c.n} ratings` : allN ? `${allN} reader${allN > 1 ? "s have" : " has"} rated so far. The average shows from ${MIN_READERS}.` : "No reader ratings yet. Be the first."}</p>` : ""}
   <p class="fine">${s.aggregator ? "Round-up sites repeat other people's stories, so they earn no credit and never count towards Trusted only." : s.provisional ? `New source: the score is a starting estimate for ${esc(s.outlets?.[0] || s.name)} until enough of their claims are settled by official confirmations (${s.settled} so far, 15 needed).` : `Based on ${s.settled} weighted settled claims. Reader stars don't change this score.`}</p>
   <h3>How often they're right</h3>
   ${Object.entries(rates).map(([k, n]) => { const p = s.rates?.[k]; return p != null ? `<div class="hr"><span>${n}</span><span class="t"><i style="width:${p}%;background:var(${band(p)[1]})"></i></span><strong>${p}%</strong></div>` : `<div class="hr"><span>${n}</span><span class="fine">Not enough yet</span><span></span></div>`; }).join("")}
   <p class="fine">A "done deal" that comes true counts six times more than "monitoring".</p>
   <h3>Their recent calls</h3>
   ${cl.length ? cl.map(({ t, c }) => { const [o, k] = OUT[c.out] || OUT.pending; return `<button class="srow" data-story="${t.id}">${crest(c.to || t.to)}<span class="nm"><strong>${esc(t.p)}</strong><span>${STAGES[c.st]} · ${ago(c.m)}</span></span><span class="outc o-${k}">${o}</span></button>`; }).join("") : `<p class="fine">None in the last 30 days.</p>`}
   <h3 style="text-align:center">Would you trust ${esc(s.name)}?</h3>
   <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= mine ? "on" : ""}" aria-label="${n} star${n > 1 ? "s" : ""}">★</button>`).join("")}</div>
   <p class="fine" style="text-align:center">We read: ${esc(s.plat)}${s.outlets?.length ? " from " + esc(s.outlets.join(", ")) : ""}</p></div>`);
  sh.querySelectorAll("[data-star]").forEach((b) => b.onclick = async () => {
    store.r[s.id] = +b.dataset.star; if (SHARED) store.rq[s.id] = store.r[s.id]; save(); openSource(id); renderSide();
    if (!SHARED) { toast("Thanks! Your stars show beside the score, not in it."); return; }
    try { await sendStars(); await loadRatings(); toast("Thanks! Your stars are added to the reader rating."); }
    catch (e) { toast("Saved here. We'll add it to the reader rating next time you visit."); }
    renderSide(); if (curSrc === id && sh.classList.contains("on")) openSource(id);
  });
}
function openStory(id) {
  curSrc = null;
  const s = ST.find((x) => x.id === id); if (!s) return; const cl = [...s.c].sort((a, b) => a.m - b.m); const p = store.pred[s.id];
  const n = new Set(s.c.map((c) => c.src)).size;
  const why = s.lv === "Official" ? `${/\(official\)/.test(s.conf?.by || "") ? "Announced by " + esc(s.conf.by.replace(" (official)", "")) : "Reported as completed by " + esc(s.conf?.by || "a trusted outlet")}. Every claim below is now scored.` : s.lv === "Disputed" ? "Trusted sources disagree, so it stays Disputed until one is proved right." : `Based on the strongest trusted report, with ${n} source${n === 1 ? "" : "s"} in total.`;
  open(head(`linear-gradient(135deg,${clubCol(s.to)},${clubCol(s.to)}bb 60%,#000a)`, esc(s.p), `<div class="mv">${s.from ? `${crest(s.from, 30)}${esc(clubName(s.from))} ${arrow} ` : ""}${crest(s.to, 30)}${esc(clubName(s.to))}${s.fee ? ` · ${esc(s.fee)}` : ""}</div>`) + `<div class="sbd">
   <div style="display:flex;gap:14px;align-items:center">${ring(s, 92)}<div><div class="lvtag" style="--lc:${lc(s.lv)};font-size:24px"><i></i>${s.lv}</div><div class="fine" style="font-size:14px">${why}</div></div></div>
   <h3>Who said what</h3>
   <div class="tl">${cl.map((c, i) => { const x = src(c.src), fk = store.flag[s.id + i]; return `<div class="ti${c.st === "O" ? " o" : ""}${!trusted(x) ? " low" : ""}"><div class="tic"><button data-src="${esc(x.id)}" style="border:0;background:none;padding:0" aria-label="Open ${esc(x.name)}">${shield(x, "sm", false)}</button><div class="tx"><strong>${esc(x.name)}</strong>${x.outlet ? ` <span class="fine">${esc(x.outlet)}</span>` : ""}<span class="tags"><span class="stg">${STAGES[c.st]}</span>${c.first ? '<span class="first">First</span>' : ""}${c.to && c.to !== s.to ? `<span class="stg">${esc(clubName(c.to))}</span>` : ""}</span><div class="q">${esc(c.tx)}</div><div class="acts">${esc(c.pl)} · ${ago(c.m)} · <a href="${esc(c.link)}" target="_blank" rel="noopener" style="color:var(--navon);font-weight:700">Open original</a> · <button data-src="${esc(x.id)}">Record</button> · <button data-flag="${i}">${fk ? "Flagged" : "Flag"}</button></div><div class="flagm" hidden data-fm="${i}">${["Clickbait", "Copied without credit", "App read it wrong"].map((f) => `<button data-f="${f}">${f}</button>`).join("")}</div></div></div></div>`; }).join("")}</div>
   ${s.lv === "Official" ? "" : `<h3>Will it happen?</h3><div class="pred"><button data-p="y" aria-pressed="${p === "y"}">Yes</button><button data-p="n" aria-pressed="${p === "n"}">No</button></div><p class="fine">${p ? "Your prediction is saved on this device. We'll show how you did when the deal is settled." : "Make your call. We'll show how you did when the deal is settled."}</p>`}
  </div>`);
  sh.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => { store.pred[s.id] = b.dataset.p; save(); openStory(id); });
  sh.querySelectorAll("[data-flag]").forEach((b) => b.onclick = () => { const m = sh.querySelector(`[data-fm="${b.dataset.flag}"]`); m.hidden = !m.hidden; });
  sh.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { store.flag[s.id + b.parentElement.dataset.fm] = b.dataset.f; save(); openStory(id); toast("Thanks! Flags help us fix how headlines are read."); });
}

document.addEventListener("click", (e) => {
  const t = e.target;
  if (t.closest(".x")) { close(); return; }
  if (t.closest("a[href^=http]")) return;
  const sr = t.closest("[data-src]"); if (sr) { openSource(sr.dataset.src); return; }
  const sy = t.closest("[data-story]"); if (sy) { openStory(sy.dataset.story); return; }
  const cb = t.closest("#clubs .cb"); if (cb) { const c = cb.dataset.c; st.clubs = c === "ALL" ? [] : st.clubs.includes(c) ? st.clubs.filter((x) => x !== c) : [...st.clubs, c]; renderFeed(); return; }
  const lp = t.closest("#lvls .lp"); if (lp) { st.lvl = st.lvl === lp.dataset.l ? "" : lp.dataset.l; if (st.lvl && !topLv.includes(st.lvl)) st.trusted = false; renderFeed(); return; }
  const k = t.closest("#stype .lp"); if (k) { st.stype = k.dataset.k; renderSide(); }
});
$("m-t").onclick = () => { st.trusted = true; if (st.lvl && !topLv.includes(st.lvl)) st.lvl = ""; renderFeed(); };
$("m-a").onclick = () => { st.trusted = false; renderFeed(); };
$("q").oninput = (e) => { st.q = e.target.value; renderFeed(); };
$("tipx").onclick = () => { $("tip").hidden = true; store.tipHidden = 1; save(); };
const rail = $("rail"), step = (d) => rail.scrollBy({ left: d * (rail.firstElementChild?.offsetWidth + 12 || 300), behavior: "smooth" });
$("prev").onclick = () => step(-1); $("next").onclick = () => step(1);
rail.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { e.preventDefault(); step(1); } if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); } });
function route() {
  const v = ["feed", "sources", "how"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "feed";
  ["feed", "sources", "how"].forEach((n) => $("v-" + n).hidden = n !== v);
  document.querySelectorAll("[data-n]").forEach((a) => a.dataset.n === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  if (sh.classList.contains("on")) close(); scrollTo(0, 0);
}
addEventListener("hashchange", route);
renderStatic(); renderFeed(); renderSide(); route();
if (SHARED) (async () => {
  try { await sendStars(); } catch (e) {}
  try { await loadRatings(); renderSide(); if (curSrc && sh.classList.contains("on")) openSource(curSrc); } catch (e) {}
})();
})();
