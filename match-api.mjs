import { randomUUID } from "node:crypto";
import { ApiError, readJson, sendJson } from "./catalog-api.mjs";
import { MatchAiError, generateAiScenes, matchAiProvider } from "./match-ai.mjs";
import { captureReplay, createMatchTimeline, finalizeMatchOutcome } from "./matchcast.mjs";
import { FOOT_LABELS, TRAIT_EFFECT_LABELS, getPlayerSkills, normalizePlayer } from "./player-profiles.mjs";
import { simulateMatch } from "./simulation.mjs";
import { FORMATIONS, POSITIONS, TACTICS, TEAMS, createSquad, lineupShirtNumbers } from "./squads.mjs";
import { parseTacticalNote } from "./tactics-note.mjs";
import { MAX_BENCH, MAX_SUBSTITUTIONS, isSubstitutionMinute, matchBench, restoreWorkspace } from "./team-workspace.mjs";

const uuidPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const aiWindowMs = 60_000;
const maxAiStarts = 12;
const maxAiInFlight = 2;

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function shortText(value, limit) {
  return typeof value === "string" && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value) ? value.trim() : "";
}

function skill(value, fallback = 70) {
  return Number.isFinite(value) ? Math.min(99, Math.max(1, Math.round(value))) : fallback;
}

function safeTrait(value) {
  const label = shortText(value?.label, 80);
  if (!label) return undefined;
  const effect = typeof value.effect === "string" && Object.hasOwn(TRAIT_EFFECT_LABELS, value.effect) ? value.effect : "";
  return { label, effect };
}

function validatedPlayer(value, registered) {
  const id = shortText(value?.id, 100);
  const player = registered.get(id) ?? value;
  const name = shortText(player?.name, 100);
  if (!record(player) || !id || !name || typeof player.position !== "string" || !Object.hasOwn(POSITIONS, player.position)) {
    throw new ApiError(400, "스쿼드에 올바른 선수 정보를 입력해 주세요.");
  }
  const { position } = player;
  const rating = skill(player.rating);
  const normalized = normalizePlayer(player);
  const skills = Object.fromEntries(Object.keys(getPlayerSkills(position)).map((key) => [key, skill(normalized[key], rating)]));
  const preferredFoot = typeof player.preferredFoot === "string" && Object.hasOwn(FOOT_LABELS, player.preferredFoot)
    ? player.preferredFoot : undefined;
  const shirtNumber = Number.isInteger(player.shirtNumber) && player.shirtNumber >= 1 && player.shirtNumber <= 99
    ? player.shirtNumber : undefined;
  const strength = safeTrait(player.customTraits?.strength);
  const weakness = safeTrait(player.customTraits?.weakness);
  return { id, name, position, rating, ...skills,
    ...(preferredFoot ? { preferredFoot } : {}), ...(shirtNumber ? { shirtNumber } : {}),
    ...(strength || weakness ? { customTraits: { strength, weakness } } : {}),
  };
}

function validatedSquad(value, clubs) {
  const id = shortText(value?.id, 100);
  const name = shortText(value?.name, 100);
  if (!record(value) || !id || !name || typeof value.formation !== "string" || !Object.hasOwn(FORMATIONS, value.formation)
      || typeof value.tactic !== "string" || !Object.hasOwn(TACTICS, value.tactic)
      || !Array.isArray(value.lineup) || value.lineup.length !== 11
      || !Array.isArray(value.reserve) || value.reserve.length > MAX_BENCH
      || (value.benchIds !== undefined && (!Array.isArray(value.benchIds) || value.benchIds.length > MAX_BENCH))) {
    throw new ApiError(400, "스쿼드, 선발 11명, 경기 벤치를 확인해 주세요.");
  }
  const registered = new Map(clubs.flatMap(({ players }) => Array.isArray(players) ? players.map((player) => [player?.id, player]) : []));
  const positions = new Set(FORMATIONS[value.formation].map(({ slotId }) => slotId));
  const lineup = value.lineup.map((entry) => {
    if (!record(entry) || !positions.has(entry.slotId)) throw new ApiError(400, "선발 선수의 포지션을 확인해 주세요.");
    return { slotId: entry.slotId, player: validatedPlayer(entry.player, registered) };
  });
  const reserve = value.reserve.map((player) => validatedPlayer(player, registered));
  if (new Set(lineup.map(({ slotId }) => slotId)).size !== 11
      || new Set([...lineup.map(({ player }) => player.id), ...reserve.map((player) => player.id)]).size !== 11 + reserve.length) {
    throw new ApiError(400, "선수나 선발 포지션을 중복해서 선택할 수 없어요.");
  }
  const sanitized = {
    id, name, formation: value.formation, tactic: value.tactic, lineup, reserve,
    teamId: shortText(value.teamId, 100) || null,
    benchIds: value.benchIds, benchLimit: value.benchLimit,
    tacticalNote: typeof value.tacticalNote === "string" ? value.tacticalNote.slice(0, 380) : "",
  };
  const [{ squad }] = restoreWorkspace({ version: 2, activeTeamId: id, teams: [{ squad: sanitized }] }).teams;
  squad.reserve = matchBench(squad);
  return squad;
}

function validatedSubstitutions(rows, squad) {
  if (!Array.isArray(rows) || rows.length > MAX_SUBSTITUTIONS) {
    throw new ApiError(400, `교체 계획은 ${MAX_SUBSTITUTIONS}건까지 등록할 수 있어요.`);
  }
  const slots = new Set(squad.lineup.map(({ slotId }) => slotId));
  const bench = new Map(squad.reserve.map((player) => [player.id, player]));
  return rows.map((row) => {
    if (!record(row) || !isSubstitutionMinute(row.minute) || !slots.has(row.slotId) || !bench.has(row.playerId)) {
      throw new ApiError(400, "교체할 선수와 교체 시간(1–89분)을 확인해 주세요.");
    }
    const { slotId, playerId, minute } = row;
    const player = bench.get(playerId);
    slots.delete(slotId);
    bench.delete(playerId);
    return { slotId, player, minute };
  });
}

function checkOrigin(request, appOrigin) {
  const origin = appOrigin || `${request.socket?.encrypted ? "https" : "http"}://${request.headers.host}`;
  const site = request.headers["sec-fetch-site"];
  if (request.headers.origin !== origin || (site && site !== "same-origin")) {
    throw new ApiError(403, "같은 사이트에서 보낸 경기 요청만 사용할 수 있어요.");
  }
  return origin;
}

function teamColor(team) {
  return /^#[\da-f]{6}$/i.test(team?.color ?? "") ? team.color : "#bcf36c";
}

export function createMatchApi({ matches, readCatalog, userFor = () => null, ollamaModel = "", aiKey = "", aiModel = "", appOrigin = "", fetchImpl = globalThis.fetch }) {
  const aiConfig = { ollamaModel, aiKey, aiModel, fetchImpl };
  const provider = matchAiProvider(aiConfig);
  const aiAvailable = Boolean(provider);
  const inFlightLimit = provider === "ollama" ? 1 : maxAiInFlight;
  const aiStarts = [];
  let aiInFlight = 0;

  async function scenesFor(match) {
    if (!aiAvailable) throw new ApiError(503, "서버에 AI 경기 생성 모델을 설정해 주세요.");
    const now = Date.now();
    while (aiStarts.length && now - aiStarts[0] >= aiWindowMs) aiStarts.shift();
    if (aiInFlight >= inFlightLimit || aiStarts.length >= maxAiStarts) {
      throw new ApiError(429, "AI 경기 생성 요청이 많아요. 잠시 후 다시 시도해 주세요.");
    }
    aiStarts.push(now);
    aiInFlight += 1;
    try {
      return await generateAiScenes({ ...match, ...aiConfig });
    } finally {
      aiInFlight -= 1;
    }
  }

  async function generateReport(data) {
    if (!record(data) || !["standard", "ai"].includes(data.mode) || !shortText(data.opponentId, 100)) {
      throw new ApiError(400, "상대 팀과 경기 생성 방식을 확인해 주세요.");
    }
    const clubs = [...TEAMS, ...(await readCatalog()).filter(record)];
    const club = clubs.find(({ id }) => id === data.opponentId);
    if (!club || !Array.isArray(club.players) || !Object.hasOwn(FORMATIONS, club.formation)) {
      throw new ApiError(404, "선택한 상대 팀을 찾을 수 없어요.");
    }
    const squad = validatedSquad(data.squad, clubs);
    const substitutions = validatedSubstitutions(data.substitutions, squad);
    const opponent = createSquad(club);
    opponent.reserve = matchBench(opponent);
    const shirtNumbers = { home: lineupShirtNumbers(squad), away: lineupShirtNumbers(opponent) };
    const tacticalPlan = parseTacticalNote(squad.tacticalNote, squad, shirtNumbers.home);
    const outcome = simulateMatch({ squad, opponent, substitutions, tacticalPlan });
    const match = { squad, opponent, outcome, substitutions, tacticalPlan, shirtNumbers };
    const scenes = data.mode === "ai" ? await scenesFor(match) : undefined;
    const events = createMatchTimeline({ ...match, scenes });
    const homeColor = teamColor(clubs.find(({ id }) => id === squad.teamId));
    return { ...finalizeMatchOutcome(outcome, events), id: randomUUID(), createdAt: new Date().toISOString(), squadId: squad.id,
      squadName: squad.name, opponentName: opponent.name, homeColor, awayColor: teamColor(club),
      replay: captureReplay({ ...match, events }), source: data.mode,
    };
  }

  return async (request, response, path) => {
    const collection = path === "/api/matches";
    const finishId = /^\/api\/matches\/([^/]+)\/finish$/.exec(path)?.[1];
    if (!collection && !finishId) return false;
    try {
      const { method } = request;
      const owner = (await userFor(request))?.id;
      if (request.headers["x-pocket-account"] !== undefined && request.headers["x-pocket-account"] !== (owner ?? "guest")) {
        throw new ApiError(401, "이 탭의 로그인 상태가 바뀌었어요.");
      }
      if (collection && method === "GET") {
        sendJson(response, 200, { reports: owner ? await matches.list(owner) : [], aiAvailable });
        return true;
      }
      if (method !== "POST") {
        response.setHeader("Allow", collection ? "GET, POST" : "POST");
        throw new ApiError(405, "이 주소에서 지원되지 않는 요청 방식입니다.");
      }
      checkOrigin(request, appOrigin);
      if (collection) {
        const data = await readJson(request);
        const report = await generateReport(data);
        if (owner) await matches.create(owner, report);
        sendJson(response, 201, { report, persistent: Boolean(owner) });
      } else {
        request.resume();
        if (!owner) throw new ApiError(401, "경기 기록을 저장하려면 로그인해 주세요.");
        const report = uuidPattern.test(finishId) ? await matches.finish(owner, finishId) : null;
        if (!report) throw new ApiError(404, "이 브라우저에 저장된 경기 기록을 찾을 수 없어요.");
        sendJson(response, 200, { report });
      }
    } catch (error) {
      request.resume();
      const known = error instanceof ApiError || error instanceof MatchAiError;
      if (!known) console.error("Could not process match request:", error.code ?? error.name);
      sendJson(response, known ? error.status : 500, {
        error: known ? error.message : "경기 기록을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.",
      });
    }
    return true;
  };
}
