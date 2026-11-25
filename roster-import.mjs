import { getPlayerSkills } from "./player-profiles.mjs";
import { POSITIONS } from "./squads.mjs";

export const MAX_ROSTER_CSV_BYTES = 8 * 1024 * 1024;
export const MAX_BULK_REGISTRATION = 40;

const columns = ["season", "competition", "club", "player", "position", "shirt_number"];
const defaultPositions = { DF: "CB", MF: "CM", FW: "ST" };

function csvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closed = false;
  const invalid = () => new Error("CSV에서 따옴표나 열 구분을 읽을 수 없어요.");
  const endField = () => {
    row.push(field.trim());
    field = "";
    closed = false;
  };
  const endRow = () => {
    endField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += char; index += 1; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === ",") endField();
    else if (char === "\n" || char === "\r") {
      endRow();
      if (char === "\r" && text[index + 1] === "\n") index += 1;
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === '"' || closed) throw invalid();
    else field += char;
  }
  if (quoted) throw invalid();
  endRow();
  return rows;
}

function validLabel(value, max) {
  return Boolean(value && Array.from(value).length <= max && !/[\x00-\x1f\x7f]/.test(value));
}

function sourceAddress(language, revision) {
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i.test(language) || !/^[1-9]\d{0,19}$/.test(revision)) return undefined;
  return `https://${language.toLowerCase()}.wikipedia.org/w/index.php?oldid=${revision}`;
}

export function rosterDraftErrors(team) {
  const errors = [];
  if (!validLabel(team.name, 60) || !validLabel(team.league, 48)) errors.push("팀이나 리그 이름이 너무 길거나 비어 있어요.");
  if (team.sourceProvider === "Wikipedia" && !team.sourceUrl) errors.push("이 팀의 위키백과 출처 버전을 확인해 주세요.");
  if (!team.players.some(({ position }) => position === "GK") || team.players.filter(({ position }) => position !== "GK").length < 10) {
    errors.push("등록하려면 골키퍼 1명과 필드 선수 10명 이상이 필요해요.");
  }
  return errors;
}

function finishGroup({ id, team, counts }) {
  const warnings = [];
  if (counts.departed) warnings.push(`시즌 중 팀을 떠난 선수 ${counts.departed}명을 제외했어요.`);
  if (counts.incomplete) warnings.push(`이름이나 포지션이 없는 선수 ${counts.incomplete}명을 제외했어요.`);
  if (counts.generic) warnings.push("수비수는 CB, 미드필더는 CM, 공격수는 ST로 초안을 만들었어요.");
  if (counts.duplicateShirts) warnings.push(`중복 등번호 ${counts.duplicateShirts}개는 자동 배정으로 뒀어요.`);
  if (team.players.length > 40) {
    const keeper = team.players.find(({ position }) => position === "GK");
    team.players = keeper ? [keeper, ...team.players.filter((player) => player !== keeper).slice(0, 39)] : team.players.slice(0, 40);
    warnings.push("등록 정원에 맞춰 첫 골키퍼와 원본 순서대로 최대 40명을 남겼어요.");
  }
  return { id, team, season: team.season, warnings, errors: rosterDraftErrors(team) };
}

export function readRosterCsv(text) {
  const [header = [], ...rows] = csvRows(text.replace(/^\uFEFF/, ""));
  if (new Set(header).size !== header.length || columns.some((key) => !header.includes(key))) {
    throw new Error("공용 팀 명단 CSV 형식인지 확인해 주세요.");
  }
  const groups = new Map();
  for (const [number, row] of rows.entries()) {
    if (row.length !== header.length) throw new Error(`CSV ${number + 2}번째 줄의 열 개수가 맞지 않아요.`);
    const entry = Object.fromEntries(header.map((key, index) => [key, row[index]]));
    const { season, competition, league, club, player, stint,
      source_lang: language, source_revid: revision, source_provider: provider } = entry;
    if (!/^20\d{2}(?:\/\d{2})?$/.test(season) || !club || !competition) {
      throw new Error(`CSV ${number + 2}번째 줄의 시즌, 리그 또는 팀 이름을 확인해 주세요.`);
    }
    if (provider && !["OpenFootballBase", "Wikipedia"].includes(provider)) {
      throw new Error(`CSV ${number + 2}번째 줄의 명단 출처를 확인해 주세요.`);
    }
    const sourceProvider = provider || "OpenFootballBase";
    const sourceUrl = sourceAddress(language, revision);
    const key = JSON.stringify([season, club.normalize("NFKC").replace(/\s+/g, " ").toLowerCase()]);
    if (!groups.has(key)) groups.set(key, {
      id: `team-${groups.size + 1}`,
      team: { name: `${club} (${season})`, league: league || competition, season, sourceProvider, sourceUrl, players: [] },
      counts: { departed: 0, generic: 0, incomplete: 0, duplicateShirts: 0 },
      numbers: new Set(),
    });
    const { team, counts, numbers } = groups.get(key);
    if (team.sourceProvider !== sourceProvider || (sourceProvider === "Wikipedia" && team.sourceUrl !== sourceUrl)) {
      throw new Error(`CSV ${number + 2}번째 줄의 명단 출처가 같은 팀의 다른 선수와 달라요.`);
    }
    if (stint === "left_mid") { counts.departed += 1; continue; }
    const sourcePosition = entry.position.toUpperCase();
    const position = Object.hasOwn(defaultPositions, sourcePosition) ? defaultPositions[sourcePosition] : sourcePosition;
    if (!validLabel(player, 48) || !Object.hasOwn(POSITIONS, position)) { counts.incomplete += 1; continue; }
    if (position !== sourcePosition) counts.generic += 1;
    const shirtNumber = /^[1-9]\d?$/.test(entry.shirt_number) ? Number(entry.shirt_number) : undefined;
    const playerDraft = { name: player, position, ...Object.fromEntries(Object.keys(getPlayerSkills(position)).map((skill) => [skill, 70])) };
    if (numbers.has(shirtNumber)) counts.duplicateShirts += 1;
    else if (shirtNumber) { numbers.add(shirtNumber); playerDraft.shirtNumber = shirtNumber; }
    team.players.push(playerDraft);
  }
  if (!groups.size) throw new Error("CSV에 선수 명단이 없어요.");
  return [...groups.values()].map(finishGroup).sort((a, b) => a.team.league.localeCompare(b.team.league) || a.team.name.localeCompare(b.team.name));
}
