import { getPlayerSkills } from "./player-profiles.mjs";
import { FORMATIONS, POSITIONS, TACTICS } from "./squads.mjs";
import { createMatchTimeline } from "./matchcast.mjs";

const sides = ["home", "away"];
const eventTypes = ["attack", "chance", "save", "goal"];
const supportedTactics = ["inverted-fullback", "lavolpiana", "single-pivot", "double-pivot"];
const minOpenPlay = 5;
const maxOpenPlay = 10;
const ollamaChatUrl = "http://127.0.0.1:11434/api/chat";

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

function planLocalScenes(match, slots, context) {
  const events = createMatchTimeline(match).filter(({ type }) => eventTypes.includes(type));
  const moments = Object.fromEntries(events.map(({ minute, side, type }, index) => [
    `scene${index + 1}`, { minute, side, type },
  ]));
  const properties = Object.fromEntries(Object.entries(moments).map(([key, { side, type }]) => {
    const lineup = [...slots[side]];
    const skills = {
      actorSlot: { type: "string", enum: lineup.filter(([, position]) => position !== "GK").map(([id]) => id) },
      targetSlot: { type: "string", enum: lineup.map(([id]) => id) },
    };
    const required = ["actorSlot"];
    if (type !== "goal") {
      skills.type = { type: "string", enum: eventTypes.filter((event) => event !== "goal") };
      required.push("type");
    }
    return [key, { type: "object", properties: skills, required, additionalProperties: false }];
  }));
  const format = { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
  const prompt = [
    "Plan each football scene in this JSON. The minute, attacking side and goals are fixed by the match engine.",
    "For each scene select an outfield actorSlot from the attacking side. Include targetSlot only if a different teammate passes to the actor.",
    "For non-goal scenes choose attack, chance (a missed shot) or save (a shot blocked by the opposing keeper). Use each team's tactics and best-fit players to vary the action.",
    "Return one object with all scene keys. For goals supply only player slots. Use lineup slotId values exactly.",
    JSON.stringify({ ...context, scenes: moments }),
  ].join("\n");
  return { moments, format, prompt };
}

function scenesFromLocalPlan(choices, moments) {
  return Object.entries(moments).map(([key, moment]) => {
    const { actorSlot, targetSlot, type } = choices?.[key] ?? {};
    return { ...moment, type: moment.type === "goal" ? "goal" : type, actorSlot,
      ...(targetSlot !== actorSlot && { targetSlot }) };
  });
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

export function matchAiProvider({ ollamaModel, aiKey, aiModel, fetchImpl }) {
  if (typeof fetchImpl !== "function") return null;
  if (ollamaModel) {
    const localTag = /^[a-z0-9][a-z0-9_.-]{0,63}(?::[a-z0-9][a-z0-9_.-]{0,63})?$/i;
    return localTag.test(ollamaModel) && !/(?:^|[-:])cloud(?:$|[-:])/i.test(ollamaModel) ? "ollama" : null;
  }
  return aiKey && /^gemini-[a-z0-9.-]{1,80}$/i.test(aiModel) ? "gemini" : null;
}

export async function generateAiScenes({ squad, opponent, outcome, substitutions = [], tacticalPlan, ollamaModel, aiKey, aiModel, fetchImpl = globalThis.fetch }) {
  const provider = matchAiProvider({ ollamaModel, aiKey, aiModel, fetchImpl });
  if (!provider) throw new MatchAiError(503, "서버에 AI 경기 생성 모델을 설정해 주세요.");
  const slots = { home: lineupSlots(squad), away: lineupSlots(opponent) };
  const score = outcome.score;
  const reservedMinutes = new Set([45, 46, ...substitutions.map(({ minute }) => minute)]);
  const context = buildContext(squad, opponent, slots, outcome, substitutions, tacticalPlan);
  const local = provider === "ollama";
  const localPlan = local ? planLocalScenes({ squad, opponent, outcome, substitutions }, slots, context) : null;
  const prompt = [
    "Build a football match timeline as structured JSON. Keep the exact home and away goal totals from score.",
    `Alongside those goals, create ${minOpenPlay}–${maxOpenPlay} total non-goal events across both halves. Vary the teams, players, attack, chance (missed shot), and save (shot stopped by the opposing keeper).`,
    `Use strictly increasing unique minutes from 1 to 89. Avoid these reserved minutes: ${[...reservedMinutes].sort((a, b) => a - b).join(", ")}.`,
    "The side is always the attacking team. Use only slotIds from the relevant lineup. actorSlot is the outfield attacker who receives or carries the ball and takes any shot.",
    "When a teammate supplies a pass to the actor, set targetSlot to that different teammate on the same side. For a save, use the opposing GK slot as defenderSlot. For other events, defenderSlot is an optional opposing outfield marker.",
    "Base scene selection on slot positions, player skills, match-day form (a signed adjustment to skills), tactics, and home momentum. Each momentum entry is [minute, home percent]. A substitution replaces the player at that slot from that minute onward. Do not add events outside the schema.",
    JSON.stringify(context),
  ].join("\n");
  const url = local ? ollamaChatUrl : `https://generativelanguage.googleapis.com/v1beta/models/${aiModel}:generateContent`;
  const headers = { "Content-Type": "application/json", ...(local ? {} : { "x-goog-api-key": aiKey }) };
  const payload = local ? {
    model: ollamaModel,
    messages: [{ role: "user", content: localPlan.prompt }],
    stream: false,
    format: localPlan.format,
    options: { temperature: 0.2, num_ctx: 4096, num_predict: 2048 },
  } : {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: sceneSchema(slots, score[0] + score[1]), maxOutputTokens: 8192 },
  };
  const disconnected = local
    ? "로컬 Ollama에 연결할 수 없거나 응답 시간이 초과됐어요. Ollama가 실행 중인지 확인해 주세요."
    : "AI 경기 장면을 받아오는 중 연결이 끊기거나 응답 시간이 초과됐어요.";
  const unreadable = local ? "로컬 AI가 읽을 수 있는 경기 장면 목록을 반환하지 않았어요."
    : "Gemini가 읽을 수 있는 경기 장면 목록을 반환하지 않았어요.";
  let body;
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(local ? 90000 : 15000),
      redirect: "error",
      body: JSON.stringify(payload),
    });
    if (response.status === 429) throw new MatchAiError(429, "AI 경기 생성 요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요.");
    if (local && response.status === 404) throw new MatchAiError(502, "Ollama에 설정한 모델이 없어요. 모델을 내려받은 뒤 다시 시도해 주세요.");
    if (!response.ok) throw new MatchAiError(502, local ? "로컬 Ollama에서 경기 장면을 받아오지 못했어요."
      : "Gemini에서 경기 장면을 받아오지 못했어요. 서버의 키와 모델을 확인해 주세요.");
    body = await response.json();
  } catch (error) {
    if (error instanceof MatchAiError) throw error;
    throw new MatchAiError(502, disconnected);
  }

  let events;
  try {
    const parts = body?.candidates?.[0]?.content?.parts;
    const content = local ? body?.message?.content : Array.isArray(parts)
      ? parts.filter((part) => !part?.thought && typeof part?.text === "string").map(({ text }) => text).join("")
      : "";
    const result = JSON.parse(content);
    events = local ? scenesFromLocalPlan(result, localPlan.moments) : result?.events;
  } catch {
    throw new MatchAiError(502, unreadable);
  }
  return validateScenes(events, slots, score, reservedMinutes);
}
