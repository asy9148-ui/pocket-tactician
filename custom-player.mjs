import { getPlayerProfile, getPlayerSkills, normalizePlayer, TRAIT_EFFECT_LABELS } from "./player-profiles.mjs";
import { getTeamCatalog } from "./squads.mjs";

export const TRAIT_EFFECTS = TRAIT_EFFECT_LABELS;

// Common search names for the historical rosters. Alternative spellings and
// abbreviations in this table are search aliases, never separate players.
const aliases = {
  raya: "David Raya",
  white: "Ben White|Benjamin White",
  saliba: "William Saliba",
  "gabriel-magalhaes": "Gabriel Magalhães",
  calafiori: "Riccardo Calafiori",
  rice: "Declan Rice",
  odegaard: "Martin Ødegaard",
  merino: "Mikel Merino",
  saka: "Bukayo Saka",
  havertz: "Kai Havertz",
  martinelli: "Gabriel Martinelli",
  trossard: "Leandro Trossard",
  jesus: "Gabriel Jesus",
  timber: "Jurriën Timber",
  partey: "Thomas Partey",
  kiwior: "Jakub Kiwior",
  alisson: "Alisson Becker",
  "alexander-arnold": "Trent Alexander-Arnold|TAA|알렉산더 아놀드",
  konate: "Ibrahima Konaté",
  "van-dijk": "Virgil van Dijk|반다이크",
  robertson: "Andy Robertson|Andrew Robertson",
  gravenberch: "Ryan Gravenberch",
  "mac-allister": "Alexis Mac Allister|맥알리스터",
  szoboszlai: "Dominik Szoboszlai|소보슬라이",
  salah: "Mohamed Salah|Mohammed Salah|Mo Salah|모하메드 살라흐|모 살라",
  jota: "Diogo Jota",
  diaz: "Luis Díaz",
  gakpo: "Cody Gakpo",
  nunez: "Darwin Núñez",
  jones: "Curtis Jones",
  gomez: "Joe Gomez",
  endo: "Wataru Endō|Endo Wataru",
  ederson: "Ederson Moraes",
  walker: "Kyle Walker",
  dias: "Rúben Dias|루벤 디아스",
  stones: "John Stones",
  gvardiol: "Joško Gvardiol",
  rodri: "Rodri|Rodrigo Hernández",
  "de-bruyne": "Kevin De Bruyne|케빈 데 브라위너|덕배",
  bernardo: "Bernardo Silva|베르나르도 실바",
  foden: "Phil Foden|Philip Foden",
  haaland: "Erling Haaland|Erling Braut Haaland|홀란드|할란드|엘링 홀란드",
  doku: "Jérémy Doku",
  grealish: "Jack Grealish",
  gundogan: "İlkay Gündoğan",
  akanji: "Manuel Akanji",
  kovacic: "Mateo Kovačić",
  savinho: "Savinho|Sávio",
  szczesny: "Wojciech Szczęsny|슈체스니",
  kounde: "Jules Koundé",
  cubarsi: "Pau Cubarsí",
  martinez: "Íñigo Martínez",
  balde: "Alejandro Balde",
  casado: "Marc Casadó",
  "de-jong": "Frenkie de Jong|프렝키 데 용",
  olmo: "Dani Olmo",
  yamal: "Lamine Yamal",
  lewandowski: "Robert Lewandowski|레반돕",
  raphinha: "Raphinha|라피냐",
  pedri: "Pedri",
  gavi: "Gavi",
  araujo: "Ronald Araújo",
  "ferran-torres": "Ferran Torres",
  fermin: "Fermín López",
};

function normalizeName(value) {
  return value.normalize("NFKD").toLowerCase().replace(/[øðł]/g, (letter) => (
    { ø: "o", ð: "d", ł: "l" }[letter]
  )).replace(/[^\p{Letter}\p{Number}]+/gu, "");
}

let indexedTeams;
let catalog;
let playersById;

function indexTeams() {
  const teams = getTeamCatalog();
  if (teams === indexedTeams) return;
  indexedTeams = teams;
  catalog = teams.flatMap((team) => team.players.map((rawPlayer) => {
    const player = Object.freeze({ ...normalizePlayer(rawPlayer), teamName: team.name });
    const searchNames = [player.id, player.name, ...(aliases[player.id]?.split("|") ?? [])];
    return { player, names: searchNames.map(normalizeName) };
  }));
  playersById = new Map(catalog.map(({ player }) => [player.id, player]));
}

export function getStylePlayer(id) {
  indexTeams();
  return playersById.get(id);
}

function matchRank(name, query) {
  if (name === query) return 3;
  if (name.startsWith(query)) return 2;
  return name.includes(query) ? 1 : 0;
}

export function findStylePlayers(query) {
  const search = normalizeName(String(query ?? ""));
  if (!search) return [];
  indexTeams();
  return catalog
    .map(({ player, names }) => ({ player, rank: Math.max(...names.map((name) => matchRank(name, search))) }))
    .filter(({ rank }) => rank > 0)
    .sort((first, second) => second.rank - first.rank)
    .slice(0, 8)
    .map(({ player }) => player);
}

const keeperEffects = new Set(["goalkeeping", "distribution"]);

export function getTraitEffects(position) {
  return Object.fromEntries(Object.entries(TRAIT_EFFECTS).filter(([key]) => (
    position === "GK" ? keeperEffects.has(key) : !keeperEffects.has(key)
  )));
}

const keeperIdeas = {
  strength: [["근거리 슈팅 선방", "goalkeeping"], ["정확한 후방 배급", "distribution"]],
  weakness: [["높은 크로스 처리 부담", "goalkeeping"], ["압박을 받을 때 배급 불안", "distribution"]],
};
const roleIdeas = {
  defense: {
    strength: [["일대일 수비", "defense"], ["전진 패스", "creation"], ["공을 잃은 직후 압박", "pressing"]],
    weakness: [["수비 라인 뒤 공간 대응", "defense"], ["압박을 받을 때 볼 처리", "control"], ["빠른 공수 전환 부담", "transition"]],
  },
  midfield: {
    strength: [["압박을 벗어나는 볼 관리", "control"], ["수비 사이로 넣는 패스", "creation"], ["중원에서 패스 차단", "defense"]],
    weakness: [["좁은 공간에서 마지막 패스", "creation"], ["반복적인 전방 압박 부담", "pressing"], ["박스 안 마무리", "finishing"]],
  },
  wide: {
    strength: [["측면에서 안쪽으로 침투", "transition"], ["측면에서 기회 창출", "creation"], ["각도가 좁은 위치에서 마무리", "finishing"]],
    weakness: [["좁은 공간에서 연계", "creation"], ["측면 수비 지원 부담", "defense"], ["높은 위치에서 볼 유지", "control"]],
  },
  striker: {
    strength: [["박스 안 골 결정력", "finishing"], ["수비 뒷공간 침투", "transition"], ["수비수 사이에서 패스 연결", "creation"]],
    weakness: [["등진 상태에서 연계", "creation"], ["반복적인 전방 압박 부담", "pressing"], ["공을 지키며 공격 템포 조절", "control"]],
  },
};
const rolesByPosition = {
  CB: "defense", LB: "defense", RB: "defense",
  CDM: "midfield", CM: "midfield", CAM: "midfield",
  LM: "wide", RM: "wide", LW: "wide", RW: "wide",
  ST: "striker",
};

function profileSuggestions(player, side, allowedEffects) {
  if (!player) return [];
  const profile = getPlayerProfile(player);
  const traits = side === "strength" ? profile.strengths : profile.weaknesses;
  return traits.flatMap(({ label, effects }) => {
    const [effect] = Object.entries(effects)
      .filter(([key, value]) => Object.hasOwn(allowedEffects, key) && (side === "strength" ? value > 0 : value < 0))
      .sort((first, second) => Math.abs(second[1]) - Math.abs(first[1]))[0] ?? [];
    return effect ? [{ label, effect }] : [];
  });
}

export function getTraitSuggestions(player, side, referenceId) {
  if (side !== "strength" && side !== "weakness") return [];
  const { position } = player;
  const own = normalizePlayer(player);
  const reference = getStylePlayer(referenceId);
  const matchingReference = reference && (reference.position === "GK") === (position === "GK") ? reference : null;
  const role = position === "GK" ? keeperIdeas : roleIdeas[rolesByPosition[position] ?? "midfield"];
  const stats = Object.keys(getPlayerSkills(position)).map((key) => Number(own[key])).filter(Number.isFinite);
  const hasStatDifference = stats.length > 1 && Math.max(...stats) !== Math.min(...stats);
  const allowedEffects = getTraitEffects(position);
  const ideas = [
    ...profileSuggestions(matchingReference, side, allowedEffects),
    ...profileSuggestions(hasStatDifference ? own : null, side, allowedEffects),
    ...role[side].map(([label, effect]) => ({ label, effect })),
  ];
  const seen = new Set();
  return ideas.filter(({ label, effect }) => {
    if (seen.has(label) || seen.has(effect)) return false;
    seen.add(label);
    seen.add(effect);
    return true;
  }).slice(0, 3);
}
