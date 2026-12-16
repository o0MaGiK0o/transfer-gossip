// Turns a headline (plus optional summary) into a transfer claim:
// { player, playerKey, from, to, stage } or null when it isn't a Premier League transfer story.
import { findClubs, clubWords, PL } from "./clubs.mjs";

export const STAGES = { I: "Interest", T: "Talks or bid", A: "Agreement", D: "Done deal", N: "Deal off" };

const TRANSFER_RE = /\b(transfers?|sign(s|ed|ing)?|bids?|deal|move|moves|target(s|ed|ing)?|loan|fee|talks|interest(ed)?|eye(s|ing)?|wants?|agree(s|d|ment)?|medical|here we go|join(s|ed|ing)?|swoop|approach|offers?|chase|race|linked|monitor(s|ing)?|scout(s|ed|ing)?|release clause|exit|depart(s|ure)?|leave|leaving|sell|sale|snap up|rival|pursuit|bid for|close in|completes?|seal(s|ed)?|switch|poach|hijack|plot(s|ting)?|consider(s|ing)?|keen|want|negotiat\w*|personal terms|£\d|€\d|\$\d)\b/i;

const NOT_TRANSFER_RE = /\b(new (contract|deal)|contract extension|extends? (his )?contract|signs? (a )?new|stays? until|injur(y|ed|ies)|ban(ned)?|charged|ticket|stadium|kit deal|sponsor|women'?s|wsl|u21|under-21|academy|preview|team news|player ratings|predicted line-?up|how to watch|live stream|quiz|fantasy|fpl|manager of the month|sacked|appointed (as )?(head coach|manager)|new manager|head coach|paper talk|live|blog|round-?up|every (done )?deal|ins and outs|winners and losers|ranked|ranking|best signings|worst signings|explained|verdict|takeaways|talking points|podcast|mailbag|q&a|quiz|tactical|watch:)\b/i;

const STAGE_RULES = [
  ["N", /\b(rule[sd]? out|not for sale|pull(s|ed)? out|collapse[sd]?|off the table|end(s|ed)? (their )?interest|turn(s|ed)? down|reject(s|ed)? (a )?move|snub(s|bed)?|stay(s|ing)? at|will not (sell|leave)|won'?t (sell|leave)|walk(s|ed)? away|abandon(s|ed)?|blocked|cool(s|ed)? interest|no longer|deal off|not happening|u-turn)\b/i],
  ["D", /\b(here we go|complete(s|d)? (his |a |the )?(move|transfer|signing|loan|switch)|completes?|sign(s|ed)? for|joins?|joined|seal(s|ed)? (a |his )?(move|deal|transfer|switch)|confirm(s|ed)? (the )?(signing|arrival|deal)|unveil(s|ed)?|officially|done deal|has signed|have signed|signs? (a )?(\w+-year )?(deal|contract) (with|at)|arrives? at|loan move to)\b/i],
  ["A", /\b(agree(s|d)?|agreement|close to|closing in|close(s)? in|on the verge|verge of|medical|personal terms|set to (join|sign|complete)|poised to|nearing|deal in place|fee agreed|terms agreed|green light|finalis(e|ing|ed)|finaliz(e|ing|ed)|advanced talks|imminent|edge closer)\b/i],
  ["T", /\b(bids?|offers?|talks|negotiat\w*|approach(es|ed)?|submit(s|ted)?|tabled?|rejected|opening offer|enquir(y|ies|e|ed)|inquir(y|ies|e|ed)|contact|make move|launch(es|ed)?|in for|discussions?|£\d+|€\d+)\b/i],
];

const STOP = new Set(("The A An And Or But Of In On At To For From With By As Is Are Be Was Were Will Would Could Should Can May Might Must Not No Yes " +
  "Why How What Who When Where Which Watch Exclusive Breaking Report Reports Revealed Explained Analysis Opinion Live Latest News Update Updates " +
  "Rumours Rumour Gossip Transfer Transfers Window Deadline Day January February Summer Winter Monday Tuesday Wednesday Thursday Friday Saturday Sunday " +
  "Premier League Championship Champions Europa Conference Cup FA EFL Carabao World Club Saudi Pro MLS Serie Bundesliga Ligue Liga Eredivisie Primeira " +
  "England English Spain Spanish Italy Italian France French Germany German Brazil Brazilian Portugal Portuguese Argentina Netherlands Dutch Belgium " +
  "Scotland Wales Ireland Africa Nations Euro Euros Here We Go Done Deal Official Confirmed Agreed Medical Bid Fee Talks Sign Signs Signing Move " +
  "Boss Manager Coach Head Star Striker Winger Midfielder Defender Goalkeeper Keeper Forward Wonderkid Teenager Youngster Veteran Captain Legend " +
  "Former Ex Club Clubs Fans United City Town Albion Rovers Wanderers Athletic Hotspur Sporting Real Inter AC FC CF SC Sport Sky BBC Mail Sun " +
  "Mirror Times Telegraph Guardian Independent Athletic Romano Fabrizio Plus Also New Big Huge Top First Last Next Every All It He His They Their " +
  "This That These Those Should Would I You We Us Our My Me Exclusive Video Podcast Mailbag Ask Q&A Five Ten Three Two Four One Million").split(/\s+/));

const PARTICLES = new Set(["de", "da", "di", "dos", "das", "do", "van", "von", "der", "den", "ter", "le", "la", "el", "al", "bin", "ben", "mac", "st"]);

export const normName = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z' -]/g, "").replace(/\s+/g, " ").trim();

function fixCaps(t) {
  // YouTube-style shouty titles: "HERE WE GO: KANE TO BAYERN" -> Title Case, so the name finder works.
  const letters = t.replace(/[^A-Za-z]/g, "");
  const upper = letters.replace(/[^A-Z]/g, "").length;
  if (letters.length > 12 && upper / letters.length > 0.6)
    return t.toLowerCase().replace(/(^|[\s"'‘“(\-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return t;
}

function capRuns(text, clubs) {
  // Runs of capitalised words, allowing particles inside ("Virgil van Dijk").
  const inClub = (i) => clubs.some((c) => i >= c.start && i < c.end);
  const out = [];
  const re = /[\p{L}][\p{L}'’.\-]*/gu;
  let run = [];
  const flush = () => {
    while (run.length && PARTICLES.has(run[run.length - 1].w.toLowerCase())) run.pop();
    if (run.length) out.push({ name: run.map((r) => r.w).join(" "), start: run[0].i, end: run[run.length - 1].i + run[run.length - 1].w.length, n: run.length });
    run = [];
  };
  let lastEnd = 0;
  for (const m of text.matchAll(re)) {
    let w = m[0].replace(/['’]s$/, "").replace(/[.'’\-]+$/, "");
    const gap = text.slice(lastEnd, m.index);
    lastEnd = m.index + m[0].length;
    if (run.length && /[^\s]/.test(gap)) flush(); // punctuation breaks a name
    const cap = /^\p{Lu}/u.test(w) && !/^\p{Lu}{2,}$/u.test(w); // skip acronyms like PSG
    if (cap && !STOP.has(w) && !inClub(m.index) && !clubWords.has(w)) run.push({ w, i: m.index });
    else if (run.length && PARTICLES.has(w.toLowerCase())) run.push({ w, i: m.index });
    else flush();
    if (/['’]s$/.test(m[0])) flush();
  }
  flush();
  return out;
}

const TO_BEFORE = /\b(to|joins?|join|for|signs? for|move to|switch to|loan to|at|towards|heading to|bound)\s+$/i;
const FROM_BEFORE = /\b(from|leave|leaves|leaving|quit|quits|exit|exits|depart|departs)\s+$/i;
const SELLER_AFTER = /^(?:['’]s)?\s+(star|defender|centre-back|centre back|full-back|left-back|right-back|midfielder|playmaker|striker|forward|winger|attacker|keeper|goalkeeper|player|youngster|wonderkid|teenager|talent|captain|ace|man|duo|pair|loanee|outcast|forgotten man)\b/i;
const BUYER_AFTER = /^(?:['’]s)?\s+(?:are |is |have |has |had |will |could |would |make |made |set |now |lead |in |also |still |ready |prepare |preparing |plan |planning |considering |open |opened |hold |held |submit |submitted |eye|want|target|bid|agree|plot|consider|chase|clos|join|move|weigh|line|sign|seal|land|final|confirm|swoop|offer|keen|interest|monitor|scout|launch|table|approach|reignite|revive|enter|step|turn|hijack|beat|win|rival|race|pursue|push|accelerate|explore|ask|enquire|inquire|contact|identify|identified|shortlist|track|tracking|rule|pull|reject|snub)/i;

export function extract(title, summary, players) {
  const t = fixCaps((title || "").replace(/\s+/g, " ").trim());
  if (!t || NOT_TRANSFER_RE.test(t)) return null;
  const text = t;
  if (!TRANSFER_RE.test(text) && !TRANSFER_RE.test(summary || "")) return null;

  let clubs = findClubs(text);
  // Pick the player.
  const runs = capRuns(text, clubs);
  let best = null;
  for (const r of runs) {
    let score = 0, known = null;
    const key = normName(r.name);
    known = players?.byName.get(key) || (r.n === 1 ? players?.bySurname.get(key) : null) || null;
    if (known) score += 4;
    else if (r.n >= 2 && r.n <= 4) score += 1;
    else continue; // single unknown word: too risky
    const before = text.slice(Math.max(0, r.start - 30), r.start);
    const after = text.slice(r.end, r.end + 25);
    if (/\b(sign|signs|signing|want|wants|eye|eyes|target|targets|for|chase|chasing|approach|land|bid for|move for|interest in|on|offer for|deal for|talks for|race for|swoop for|loan for|pursuit of)\s+$/i.test(before)) score += 2;
    if (/^\s*(to|joins?|completes?|signs?|set|close|agrees?|has|have|is|undergoes|medical|deal|move|transfer|loan|could|would|will|in|on|keen|open|wants? (to )?(leave|join|move|exit))\b/i.test(after)) score += 1;
    if (/^\s*(says?|said|admits?|reveals?|insists?|confirms?|explains?|hails?|praises?|responds?|claims?|warns?|urges?|tells?|addresses|speaks|press conference|on why|believes?)\b/i.test(after)) score -= 4;
    if (/^\s*:\s*/.test(after)) score -= 2; // "Arteta: ..."
    if (!best || score > best.score) best = { ...r, score, known };
  }
  if (!best || best.score <= 0) return null;

  // Club roles.
  let from = null, to = null;
  for (const c of clubs) {
    const before = text.slice(Math.max(0, c.start - 25), c.start);
    const after = text.slice(c.end, c.end + 40);
    if (FROM_BEFORE.test(before) || SELLER_AFTER.test(after)) from = from || c.code;
    else if (TO_BEFORE.test(before)) to = to || c.code;
    else if (BUYER_AFTER.test(after)) to = to || c.code;
  }
  // Any club left over once the buyer is known is most likely the seller.
  if (to && !from) { const left = clubs.find((c) => c.code !== to); if (left) from = left.code; }
  // A possessive right before the player ("Chelsea's Cole Palmer") is the selling club.
  for (const c of clubs) if (/['’]s$/.test(text.slice(c.start, c.end)) && c.end <= best.start + 1 && best.start - c.end < 3 && !from && c.code !== to) from = c.code;
  const known = best.known;
  if (known && !from && known.team !== to) from = known.team;
  if (!to && !from && clubs.length) to = clubs[0].code;
  if (!to && clubs.length) {
    const other = clubs.find((c) => c.code !== from);
    if (other) to = other.code;
  }
  if (from && to && from === to) {
    // "X joins Arsenal" where X is listed as an Arsenal player already: likely a contract/loan-return story.
    if (known) return null;
    from = null;
  }
  const involved = [from, to].filter(Boolean);
  if (!involved.some((c) => PL[c])) return null;

  let stage = "I";
  for (const [s, re] of STAGE_RULES) if (re.test(text)) { stage = s; break; }
  if (stage === "I" && summary) for (const [s, re] of STAGE_RULES.slice(1)) if (re.test(summary.slice(0, 200)) && s !== "D") { stage = s; break; }
  // "Ipswich sign X" in a headline is a completed deal; "want to sign X" is not.
  if (stage === "I" && /\b(sign|signs|signed|land|lands|landed|snap(s|ped)? up)\b/i.test(text) &&
      !/\b(to|want|wants|eye|eyes|could|plot|plots|keen|hope|hopes|try|plan|plans|consider|race|bid|chase|look|looking|ready|set|move|bid)\s+(\w+\s+)?(sign|land|snap)/i.test(text)) stage = "D";
  // "rejected bid" is still talks, not a dead deal.
  if (stage === "N" && /\b(reject(s|ed)? (a |an |their |opening )?(£|€|\$)?[\w-]*\s*(bid|offer))\b/i.test(text)) stage = "T";

  const player = known ? known.name : best.name;
  return { player, playerKey: known ? "fpl" + known.id : normName(best.name), pos: known?.pos || "", from, to, stage };
}
