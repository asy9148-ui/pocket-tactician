import { normalizePlayer } from "./player-profiles.mjs";

export const SAMPLE_SEASON = "2024–25 시즌 일부 등록 선수";

export const POSITIONS = Object.freeze({
  GK: "골키퍼",
  CB: "센터백",
  LB: "왼쪽 풀백",
  RB: "오른쪽 풀백",
  CDM: "수비형 미드필더",
  CM: "중앙 미드필더",
  CAM: "공격형 미드필더",
  LM: "왼쪽 미드필더",
  RM: "오른쪽 미드필더",
  LW: "왼쪽 윙어",
  RW: "오른쪽 윙어",
  ST: "스트라이커",
});

export const TACTICS = Object.freeze({
  balanced: {
    name: "균형 전술",
    description: "공격과 수비의 간격을 안정적으로 유지합니다.",
  },
  press: {
    name: "전방 압박",
    description: "높은 위치에서 볼을 되찾지만 후반 체력 소모가 커집니다.",
  },
  possession: {
    name: "점유율 축구",
    description: "짧은 패스로 점유율을 높이고 빈 공간을 찾습니다.",
  },
  counter: {
    name: "빠른 역습",
    description: "수비 대형을 유지하고 볼을 되찾는 즉시 전방으로 전개합니다.",
  },
});

const slot = (slotId, position, x, y) => Object.freeze({ slotId, position, x, y });
const goalkeeper = slot("gk", "GK", 50, 87);
const backFour = [
  slot("lb", "LB", 13, 68),
  slot("lcb", "CB", 37, 72),
  slot("rcb", "CB", 63, 72),
  slot("rb", "RB", 87, 68),
];
const backThree = [
  slot("lcb", "CB", 24, 70),
  slot("cb", "CB", 50, 73),
  slot("rcb", "CB", 76, 70),
];

export const FORMATIONS = Object.freeze({
  "4-3-3": Object.freeze([
    slot("lw", "LW", 18, 19),
    slot("st", "ST", 50, 13),
    slot("rw", "RW", 82, 19),
    slot("lcm", "CM", 27, 43),
    slot("cdm", "CDM", 50, 53),
    slot("rcm", "CM", 73, 43),
    ...backFour,
    goalkeeper,
  ]),
  "4-2-3-1": Object.freeze([
    slot("st", "ST", 50, 13),
    slot("lw", "LW", 18, 32),
    slot("cam", "CAM", 50, 32),
    slot("rw", "RW", 82, 32),
    slot("lcdm", "CDM", 32, 51),
    slot("rcdm", "CDM", 68, 51),
    ...backFour,
    goalkeeper,
  ]),
  "4-1-4-1": Object.freeze([
    slot("st", "ST", 50, 13),
    slot("lm", "LM", 13, 34),
    slot("lcm", "CM", 37, 34),
    slot("rcm", "CM", 63, 34),
    slot("rm", "RM", 87, 34),
    slot("cdm", "CDM", 50, 52),
    ...backFour,
    goalkeeper,
  ]),
  "4-4-2": Object.freeze([
    slot("lst", "ST", 32, 16),
    slot("rst", "ST", 68, 16),
    slot("lm", "LM", 13, 43),
    slot("lcm", "CM", 37, 43),
    slot("rcm", "CM", 63, 43),
    slot("rm", "RM", 87, 43),
    ...backFour,
    goalkeeper,
  ]),
  "4-5-1": Object.freeze([
    slot("st", "ST", 50, 13),
    slot("lm", "LM", 13, 39),
    slot("lcm", "CM", 31, 43),
    slot("cm", "CM", 50, 43),
    slot("rcm", "CM", 69, 43),
    slot("rm", "RM", 87, 39),
    ...backFour,
    goalkeeper,
  ]),
  "4-2-2-2": Object.freeze([
    slot("lst", "ST", 32, 13),
    slot("rst", "ST", 68, 13),
    slot("lcam", "CAM", 25, 32),
    slot("rcam", "CAM", 75, 32),
    slot("lcdm", "CDM", 32, 51),
    slot("rcdm", "CDM", 68, 51),
    ...backFour,
    goalkeeper,
  ]),
  "3-4-3": Object.freeze([
    slot("lw", "LW", 18, 19),
    slot("st", "ST", 50, 13),
    slot("rw", "RW", 82, 19),
    slot("lm", "LM", 13, 42),
    slot("lcm", "CM", 37, 45),
    slot("rcm", "CM", 63, 45),
    slot("rm", "RM", 87, 42),
    ...backThree,
    goalkeeper,
  ]),
  "3-4-2-1": Object.freeze([
    slot("st", "ST", 50, 13),
    slot("lcam", "CAM", 32, 30),
    slot("rcam", "CAM", 68, 30),
    slot("lm", "LM", 13, 43),
    slot("lcm", "CM", 37, 48),
    slot("rcm", "CM", 63, 48),
    slot("rm", "RM", 87, 43),
    ...backThree,
    goalkeeper,
  ]),
  "3-5-2": Object.freeze([
    slot("lst", "ST", 32, 16),
    slot("rst", "ST", 68, 16),
    slot("lm", "LM", 12, 42),
    slot("lcm", "CM", 31, 45),
    slot("cdm", "CDM", 50, 53),
    slot("rcm", "CM", 69, 45),
    slot("rm", "RM", 88, 42),
    ...backThree,
    goalkeeper,
  ]),
  "5-3-2": Object.freeze([
    slot("lst", "ST", 32, 16),
    slot("rst", "ST", 68, 16),
    slot("lcm", "CM", 27, 39),
    slot("cdm", "CDM", 50, 47),
    slot("rcm", "CM", 73, 39),
    slot("lb", "LB", 12, 61),
    slot("lcb", "CB", 31, 71),
    slot("cb", "CB", 50, 74),
    slot("rcb", "CB", 69, 71),
    slot("rb", "RB", 88, 61),
    goalkeeper,
  ]),
  "5-4-1": Object.freeze([
    slot("st", "ST", 50, 13),
    slot("lm", "LM", 13, 39),
    slot("lcm", "CM", 37, 45),
    slot("rcm", "CM", 63, 45),
    slot("rm", "RM", 87, 39),
    slot("lb", "LB", 12, 60),
    ...backThree,
    slot("rb", "RB", 88, 60),
    goalkeeper,
  ]),
});

// Historical 2024–25 shirt numbers. UEFA match sheets and the Barcelona club
// register cover the same squads used here, including mid-season arrivals.
const shirtNumbersByPlayer = {
  // https://www.uefa.com/news-media/mediaservices/informationkits/competitions/uefachampionsleague/2025/match/2041939/
  raya: 22, white: 4, saliba: 2, "gabriel-magalhaes": 6, calafiori: 33, rice: 41, odegaard: 8, merino: 23,
  saka: 7, havertz: 29, martinelli: 11, trossard: 19, jesus: 9, timber: 12, partey: 5, kiwior: 15,
  // https://www.uefa.com/insideuefa/mediaservices/informationkits/competitions/uefachampionsleague/2025/match/2041972
  alisson: 1, "alexander-arnold": 66, konate: 5, "van-dijk": 4, robertson: 26, gravenberch: 38,
  "mac-allister": 10, szoboszlai: 8, salah: 11, jota: 20, diaz: 7, gakpo: 18, nunez: 9, jones: 17, gomez: 2, endo: 3,
  // https://www.uefa.com/news-media/mediaservices/informationkits/competitions/uefachampionsleague/2025/match/2041974/
  ederson: 31, walker: 2, dias: 3, stones: 5, gvardiol: 24, rodri: 16, "de-bruyne": 17, bernardo: 20,
  foden: 47, haaland: 9, doku: 11, grealish: 10, gundogan: 19, akanji: 25, kovacic: 8, savinho: 26,
  // https://www.fcbarcelona.com/en/news/4106426/official-fc-barcelona-shirt-numbers-for-202425
  // https://www.uefa.com/newsfiles/UCL/2025/2044859_SPS.pdf
  szczesny: 25, kounde: 23, cubarsi: 2, martinez: 5, balde: 3, casado: 17, "de-jong": 21, olmo: 20,
  yamal: 19, lewandowski: 9, raphinha: 11, pedri: 8, gavi: 6, araujo: 4, "ferran-torres": 7, fermin: 16,
};

function player(id, name, position, rating, attack, defense, passing, stamina) {
  return Object.freeze({ id, name, position, rating, attack, defense, passing, stamina, shirtNumber: shirtNumbersByPlayer[id] });
}

export function playerShirtNumber(player) {
  const number = player?.shirtNumber;
  if (Number.isInteger(number) && number >= 1 && number <= 99) return number;
  return Object.hasOwn(shirtNumbersByPlayer, player?.id) ? shirtNumbersByPlayer[player.id] : undefined;
}

const preferredShirtNumbers = {
  GK: [1], RB: [2], LB: [3], CB: [4, 5], CDM: [6, 8], CM: [8, 10, 6],
  CAM: [10, 8], RM: [7, 11], LM: [11, 7], RW: [7, 11], LW: [11, 7], ST: [9, 10],
};

function nextShirtNumber(used, first = 1) {
  let number = first;
  while (used.has(number)) number += 1;
  return number;
}

export function lineupShirtNumbers(squad) {
  const numbers = new Map();
  const used = new Set();
  for (const { slotId, player: entry } of squad.lineup) {
    const number = playerShirtNumber(entry);
    if (number === undefined || used.has(number)) continue;
    numbers.set(slotId, number);
    used.add(number);
  }
  for (const { slotId, position } of squad.lineup) {
    if (numbers.has(slotId)) continue;
    const number = preferredShirtNumbers[position]?.find((candidate) => !used.has(candidate));
    if (number === undefined) continue;
    numbers.set(slotId, number);
    used.add(number);
  }
  for (const { slotId } of squad.lineup) {
    if (numbers.has(slotId)) continue;
    const number = nextShirtNumber(used);
    numbers.set(slotId, number);
    used.add(number);
  }
  return Object.fromEntries(numbers);
}

export function substituteShirtNumber(numbers, player, slotId) {
  const number = playerShirtNumber(player);
  const assigned = Object.entries(numbers);
  if (number !== undefined && !assigned.some(([slot, other]) => slot !== slotId && other === number)) return number;
  return nextShirtNumber(new Set(Object.values(numbers)), 12);
}

function club(details, players) {
  return Object.freeze({ ...details, players: Object.freeze(players) });
}

const premierLeagueSource = "https://www.premierleague.com/en/news/4110099";

// Historical club membership follows the sources. Position assignments, tactical defaults
// and 1–99 attribute values are illustrative inputs for the demo.
export const TEAMS = Object.freeze([
  club({
    id: "arsenal", name: "아스널", short: "ARS", league: "프리미어리그",
    formation: "4-3-3", tactic: "possession", color: "#ed5261", source: premierLeagueSource,
  }, [
    player("raya", "다비드 라야", "GK", 85, 15, 85, 76, 72),
    player("white", "벤 화이트", "RB", 84, 67, 86, 82, 88),
    player("saliba", "윌리엄 살리바", "CB", 88, 48, 90, 80, 86),
    player("gabriel-magalhaes", "가브리에우 마갈량이스", "CB", 87, 58, 90, 75, 84),
    player("calafiori", "리카르도 칼라피오리", "LB", 80, 65, 82, 79, 82),
    player("rice", "데클런 라이스", "CDM", 88, 74, 90, 86, 91),
    player("odegaard", "마르틴 외데고르", "CM", 89, 84, 66, 93, 87),
    player("merino", "미켈 메리노", "CM", 83, 75, 82, 85, 88),
    player("saka", "부카요 사카", "RW", 89, 91, 61, 86, 89),
    player("havertz", "카이 하베르츠", "ST", 85, 86, 64, 82, 86),
    player("martinelli", "가브리에우 마르티넬리", "LW", 83, 86, 53, 76, 88),
    player("trossard", "레안드로 트로사르", "LW", 83, 87, 53, 81, 81),
    player("jesus", "가브리에우 제주스", "ST", 82, 85, 62, 79, 83),
    player("timber", "위리엔 팀버", "RB", 83, 67, 86, 79, 86),
    player("partey", "토마스 파티", "CDM", 83, 68, 85, 83, 82),
    player("kiwior", "야쿠프 키비오르", "CB", 77, 45, 80, 72, 79),
  ]),
  club({
    id: "liverpool", name: "리버풀", short: "LIV", league: "프리미어리그",
    formation: "4-3-3", tactic: "press", color: "#ed5261", source: premierLeagueSource,
  }, [
    player("alisson", "알리송 베케르", "GK", 89, 16, 91, 79, 74),
    player("alexander-arnold", "트렌트 알렉산더아놀드", "RB", 87, 78, 77, 94, 86),
    player("konate", "이브라히마 코나테", "CB", 86, 48, 89, 75, 84),
    player("van-dijk", "버질 판데이크", "CB", 90, 62, 94, 83, 83),
    player("robertson", "앤디 로버트슨", "LB", 85, 73, 83, 86, 90),
    player("gravenberch", "라이언 흐라번베르흐", "CDM", 85, 73, 84, 87, 87),
    player("mac-allister", "알렉시스 맥 알리스터", "CM", 86, 79, 78, 90, 88),
    player("szoboszlai", "도미니크 소보슬러이", "CM", 85, 83, 71, 88, 93),
    player("salah", "모하메드 살라", "RW", 92, 94, 53, 86, 88),
    player("jota", "디오구 조타", "ST", 85, 88, 58, 79, 83),
    player("diaz", "루이스 디아스", "LW", 86, 88, 58, 80, 90),
    player("gakpo", "코디 각포", "LW", 84, 87, 51, 80, 83),
    player("nunez", "다르윈 누녜스", "ST", 82, 86, 55, 73, 89),
    player("jones", "커티스 존스", "CM", 82, 73, 74, 85, 86),
    player("gomez", "조 고메즈", "CB", 80, 51, 83, 76, 81),
    player("endo", "엔도 와타루", "CDM", 80, 61, 84, 79, 87),
  ]),
  club({
    id: "man-city", name: "맨체스터 시티", short: "MCI", league: "프리미어리그",
    formation: "4-3-3", tactic: "possession", color: "#7dc5ed", source: premierLeagueSource,
  }, [
    player("ederson", "에데르송", "GK", 87, 18, 87, 89, 73),
    player("walker", "카일 워커", "RB", 83, 66, 84, 78, 85),
    player("dias", "후벵 디아스", "CB", 89, 47, 92, 79, 85),
    player("stones", "존 스톤스", "CB", 86, 61, 87, 85, 81),
    player("gvardiol", "요슈코 그바르디올", "LB", 86, 76, 87, 83, 89),
    player("rodri", "로드리", "CDM", 92, 82, 91, 94, 91),
    player("de-bruyne", "케빈 더 브라위너", "CM", 90, 86, 66, 96, 82),
    player("bernardo", "베르나르두 실바", "CM", 88, 83, 73, 93, 91),
    player("foden", "필 포든", "RW", 88, 89, 56, 89, 85),
    player("haaland", "엘링 홀란", "ST", 92, 96, 55, 76, 86),
    player("doku", "제레미 도쿠", "LW", 82, 87, 47, 79, 82),
    player("grealish", "잭 그릴리시", "LW", 84, 84, 55, 86, 81),
    player("gundogan", "일카이 귄도안", "CM", 86, 82, 73, 90, 79),
    player("akanji", "마누엘 아칸지", "CB", 85, 57, 87, 83, 85),
    player("kovacic", "마테오 코바치치", "CDM", 84, 72, 81, 89, 86),
    player("savinho", "사비뉴", "RW", 82, 86, 48, 81, 84),
  ]),
  club({
    id: "barcelona", name: "FC 바르셀로나", short: "BAR", league: "라리가",
    formation: "4-2-3-1", tactic: "press", color: "#6d8df4",
    source: "https://players.fcbarcelona.com/en/chronology/2024",
  }, [
    player("szczesny", "보이치에흐 슈쳉스니", "GK", 85, 16, 86, 72, 71),
    player("kounde", "쥘 쿤데", "RB", 86, 70, 88, 82, 88),
    player("cubarsi", "파우 쿠바르시", "CB", 84, 47, 86, 88, 83),
    player("martinez", "이니고 마르티네스", "CB", 83, 50, 86, 81, 78),
    player("balde", "알레한드로 발데", "LB", 83, 76, 80, 82, 88),
    player("casado", "마르크 카사도", "CDM", 80, 63, 82, 86, 88),
    player("de-jong", "프렝키 더용", "CDM", 87, 77, 80, 93, 87),
    player("olmo", "다니 올모", "CAM", 85, 87, 59, 87, 81),
    player("yamal", "라민 야말", "RW", 89, 91, 56, 88, 85),
    player("lewandowski", "로베르트 레반도프스키", "ST", 90, 94, 52, 80, 78),
    player("raphinha", "하피냐", "LW", 89, 91, 61, 88, 91),
    player("pedri", "페드리", "CM", 89, 83, 74, 95, 88),
    player("gavi", "가비", "CM", 84, 77, 76, 86, 90),
    player("araujo", "로날드 아라우호", "CB", 86, 47, 90, 77, 84),
    player("ferran-torres", "페란 토레스", "ST", 83, 87, 52, 80, 85),
    player("fermin", "페르민 로페스", "CAM", 82, 83, 65, 83, 89),
  ]),
]);

const secondaryPositions = {
  CB: ["LB", "RB", "CDM"],
  LB: ["LM", "CB", "LW"],
  RB: ["RM", "CB", "RW"],
  CDM: ["CM", "CB"],
  CM: ["CDM", "CAM", "LM", "RM"],
  CAM: ["CM", "LW", "RW", "ST"],
  LM: ["LW", "LB", "CM"],
  RM: ["RW", "RB", "CM"],
  LW: ["LM", "RW", "ST", "CAM"],
  RW: ["RM", "LW", "ST", "CAM"],
  ST: ["LW", "RW", "CAM"],
};

export function positionFits(playerPosition, slotPosition) {
  return playerPosition === slotPosition ||
    (secondaryPositions[slotPosition]?.includes(playerPosition) ?? false);
}

function arrange(formation, players) {
  const lineup = FORMATIONS[formation].map(({ slotId, position }) => ({
    slotId, position, player: null,
  }));
  const reserve = [...players];

  // Complete each pass before considering the next one so a player with an exact
  // position match is available when that slot is reached.
  const matches = [
    (playerPosition, slotPosition) => playerPosition === slotPosition,
    positionFits,
    (playerPosition, slotPosition) => playerPosition !== "GK" && slotPosition !== "GK",
  ];
  for (const match of matches) {
    for (const place of lineup) {
      if (place.player) continue;
      const index = reserve.findIndex((candidate) => match(candidate.position, place.position));
      if (index >= 0) [place.player] = reserve.splice(index, 1);
    }
  }
  return { lineup, reserve };
}

let teamCatalog = TEAMS;

export function getTeamCatalog() {
  return teamCatalog;
}

export function setManagedTeams(teams) {
  const unique = new Map();
  for (const team of teams) {
    if (typeof team?.id === "string" && team.id.startsWith("managed-") && typeof team.name === "string"
        && Object.hasOwn(FORMATIONS, team.formation) && Object.hasOwn(TACTICS, team.tactic)
        && Array.isArray(team.players) && team.players.length >= 11) unique.set(team.id, team);
  }
  teamCatalog = Object.freeze([...TEAMS, ...unique.values()]);
}

export function getTeam(id) {
  return teamCatalog.find((team) => team.id === id);
}

export function createSquad(team) {
  const { id, name, formation, tactic } = team;
  const players = team.players.map((entry) => normalizePlayer({ ...entry }));
  return { id, name, teamId: id, formation, tactic, ...arrange(formation, players) };
}

export function createEmptySquad({ id, name, formation = "4-3-3" }) {
  return { id, name, teamId: null, formation, tactic: "balanced", ...arrange(formation, []) };
}

export function lineupCount(squad) {
  return squad.lineup.filter(({ player: entry }) => entry).length;
}

export function reformSquad(squad, formation) {
  if (!Object.hasOwn(FORMATIONS, formation) || formation === squad.formation) return squad;
  const currentPlayers = squad.lineup.flatMap(({ player: entry }) => entry ? [entry] : []);
  if (currentPlayers.length === squad.lineup.length) {
    return { ...squad, formation, ...arrange(formation, [...currentPlayers, ...squad.reserve]) };
  }
  const { lineup, reserve } = arrange(formation, currentPlayers);
  return { ...squad, formation, lineup, reserve: [...reserve, ...squad.reserve] };
}
