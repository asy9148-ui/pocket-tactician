import { createSquad, FORMATIONS, POSITIONS, TACTICS, TEAMS, getTeam, lineupCount } from "./squads.mjs";
import { normalizePlayer } from "./player-profiles.mjs";

const samplePlayerIds = new Set(TEAMS.flatMap(({ players }) => players.map(({ id }) => id)));
export const MAX_BENCH = 9;
export const MAX_SUBSTITUTIONS = 5;

export function canEditSquad(squad) {
  return typeof squad?.id === "string" && Boolean(squad.id.trim())
    && typeof squad.name === "string" && Boolean(squad.name.trim())
    && Object.hasOwn(FORMATIONS, squad.formation) && Array.isArray(squad.lineup) && Array.isArray(squad.reserve);
}

export function canManageTeam(squad) {
  return canEditSquad(squad) && squad.teamId === null && !isCatalogId(squad.id);
}

function validBenchLimit(limit) {
  return Number.isInteger(limit) && limit >= 0 && limit <= MAX_BENCH;
}

export function getBenchLimit(squad) {
  return validBenchLimit(squad?.benchLimit) ? squad.benchLimit : MAX_BENCH;
}

function reserveById(squad) {
  const lineup = Array.isArray(squad?.lineup) ? squad.lineup : [];
  const candidates = Array.isArray(squad?.reserve) ? squad.reserve : [];
  const occupied = new Set(lineup.map((slot) => slot?.player?.id));
  const reserve = new Map();
  for (const player of candidates) {
    const id = player?.id;
    if (typeof id === "string" && id && !occupied.has(id) && !reserve.has(id)) reserve.set(id, player);
  }
  return reserve;
}

export function matchBench(squad) {
  const reserve = reserveById(squad);
  const limit = getBenchLimit(squad);
  const ids = Array.isArray(squad?.benchIds) ? squad.benchIds : [...reserve.keys()];
  return [...new Set(ids)].filter((id) => reserve.has(id)).slice(0, limit).map((id) => reserve.get(id));
}

export function maxPlannedSubstitutions(squad) {
  return Math.min(MAX_SUBSTITUTIONS, lineupCount(squad), matchBench(squad).length);
}

export function isSubstitutionMinute(minute) {
  return Number.isInteger(minute) && minute >= 1 && minute <= 89;
}

export function reconcileSubstitutions(record, previousLineup = record.squad.lineup) {
  const { lineup } = record.squad;
  const priorSlots = new Map(previousLineup.map(({ slotId, player }) => [slotId, player?.id]));
  const currentSlots = new Map(lineup.filter(({ player }) => player).map(({ slotId, player }) => [player.id, slotId]));
  const available = new Set(matchBench(record.squad).map(({ id }) => id));
  const selectedSlots = new Set();
  const selectedPlayers = new Set();
  const limit = maxPlannedSubstitutions(record.squad);
  const valid = [];
  for (const row of record.substitutions) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const slotId = row.slotId ? currentSlots.get(priorSlots.get(row.slotId)) : "";
    const playerId = row.playerId || "";
    if (row.slotId && (!slotId || selectedSlots.has(slotId))) continue;
    if (playerId && (!available.has(playerId) || selectedPlayers.has(playerId))) continue;
    selectedSlots.add(slotId);
    selectedPlayers.add(playerId);
    const minute = row.minute === undefined ? 65 : Number.isFinite(row.minute) ? row.minute : null;
    valid.push({ slotId, playerId, minute });
  }
  if (valid.length <= limit) {
    record.substitutions = valid;
    return;
  }
  const completed = valid.filter(({ slotId, playerId }) => slotId && playerId);
  const drafts = valid.filter(({ slotId, playerId }) => !slotId || !playerId);
  const retained = new Set([...completed, ...drafts].slice(0, limit));
  record.substitutions = valid.filter((plan) => retained.has(plan));
}

export function normalizeBench(squad) {
  const ids = matchBench(squad).map(({ id }) => id);
  squad.benchLimit = getBenchLimit(squad);
  squad.benchIds = ids;
  return squad;
}

export function setMatchBench(squad, limit, ids) {
  if (!canEditSquad(squad) || !validBenchLimit(limit) || !Array.isArray(ids) || ids.length > limit) return false;
  const reserve = reserveById(squad);
  const unique = new Set(ids);
  if (unique.size !== ids.length || [...unique].some((id) => !reserve.has(id))) return false;
  squad.benchLimit = limit;
  squad.benchIds = [...ids];
  return true;
}

function isCatalogId(id) {
  return typeof id === "string" && (Boolean(getTeam(id)) || id.startsWith("managed-"));
}

function starterTeam() {
  return { squad: normalizeBench(createSquad(TEAMS[0])), training: [], substitutions: [] };
}

function restoreTeam(record) {
  const squad = record?.squad;
  if (typeof squad?.id !== "string" || !squad.id || typeof squad.name !== "string"
      || !squad.name.trim() || !Object.hasOwn(FORMATIONS, squad.formation)
      || !Array.isArray(squad.lineup) || !Array.isArray(squad.reserve)) return null;

  const savedSlots = new Map(squad.lineup.filter(Boolean).map(({ slotId, player }) => [slotId, player]));
  const players = new Set();
  function takePlayer(player) {
    if (typeof player?.id !== "string" || !player.id || typeof player.name !== "string"
        || !Object.hasOwn(POSITIONS, player.position) || players.has(player.id)) return null;
    players.add(player.id);
    return normalizePlayer({ ...player });
  }

  const lineup = FORMATIONS[squad.formation].map(({ slotId, position }) => ({
    slotId, position, player: takePlayer(savedSlots.get(slotId)),
  }));
  const unassigned = squad.lineup.map((entry) => entry?.player);
  const reserve = [...squad.reserve, ...unassigned].map(takePlayer).filter(Boolean);
  const teamId = squad.teamId === null ? null
    : typeof squad.teamId === "string" && squad.teamId.trim() ? squad.teamId
    : isCatalogId(squad.id) ? squad.id : undefined;
  const tactic = Object.hasOwn(TACTICS, squad.tactic) ? squad.tactic : "balanced";
  const legacyPlan = record.substitution;
  const restored = {
    squad: normalizeBench({ ...squad, teamId, tactic, lineup, reserve }),
    training: Array.isArray(record.training) ? record.training : [],
    substitutions: Array.isArray(record.substitutions) ? record.substitutions
      : (legacyPlan?.slotId || legacyPlan?.playerId) ? [legacyPlan] : [],
  };
  reconcileSubstitutions(restored);
  return restored;
}

export function restoreWorkspace(saved) {
  const records = saved?.version === 1 ? [saved]
    : saved?.version === 2 && Array.isArray(saved.teams) ? saved.teams : [];
  const teams = [];
  const ids = new Set();
  for (const raw of records) {
    const record = restoreTeam(raw);
    if (!record || ids.has(record.squad.id)) continue;
    ids.add(record.squad.id);
    teams.push(record);
  }

  const savedEmpty = saved?.version === 2 && Array.isArray(saved.teams) && saved.teams.length === 0;
  if (!teams.length && !savedEmpty) teams.push(starterTeam());
  const activeTeamId = ids.has(saved?.activeTeamId) ? saved.activeTeamId : teams[0]?.squad.id ?? null;
  const opponentId = isCatalogId(saved?.opponentId) ? saved.opponentId : "liverpool";
  const reports = Array.isArray(saved?.reports) ? saved.reports.filter((report) => typeof report?.id === "string") : [];
  return { version: 2, activeTeamId, teams, opponentId, reports };
}

export function getActiveTeam(workspace) {
  return workspace.teams.find((record) => record.squad.id === workspace.activeTeamId);
}

export function addTeam(workspace, squad) {
  const team = restoreTeam({ squad });
  if (!team || workspace.teams.some((record) => record.squad.id === team.squad.id)) return false;
  workspace.teams.push(team);
  workspace.activeTeamId = team.squad.id;
  return true;
}

export function switchTeam(workspace, id) {
  if (!workspace.teams.some((record) => record.squad.id === id)) return false;
  workspace.activeTeamId = id;
  return true;
}

export function isCustomPlayer(player) {
  const id = player?.id;
  if (typeof id !== "string" || !id) return false;
  // Older saves lack the flag. Catalog snapshots keep their original IDs even
  // when the club catalog is unavailable, so they can still be identified.
  return !samplePlayerIds.has(id) && !id.startsWith("managed-") && player.isCustom !== false;
}

export function deleteOwnedPlayer(record, playerId) {
  if (!canEditSquad(record?.squad)) return false;
  const { lineup, reserve } = record.squad;
  const slot = lineup.find(({ player }) => player?.id === playerId);
  const benchIndex = reserve.findIndex(({ id }) => id === playerId);
  if (!isCustomPlayer(slot?.player ?? reserve[benchIndex])) return false;

  normalizeBench(record.squad);
  if (slot) slot.player = null;
  else reserve.splice(benchIndex, 1);
  record.squad.benchIds = record.squad.benchIds.filter((id) => id !== playerId);

  record.training = record.training.filter((entry) => entry?.playerId !== playerId);
  reconcileSubstitutions(record);
  return true;
}

export function deleteSavedTeam(workspace, id) {
  const index = workspace.teams.findIndex(({ squad }) => squad.id === id);
  if (index < 0) return false;
  workspace.teams.splice(index, 1);
  if (workspace.activeTeamId === id) {
    workspace.activeTeamId = workspace.teams[index]?.squad.id ?? workspace.teams.at(-1)?.squad.id ?? null;
  }
  return true;
}
