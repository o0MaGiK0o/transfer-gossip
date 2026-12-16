import { extract, normName } from "../scripts/lib/extract.mjs";
const P=[{id:1,name:"Marc Guehi",last:"Guehi",web:"Guéhi",team:"CRY",pos:"Defender"},{id:2,name:"Cole Palmer",last:"Palmer",web:"Palmer",team:"CHE",pos:"Midfielder"},{id:3,name:"Elliot Anderson",last:"Anderson",web:"Anderson",team:"NFO",pos:"Midfielder"}];
const byName=new Map(),bySurname=new Map();for(const p of P){byName.set(normName(p.name),p);bySurname.set(normName(p.last),p)}
const players={byName,bySurname};
const cases=[
["Liverpool agree £35m deal for Crystal Palace defender Marc Guehi",{to:"LIV",from:"CRY",stage:"A",player:"Marc Guehi"}],
["Guehi completes move to Liverpool from Crystal Palace",{to:"LIV",stage:"D"}],
["Man Utd make £60m bid for Elliot Anderson",{to:"MUN",from:"NFO",stage:"T"}],
["Arsenal want Bayern Munich star Jamal Musiala in January",{to:"ARS",from:"BAY",stage:"I",player:"Jamal Musiala"}],
["HERE WE GO: VICTOR OSIMHEN TO CHELSEA!",{to:"CHE",stage:"D",player:"Victor Osimhen"}],
["Tottenham in talks with Real Madrid over Arda Guler loan",{to:"TOT",stage:"T",player:"Arda Guler"}],
["Newcastle rule out January sale of Sandro Tonali",{stage:"N",player:"Sandro Tonali"}],
["Arteta says Arsenal won't panic buy in January",null],
["Chelsea's Cole Palmer signs new contract",null],
["Sunderland close in on Lyon midfielder Corentin Tolisso",{to:"SUN",from:"OL",stage:"A",player:"Corentin Tolisso"}],
["Aston Villa have bid rejected for Juventus striker Dusan Vlahovic",{to:"AVL",from:"JUV",stage:"T"}],
["Premier League preview: Arsenal v Chelsea team news",null],
["Ipswich sign striker Liam Delap from Hull City on loan",{to:"IPS",from:"HUL",stage:"D",player:"Liam Delap"}],
["Transfer news live: Arsenal, Chelsea latest",null],
["Paper Talk: Man Utd eye Bundesliga striker",null],
["Brentford complete signing of Ajax winger Mika Godts",{to:"BRE",from:"AJX",stage:"D",player:"Mika Godts"}],
["Fulham target Lille's Angel Gomes",{to:"FUL",from:"LIL",player:"Angel Gomes"}],
["Leeds United closing in on deal for Celtic forward Daizen Maeda",{to:"LEE",from:"CEL",stage:"A",player:"Daizen Maeda"}],
["Everton set to sign Hull City's Abu Kamara",{to:"EVE",from:"HUL",stage:"A",player:"Abu Kamara"}],
["Pep Guardiola: Man City don't need January signings",null],
];
let bad=0;for(const [t,exp] of cases){const r=extract(t,"",players);const ok=exp===null?r===null:r&&Object.entries(exp).every(([k,v])=>r[k]===v);if(!ok){bad++;console.log("FAIL",t,"\n  got",r,"\n  want",exp)}}
console.log(`${cases.length-bad}/${cases.length} passed`);process.exit(bad?1:0);
