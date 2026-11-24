import { ApiError, readJson, sendJson } from "./catalog-api.mjs";
import { FOOT_LABELS, TRAIT_EFFECT_LABELS, getPlayerSkills } from "./player-profiles.mjs";
import { FORMATIONS, POSITIONS, TACTICS } from "./squads.mjs";
import { MAX_BENCH, MAX_SUBSTITUTIONS, restoreWorkspace } from "./team-workspace.mjs";

const maxBytes = 1024 * 1024;
const maxTeams = 100;
const maxRoster = 256;
const maxTrainingRecords = 100;
const legacyKeeperSkills = Object.keys(getPlayerSkills("CM"));

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function shortText(value, length) {
  return typeof value === "string" && value.length <= length ? value : "";
}

function validSkill(value) {
  return Number.isInteger(value) && value >= 1 && value <= 99;
}

function choice(options, value) {
  return typeof value === "string" && Object.hasOwn(options, value);
}

function trait(value) {
  const label = shortText(value?.label, 160);
  return label ? { label, effect: choice(TRAIT_EFFECT_LABELS, value?.effect) ? value.effect : "" } : null;
}

function cleanPlayer(player) {
  const id = shortText(player?.id, 120);
  const name = shortText(player?.name, 120);
  if (!object(player) || !id.trim() || !name.trim() || !choice(POSITIONS, player.position) || !validSkill(player.rating)) {
    throw new ApiError(400, "스쿼드의 선수 정보를 확인해 주세요.");
  }
  const { position, rating, preferredFoot, shirtNumber, styleReference, isCustom, customTraits } = player;
  const playerSkills = Object.keys(getPlayerSkills(position));
  if (position === "GK") playerSkills.push(...legacyKeeperSkills);
  const skills = Object.fromEntries(playerSkills.filter((key) => position !== "GK" || validSkill(player[key]))
    .map((key) => [key, validSkill(player[key]) ? player[key] : rating]));
  return {
    id, name, position, rating, ...skills,
    ...(shirtNumber === null || validSkill(shirtNumber) ? { shirtNumber } : {}),
    ...(preferredFoot === "" || choice(FOOT_LABELS, preferredFoot) ? { preferredFoot } : {}),
    ...(typeof styleReference === "string" ? { styleReference: shortText(styleReference, 120) } : {}),
    ...(typeof isCustom === "boolean" ? { isCustom } : {}),
    ...(object(customTraits) ? { customTraits: { strength: trait(customTraits.strength), weakness: trait(customTraits.weakness) } } : {}),
  };
}

function cleanTeam(team) {
  const { squad, training, substitutions } = team ?? {};
  if (!object(squad) || !shortText(squad.id, 120).trim() || !shortText(squad.name, 120).trim()
      || !choice(FORMATIONS, squad.formation) || !choice(TACTICS, squad.tactic)
      || !Array.isArray(squad.lineup) || !Array.isArray(squad.reserve)
      || squad.lineup.length !== FORMATIONS[squad.formation].length || squad.lineup.length + squad.reserve.length > maxRoster) {
    throw new ApiError(400, "팀 정보와 선수 명단을 확인해 주세요.");
  }
  const validSlots = new Set(FORMATIONS[squad.formation].map(({ slotId }) => slotId));
  const lineup = squad.lineup.map((slot) => {
    if (!object(slot) || !validSlots.delete(slot.slotId)) throw new ApiError(400, "선발 위치를 확인해 주세요.");
    return { slotId: slot.slotId, player: slot.player == null ? null : cleanPlayer(slot.player) };
  });
  const reserve = squad.reserve.map(cleanPlayer);
  const players = [...lineup.flatMap(({ player }) => player ? [player] : []), ...reserve];
  const playerIds = new Set(players.map(({ id }) => id));
  if (playerIds.size !== players.length) throw new ApiError(400, "팀에 들어간 중복 선수를 확인해 주세요.");

  return {
    squad: {
      id: squad.id, name: squad.name, teamId: squad.teamId === null ? null : shortText(squad.teamId, 120),
      formation: squad.formation, tactic: squad.tactic, lineup, reserve,
      tacticalNote: shortText(squad.tacticalNote, 380), benchLimit: squad.benchLimit,
      ...(Array.isArray(squad.benchIds) ? { benchIds: squad.benchIds.filter((id) => playerIds.has(id)).slice(0, MAX_BENCH) } : {}),
    },
    training: Array.isArray(training) ? training.slice(0, maxTrainingRecords).flatMap((entry) => {
      const { playerId, skill, gain, createdAt } = entry ?? {};
      return playerIds.has(playerId) && shortText(skill, 40) && Number.isInteger(gain) && gain >= 1 && gain <= 99
        && shortText(createdAt, 40) && Number.isFinite(Date.parse(createdAt)) ? [{ playerId, skill, gain, createdAt }] : [];
    }) : [],
    substitutions: Array.isArray(substitutions) ? substitutions.slice(0, MAX_SUBSTITUTIONS).map((plan) => ({
      slotId: shortText(plan?.slotId, 24), playerId: shortText(plan?.playerId, 120),
      minute: Number.isFinite(plan?.minute) ? plan.minute : null,
    })) : [],
  };
}

function cleanWorkspace(workspace) {
  if (!object(workspace) || workspace.version !== 2 || !Array.isArray(workspace.teams) || workspace.teams.length > maxTeams) {
    throw new ApiError(400, `저장할 팀은 최대 ${maxTeams}개까지 선택할 수 있어요.`);
  }
  const teams = workspace.teams.map(cleanTeam);
  if (new Set(teams.map(({ squad }) => squad.id)).size !== teams.length) throw new ApiError(400, "중복된 팀을 확인해 주세요.");
  const { reports, ...savedWorkspace } = restoreWorkspace({
    version: 2, teams, activeTeamId: shortText(workspace.activeTeamId, 120), opponentId: shortText(workspace.opponentId, 120),
  });
  return savedWorkspace;
}

export function createWorkspaceApi({ workspaces, userFor, appOrigin }) {
  return async function handleWorkspace(request, response, path) {
    if (path !== "/api/workspace") return false;
    try {
      if (request.method !== "GET" && request.method !== "POST") {
        response.setHeader("Allow", "GET, POST");
        throw new ApiError(405, "이 주소에서 지원되지 않는 요청 방식입니다.");
      }
      const user = await userFor(request);
      if (!user) throw new ApiError(401, "구글에 로그인해 주세요.");
      const expectedAccount = request.headers["x-pocket-account"];
      if (expectedAccount !== undefined && expectedAccount !== user.id) {
        throw new ApiError(401, "이 탭의 로그인 상태가 바뀌었어요.");
      }
      if (request.method === "GET") {
        sendJson(response, 200, await workspaces.read(user.id));
        return true;
      }

      const origin = appOrigin || `${request.socket?.encrypted ? "https" : "http"}://${request.headers.host}`;
      const site = request.headers["sec-fetch-site"];
      if (request.headers.origin !== origin || (site && site !== "same-origin")) {
        throw new ApiError(403, "같은 사이트에서 보낸 저장 요청만 사용할 수 있어요.");
      }
      const { revision, workspace } = await readJson(request, maxBytes) ?? {};
      if (!Number.isSafeInteger(revision) || revision < 0) throw new ApiError(400, "저장본을 다시 불러와 주세요.");
      const snapshot = await workspaces.save(user.id, revision, cleanWorkspace(workspace));
      if (!snapshot) throw new ApiError(409, "다른 탭이나 기기에서 먼저 저장했어요. 최신 저장본을 다시 불러와 주세요.");
      sendJson(response, 200, snapshot);
    } catch (error) {
      request.resume();
      if (error instanceof ApiError) sendJson(response, error.status, { error: error.message });
      else {
        console.error("Workspace request failed", error.code ?? error.name);
        sendJson(response, 500, { error: "스쿼드 저장 정보를 처리하지 못했어요." });
      }
    }
    return true;
  };
}
