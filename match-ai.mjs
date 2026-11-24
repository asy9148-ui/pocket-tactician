import { getPlayerSkills } from "./player-profiles.mjs";
import { FORMATIONS, POSITIONS, TACTICS } from "./squads.mjs";

const sides = ["home", "away"];
const eventTypes = ["attack", "chance", "save", "goal"];
const supportedTactics = ["inverted-fullback", "lavolpiana", "single-pivot", "double-pivot"];
const minOpenPlay = 5;
const maxOpenPlay = 10;

export class MatchAiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function lineupSlots(team) {
  const formation = Object.hasOwn(FORMATIONS, team.formation) ? FORMATIONS[team.formation] : [];
  const occupied = new Set(team.lineup.filter(({ player }) => player).map(({ slotId }) => slotId));
  return new Map(formation.filter(({ slotId }) => occupied.has(slotId)).map(({ slotId, position }) => [slotId, position]));
}

function summarizePlayer(player, matchPosition, form) {
  const position = Object.hasOwn(POSITIONS, player.position) ? player.position : matchPosition;
  const skills = Object.keys(getPlayerSkills(position))
    .filter((key) => Number.isFinite(player[key]))
    .map((key) => [key, Math.max(1, Math.min(99, Math.round(player[key])))]);
  return { position, skills: Object.fromEntries(skills), ...(Number.isFinite(form) ? { form } : {}) };
}

function summarizeTeam(team, slots, formAt) {
  return {
    formation: team.formation,
    tactic: Object.hasOwn(TACTICS, team.tactic) ? team.tactic : "balanced",
    lineup: team.lineup.filter(({ slotId }) => slots.has(slotId)).map(({ slotId, player }) => ({
      slotId, slotPosition: slots.get(slotId), ...summarizePlayer(player, slots.get(slotId), formAt(slotId)),
    })),
  };
}

function buildContext(squad, opponent, slots, outcome, substitutions, tacticalPlan) {
  const form = new Map((outcome.performances ?? []).map(({ side, slotId, start, form }) => [`${side}:${slotId}:${start}`, form]));
  return {
    score: Object.fromEntries(sides.map((side, index) => [side, outcome.score[index]])),
    home: summarizeTeam(squad, slots.home, (slotId) => form.get(`home:${slotId}:0`)),
    away: summarizeTeam(opponent, slots.away, (slotId) => form.get(`away:${slotId}:0`)),
    substitutions: substitutions.map(({ slotId, minute, player }) => ({
      slotId, minute, ...summarizePlayer(player, slots.home.get(slotId), form.get(`home:${slotId}:${minute}`)),
    })),
    homeTactics: (tacticalPlan?.instructions ?? []).slice(0, 4)
      .filter(({ type }) => supportedTactics.includes(type))
      .map(({ type, slotIds }) => ({ type, slotIds: slotIds.filter((id) => slots.home.has(id)) })),
    momentum: outcome.momentum?.map(({ minute, home }) => [minute, home]),
  };
}

function sceneSchema(slots, goals) {
  const slot = { type: "string", enum: [...new Set([...slots.home.keys(), ...slots.away.keys()])] };
  return {
    type: "object",
    properties: {
      events: {
        type: "array", minItems: goals + minOpenPlay, maxItems: goals + maxOpenPlay,
        items: {
          type: "object",
          properties: {
            minute: { type: "integer", minimum: 1, maximum: 89 },
            side: { type: "string", enum: sides },
            type: { type: "string", enum: eventTypes },
            actorSlot: slot,
            targetSlot: slot,
            defenderSlot: slot,
          },
          required: ["minute", "side", "type", "actorSlot"],
          additionalProperties: false,
        },
      },
    },
    required: ["events"],
    additionalProperties: false,
  };
}

function validateScenes(events, slots, score, reservedMinutes) {
  const invalid = () => new MatchAiError(502, "AI 응답의 경기 장면이 시간, 포지션 또는 스코어 조건과 맞지 않아요.");
  const expectedGoals = score[0] + score[1];
  if (!Array.isArray(events) || events.length < expectedGoals + minOpenPlay || events.length > expectedGoals + maxOpenPlay) {
    throw invalid();
  }
  const goals = { home: 0, away: 0 };
  let previousMinute = 0;
  const scenes = [];
  for (const event of events) {
    if (!event || typeof event !== "object" || Array.isArray(event)) throw invalid();
    const { minute, side, type, actorSlot, targetSlot, defenderSlot } = event;
    if (!Number.isInteger(minute) || minute <= previousMinute || minute > 89 || reservedMinutes.has(minute)
        || !sides.includes(side) || !eventTypes.includes(type)) throw invalid();
    const attack = slots[side];
    const defense = slots[side === "home" ? "away" : "home"];
    if (!attack.has(actorSlot) || attack.get(actorSlot) === "GK") throw invalid();
    if (targetSlot !== undefined && (!attack.has(targetSlot) || targetSlot === actorSlot)) throw invalid();
    const defender = defenderSlot ?? (type === "save" ? [...defense].find(([, position]) => position === "GK")?.[0] : undefined);
    if (defenderSlot === null || (defender !== undefined && (!defense.has(defender) || (defense.get(defender) === "GK") !== (type === "save")))) {
      throw invalid();
    }
    if (type === "save" && !defender) throw invalid();
    if (type === "goal") goals[side] += 1;
    previousMinute = minute;
    scenes.push({ minute, side, type, actorSlot, ...(targetSlot && { targetSlot }), ...(defender && { defenderSlot: defender }) });
  }
  if (goals.home !== score[0] || goals.away !== score[1]) throw invalid();
  return scenes;
}

export async function generateAiScenes({ squad, opponent, outcome, substitutions = [], tacticalPlan, aiKey, aiModel, fetchImpl = globalThis.fetch }) {
  if (!aiKey || !/^gemini-[a-z0-9.-]{1,80}$/i.test(aiModel) || typeof fetchImpl !== "function") {
    throw new MatchAiError(503, "서버에 AI 경기 생성을 위한 Gemini API 키와 모델을 설정해 주세요.");
  }
  const slots = { home: lineupSlots(squad), away: lineupSlots(opponent) };
  const score = outcome.score;
  const reservedMinutes = new Set([45, 46, ...substitutions.map(({ minute }) => minute)]);
  const context = buildContext(squad, opponent, slots, outcome, substitutions, tacticalPlan);
  const prompt = [
    "Build a football match timeline as structured JSON. Keep the exact home and away goal totals from score.",
    `Alongside those goals, create ${minOpenPlay}–${maxOpenPlay} total non-goal events across both halves. Vary the teams, players, attack, chance (missed shot), and save (shot stopped by the opposing keeper).`,
    `Use strictly increasing unique minutes from 1 to 89. Avoid these reserved minutes: ${[...reservedMinutes].sort((a, b) => a - b).join(", ")}.`,
    "The side is always the attacking team. Use only slotIds from the relevant lineup. actorSlot is the outfield attacker who receives or carries the ball and takes any shot.",
    "When a teammate supplies a pass to the actor, set targetSlot to that different teammate on the same side. For a save, use the opposing GK slot as defenderSlot. For other events, defenderSlot is an optional opposing outfield marker.",
    "Base scene selection on slot positions, player skills, match-day form (a signed adjustment to skills), tactics, and home momentum. Each momentum entry is [minute, home percent]. A substitution replaces the player at that slot from that minute onward. Do not add events outside the schema.",
    JSON.stringify(context),
  ].join("\n");
  let body;
  try {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${aiModel}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": aiKey },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: sceneSchema(slots, score[0] + score[1]),
          maxOutputTokens: 8192,
        },
      }),
    });
    if (response.status === 429) throw new MatchAiError(429, "AI 경기 생성 요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요.");
    if (!response.ok) throw new MatchAiError(502, "Gemini에서 경기 장면을 받아오지 못했어요. 서버의 키와 모델을 확인해 주세요.");
    body = await response.json();
  } catch (error) {
    if (error instanceof MatchAiError) throw error;
    throw new MatchAiError(502, "AI 경기 장면을 받아오는 중 연결이 끊기거나 응답 시간이 초과됐어요.");
  }

  let events;
  try {
    const parts = body?.candidates?.[0]?.content?.parts;
    const content = Array.isArray(parts)
      ? parts.filter((part) => !part?.thought && typeof part?.text === "string").map(({ text }) => text).join("")
      : "";
    events = JSON.parse(content)?.events;
  } catch {
    throw new MatchAiError(502, "Gemini가 읽을 수 있는 경기 장면 목록을 반환하지 않았어요.");
  }
  return validateScenes(events, slots, score, reservedMinutes);
}
