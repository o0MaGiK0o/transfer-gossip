// Premier League 2026-27 clubs. Codes match the Fantasy Premier League short names.
export const PL = {
  ARS: { name: "Arsenal", color: "#db0007", aliases: ["Arsenal", "Gunners"] },
  AVL: { name: "Aston Villa", color: "#670e36", aliases: ["Aston Villa", "Villa"] },
  BOU: { name: "Bournemouth", color: "#b50e12", aliases: ["Bournemouth", "AFC Bournemouth", "Cherries"] },
  BRE: { name: "Brentford", color: "#d20000", aliases: ["Brentford"] },
  BHA: { name: "Brighton", color: "#0057b8", aliases: ["Brighton & Hove Albion", "Brighton and Hove Albion", "Brighton", "Seagulls"] },
  CHE: { name: "Chelsea", color: "#034694", aliases: ["Chelsea"] },
  COV: { name: "Coventry", color: "#3d9bd6", aliases: ["Coventry City", "Coventry", "Sky Blues"] },
  CRY: { name: "Crystal Palace", color: "#1b458f", aliases: ["Crystal Palace", "Palace"] },
  EVE: { name: "Everton", color: "#003399", aliases: ["Everton", "Toffees"] },
  FUL: { name: "Fulham", color: "#222222", aliases: ["Fulham"] },
  HUL: { name: "Hull City", color: "#f5a12d", aliases: ["Hull City", "Hull", "Tigers"] },
  IPS: { name: "Ipswich", color: "#3a64a3", aliases: ["Ipswich Town", "Ipswich", "Tractor Boys"] },
  LEE: { name: "Leeds", color: "#1d428a", aliases: ["Leeds United", "Leeds"] },
  LIV: { name: "Liverpool", color: "#c8102e", aliases: ["Liverpool"] },
  MCI: { name: "Man City", color: "#5aa6dc", aliases: ["Manchester City", "Man City"] },
  MUN: { name: "Man Utd", color: "#da291c", aliases: ["Manchester United", "Man United", "Man Utd"] },
  NEW: { name: "Newcastle", color: "#241f20", aliases: ["Newcastle United", "Newcastle", "Magpies"] },
  NFO: { name: "Nott'm Forest", color: "#dd0000", aliases: ["Nottingham Forest", "Nott'm Forest", "Forest"] },
  SUN: { name: "Sunderland", color: "#eb172b", aliases: ["Sunderland", "Black Cats"] },
  TOT: { name: "Tottenham", color: "#132257", aliases: ["Tottenham Hotspur", "Tottenham", "Spurs"] },
};

// Clubs outside the Premier League that often appear in PL transfer stories.
export const OTHER = {
  RMA: ["Real Madrid"], BAR: ["Barcelona", "Barca", "Barça"], ATM: ["Atletico Madrid", "Atlético Madrid", "Atletico"],
  BAY: ["Bayern Munich", "Bayern"], BVB: ["Borussia Dortmund", "Dortmund"], LEV: ["Bayer Leverkusen", "Leverkusen"],
  RBL: ["RB Leipzig", "Leipzig"], FRA: ["Eintracht Frankfurt", "Frankfurt"], STU: ["Stuttgart"],
  PSG: ["Paris Saint-Germain", "PSG"], OM: ["Marseille"], OL: ["Lyon"], LIL: ["Lille"], MON: ["Monaco"],
  JUV: ["Juventus"], INT: ["Inter Milan", "Inter"], MIL: ["AC Milan", "Milan"], NAP: ["Napoli"], ROM: ["Roma"],
  ATA: ["Atalanta"], LAZ: ["Lazio"], BEN: ["Benfica"], POR: ["Porto"], SCP: ["Sporting Lisbon", "Sporting"],
  AJX: ["Ajax"], PSV: ["PSV Eindhoven", "PSV"], FEY: ["Feyenoord"], CEL: ["Celtic"], RAN: ["Rangers"],
  WHU: ["West Ham United", "West Ham"], WOL: ["Wolverhampton Wanderers", "Wolves"], BUR: ["Burnley"],
  SOU: ["Southampton"], LEI: ["Leicester City", "Leicester"], WBA: ["West Brom"], MID: ["Middlesbrough"],
  SHU: ["Sheffield United"], NOR: ["Norwich City", "Norwich"], RSO: ["Real Sociedad"], VIL: ["Villarreal"],
  BET: ["Real Betis", "Betis"], SEV: ["Sevilla"], VAL: ["Valencia"], GAL: ["Galatasaray"], FEN: ["Fenerbahce", "Fenerbahçe"],
  NAS: ["Al-Nassr", "Al Nassr"], HIL: ["Al-Hilal", "Al Hilal"], ITT: ["Al-Ittihad", "Al Ittihad"], AHL: ["Al-Ahli", "Al Ahli"],
};

export const ALL = {};
for (const [c, v] of Object.entries(PL)) ALL[c] = { code: c, name: v.name, pl: true, color: v.color, aliases: v.aliases };
for (const [c, a] of Object.entries(OTHER)) ALL[c] = { code: c, name: a[0], pl: false, color: "#6b7470", aliases: a };

// Longest alias first, so "Manchester United" wins over "United".
const aliasList = Object.values(ALL)
  .flatMap((c) => c.aliases.map((a) => ({ a, code: c.code })))
  .sort((x, y) => y.a.length - x.a.length);

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const aliasRe = new RegExp(`(?<![\\p{L}])(${aliasList.map((x) => escRe(x.a)).join("|")})(?:'s|’s)?(?![\\p{L}])`, "gu");
const aliasCode = new Map(aliasList.map((x) => [x.a.toLowerCase(), x.code]));

// Finds club mentions with their character positions.
export function findClubs(text) {
  const out = [];
  for (const m of text.matchAll(aliasRe)) {
    const code = aliasCode.get(m[1].toLowerCase());
    // "Inter" and "Milan" alone are too ambiguous outside a football context only when lower-cased; matchAll is case-sensitive so fine.
    out.push({ code, start: m.index, end: m.index + m[0].length, text: m[1] });
  }
  return out;
}

export const clubWords = new Set(aliasList.flatMap((x) => x.a.split(/\s+/)));
