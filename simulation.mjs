import { getPlayerProfile, normalizePlayer } from "./player-profiles.mjs";
import { MAX_SUBSTITUTIONS } from "./team-workspace.mjs";

const TACTICS = {
  balanced: { name: '균형', attack: 0, defense: 1, passing: 0, fatigue: 0.9 },
  press: { name: '전방 압박', attack: 4, defense: 2, passing: 0, fatigue: 1.35 },
  possession: { name: '점유율', attack: 1, defense: 0, passing: 5, fatigue: 0.85 },
  counter: { name: '역습', attack: 3, defense: 3, passing: -2, fatigue: 0.9 },
};

const SKILLS = [
  { key: 'attack', label: '공격' },
  { key: 'defense', label: '수비' },
  { key: 'passing', label: '패스' },
  { key: 'stamina', label: '체력' },
];
const COMPARISON = [...SKILLS, { key: 'goalkeeping', label: '골키핑' }];

const POSITION_GROUPS = [
  ['GK'],
  ['CB', 'LB', 'RB', 'LWB', 'RWB', 'DF'],
  ['CM', 'CDM', 'CAM', 'DM', 'AM', 'LM', 'RM', 'MF'],
  ['ST', 'CF', 'LW', 'RW', 'FW'],
];

const ROLE_WEIGHTS = [
  null,
  { attack: 0.48, defense: 1.45, passing: 0.95, stamina: 1 },
  { attack: 1, defense: 0.85, passing: 1.5, stamina: 1.2 },
  { attack: 1.6, defense: 0.3, passing: 0.9, stamina: 1 },
];

const POSITION_WEIGHTS = {
  CB: { attack: 0.30, defense: 1.65, passing: 0.88, stamina: 0.9 },
  CDM: { attack: 0.68, defense: 1.33, passing: 1.48, stamina: 1.2 },
  CAM: { attack: 1.32, defense: 0.55, passing: 1.42, stamina: 1.15 },
  LM: { attack: 1.17, defense: 0.78, passing: 1.17, stamina: 1.30 },
  RM: { attack: 1.17, defense: 0.78, passing: 1.17, stamina: 1.30 },
  ST: { attack: 1.85, defense: 0.24, passing: 0.70, stamina: 0.94 },
};

const TRAIT_METRICS = {
  finishing: { attack: 2.5 },
  creation: { attack: 1.5, passing: 1.15 },
  defense: { defense: 2.2 },
  pressing: { attack: 0.78, defense: 1.4 },
  control: { passing: 2.2 },
  transition: { attack: 1.65, passing: 0.65 },
  goalkeeping: { goalkeeping: 1.35 },
  distribution: { distribution: 1.6, passing: 1.1 },
};

const ROLE_TRAITS = [
  { goalkeeping: 1, distribution: 1 },
  { finishing: 0.15, creation: 0.55, defense: 1, pressing: 0.60, control: 0.74, transition: 0.52, distribution: 0.70 },
  { finishing: 0.55, creation: 1, defense: 0.8, pressing: 1, control: 1, transition: 0.92, distribution: 0.80 },
  { finishing: 1, creation: 0.86, defense: 0.32, pressing: 0.85, control: 0.58, transition: 1 },
];

const TRAIT_TACTICS = {
  press: { pressing: 1.45, transition: 1.12 },
  possession: { creation: 1.30, control: 1.42, distribution: 1.30 },
  counter: { finishing: 1.12, defense: 1.08, transition: 1.52, distribution: 1.30 },
};
const TRAIT_OPPOSITION = {
  press: { transition: 1.24, control: 1.17, distribution: 1.17 },
  possession: { pressing: 1.18, defense: 1.08 },
  counter: { defense: 1.22, goalkeeping: 1.10 },
};
const TRAIT_IMPORTANCE = { attack: 1, defense: 1, passing: 0.45, goalkeeping: 5.5, distribution: 0.18 };

const fullbackRoles = new Set(['LB', 'RB', 'LWB', 'RWB']);
const pivotRoles = new Set(['CDM', 'DM', 'CM', 'MF']);
const TACTICAL_INSTRUCTIONS = {
  'inverted-fullback': { roles: fullbackRoles, count: 1, label: '인버티드 풀백' },
  lavolpiana: { roles: pivotRoles, count: 1, label: '라볼피아나' },
  'single-pivot': { roles: pivotRoles, count: 1, label: '원볼란치' },
  'double-pivot': { roles: pivotRoles, count: 2, label: '투볼란치' },
};

const MAX_GOALS = 22;
const MATCH_MINUTES = [0, 15, 30, 45, 60, 75, 90];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const decimal = (value, digits = 1) => Number(value.toFixed(digits));

function group(position) {
  const index = POSITION_GROUPS.findIndex((positions) => positions.includes(position));
  return index < 0 ? 2 : index;
}

function positionPenalty(slot, player) {
  if (slot === player) return 0;
  const slotGroup = group(slot);
  const playerGroup = group(player);
  if (slotGroup === playerGroup) return 2;
  if (slotGroup === 0 || playerGroup === 0) return 28;
  return Math.abs(slotGroup - playerGroup) * 8;
}

function skillValue(player, key) {
  const rating = clamp(Number(player.rating) || 62, 1, 99);
  const skill = clamp(Number(player[key]) || rating, 1, 99);
  return 0.85 * skill + 0.15 * rating;
}

function baseMetrics(player, role) {
  const keeper = group(player.position) === 0;
  if (role === 0) {
    return keeper
      ? {
        goalkeeping: skillValue(player, 'reflexes') * 0.49 + skillValue(player, 'handling') * 0.27
          + skillValue(player, 'positioning') * 0.24,
        distribution: skillValue(player, 'distribution'),
      }
      : {
        goalkeeping: skillValue(player, 'defense') * 0.52 + skillValue(player, 'rating') * 0.10,
        distribution: skillValue(player, 'passing') * 0.63,
      };
  }
  if (keeper) {
    // An emergency outfield keeper retains some distribution skill.
    return {
      attack: skillValue(player, 'positioning') * 0.50,
      defense: skillValue(player, 'positioning') * 0.77,
      passing: skillValue(player, 'distribution') * 0.87,
      stamina: 54,
    };
  }
  return Object.fromEntries(SKILLS.map(({ key }) => [key, skillValue(player, key)]));
}

export function positionFitRating(player, slotPosition = player.position) {
  const rating = clamp(Number(player.rating) || 62, 1, 99);
  const penalty = positionPenalty(slotPosition, player.position);
  const role = group(slotPosition);
  if ((role === 0) === (group(player.position) === 0)) return Math.max(1, Math.round(rating - penalty));
  const metrics = baseMetrics(normalizePlayer(player), role);
  const weights = POSITION_WEIGHTS[slotPosition] ?? ROLE_WEIGHTS[role];
  const converted = role === 0 ? metrics.goalkeeping
    : SKILLS.reduce((sum, { key }) => sum + metrics[key] * weights[key], 0) / Object.values(weights).reduce((sum, value) => sum + value, 0);
  return Math.max(1, Math.round(Math.min(rating, converted) - penalty));
}

function preparePlayer(player, position, team, oppositionTactic) {
  const role = group(position);
  const penalty = positionPenalty(position, player.position);
  const metrics = baseMetrics(player, role);
  const traits = getPlayerProfile(player);
  const weight = POSITION_WEIGHTS[position] ?? ROLE_WEIGHTS[role];
  const notes = [];

  for (const [impact, entries] of [['strength', traits.strengths], ['weakness', traits.weaknesses]]) {
    for (const { label, detail, effects } of entries) {
      let influence = 0;
      for (const [type, amount] of Object.entries(effects)) {
        const relevance = ROLE_TRAITS[role][type] ?? 0;
        const own = TRAIT_TACTICS[team.tactic]?.[type] ?? 1;
        const against = TRAIT_OPPOSITION[oppositionTactic]?.[type] ?? 1;
        const adjustment = amount * relevance * own * against * (1 - penalty / 32);

        for (const [skill, multiplier] of Object.entries(TRAIT_METRICS[type] ?? {})) {
          if (!(skill in metrics)) continue;
          const effect = adjustment * multiplier;
          metrics[skill] += effect;
          influence += Math.abs(effect) * (weight?.[skill] ?? 1) * TRAIT_IMPORTANCE[skill];
        }
      }
      if (influence > 0.5) notes.push({ label, detail, impact, influence });
    }
  }
  return { role, weight, metrics, notes, penalty };
}

function prepareInstructions(lineup, plan) {
  if (!Array.isArray(plan?.instructions)) return [];
  const slots = new Map(lineup.map((entry) => [entry.slotId, entry]));
  const usedFullbacks = new Set();
  const instructions = [];
  const hasBackPair = lineup.filter(({ position }) => position === 'CB').length === 2;
  let usesPivot = false;
  let usesDrop = false;
  for (const instruction of plan.instructions) {
    const type = instruction?.type;
    if (!Object.hasOwn(TACTICAL_INSTRUCTIONS, type) || !Array.isArray(instruction.slotIds)) continue;
    const config = TACTICAL_INSTRUCTIONS[type];
    const entries = [...new Set(instruction.slotIds)].map((slotId) => slots.get(slotId))
      .filter((entry) => entry && config.roles.has(entry.position));
    const label = typeof instruction.label === 'string' && instruction.label.trim() ? instruction.label : config.label;
    const detail = typeof instruction.detail === 'string' ? instruction.detail : '';
    if (type === 'inverted-fullback') {
      const unused = entries.filter(({ slotId }) => !usedFullbacks.has(slotId)).slice(0, 2 - usedFullbacks.size);
      if (unused.length) instructions.push({ type, label, detail, entries: unused });
      unused.forEach(({ slotId }) => usedFullbacks.add(slotId));
      continue;
    }
    if (entries.length < config.count || (type === 'lavolpiana' ? usesDrop || !hasBackPair : usesPivot)) continue;
    instructions.push({ type, label, detail, entries: entries.slice(0, config.count) });
    if (type === 'lavolpiana') usesDrop = true;
    else usesPivot = true;
  }
  return instructions;
}

function prepareTeam(team, oppositionTactic, tacticalPlan) {
  const lineup = team.lineup.map((entry) => {
    const player = normalizePlayer(entry.player);
    const position = entry.position || player.position;
    return { ...entry, position, player, model: preparePlayer(player, position, team, oppositionTactic) };
  });
  return { ...team, lineup, reserve: (team.reserve ?? []).map(normalizePlayer), oppositionTactic,
    tacticalInstructions: prepareInstructions(lineup, tacticalPlan) };
}

function prepareChange(team, entry, player, minute) {
  return {
    minute, slotId: entry.slotId, player,
    model: preparePlayer(player, entry.position, team, team.oppositionTactic),
  };
}

function changeAt(changes, slotId, minute) {
  return changes.find((change) => change.slotId === slotId && minute >= change.minute);
}

function roleQuality(entry, key, minute, changes, formByPlayer) {
  const change = changeAt(changes, entry.slotId, minute);
  const { metrics, penalty } = change?.model ?? entry.model;
  const form = formByPlayer?.get((change?.player ?? entry.player).id) ?? 0;
  const elapsed = minute - (change?.minute ?? 0);
  const fatigue = elapsed / 90 * (11 - metrics.stamina * 0.10);
  return clamp((metrics[key] + form - penalty - fatigue - 52) / 39, 0.15, 1.15);
}

function applyTacticalInstructions(team, ratings, minute, changes, formByPlayer) {
  const presses = team.oppositionTactic === 'press';
  const counters = team.oppositionTactic === 'counter';
  const keepsBall = team.tactic === 'possession';
  const adjustments = { attack: 0, defense: 0, passing: 0 };
  const dropped = team.tacticalInstructions.find(({ type }) => type === 'lavolpiana')?.entries[0];
  const inverted = team.tacticalInstructions.some(({ type }) => type === 'inverted-fullback');
  for (const { type, entries } of team.tacticalInstructions) {
    const average = (key) => entries.reduce((total, entry) => total + roleQuality(entry, key, minute, changes, formByPlayer), 0) / entries.length;
    const passing = average('passing');
    const defense = average('defense');
    switch (type) {
      case 'inverted-fullback':
        adjustments.attack += entries.length * (1.6 + Number(keepsBall) * 0.30) * passing;
        adjustments.passing += entries.length * (2.8 + Number(presses) * 0.85) * passing;
        adjustments.defense -= entries.length * (1.35 + Number(counters) * 1.4) * (1.2 - 0.45 * defense);
        break;
      case 'lavolpiana':
        adjustments.attack += (presses ? 1.15 : 0.25) * passing - 0.40;
        adjustments.passing += (presses ? 3.4 : 1.9) * passing;
        adjustments.defense += (counters ? 1.45 : 1.0) * defense - 0.55;
        break;
      case 'single-pivot': {
        const sharedRole = dropped?.slotId === entries[0].slotId && !inverted;
        adjustments.attack += (presses ? 0.75 : 1.65) * passing;
        adjustments.passing += (presses ? 1.4 : 2.15) * passing - Number(sharedRole) * 0.8;
        adjustments.defense -= (counters ? 2.25 : 1.35) * (1.2 - 0.45 * defense) + Number(sharedRole) * 0.7;
        break;
      }
      case 'double-pivot':
        adjustments.attack -= keepsBall ? 0.65 : 1.05;
        adjustments.passing += (presses ? 2.55 : 1.65) * passing;
        adjustments.defense += (counters ? 2.75 : 1.8) * defense;
        break;
    }
  }
  for (const [key, effect] of Object.entries(adjustments)) {
    ratings[key] = clamp(ratings[key] + clamp(effect, -6, 7), 0, 100);
  }
}

function describeTacticalInstructions(team) {
  const descriptions = {
    'inverted-fullback': '중앙 패스 연결이 늘어요. 공을 잃은 뒤에는 측면 복귀 부담이 커져요.',
    lavolpiana: '센터백 사이에 선 미드필더가 후방 패스 길을 열고, 전방 압박을 받는 경기에서 그 효과가 커져요.',
    'single-pivot': '다른 미드필더가 앞으로 나갈 여지가 생기고, 공을 잃으면 피벗 한 명이 중앙을 막는 부담이 커져요.',
    'double-pivot': '두 선수가 후방 연결과 중앙 수비를 나눠 맡아 안정성이 높아지고, 공격에 올라가는 인원은 줄어요.',
  };
  return team.tacticalInstructions.map(({ type, label, detail }) => ({
    label, detail: [detail, descriptions[type]].filter(Boolean).join(' '),
  }));
}

function profile(team, minute, changes = [], formByPlayer) {
  const sum = Object.fromEntries(SKILLS.map(({ key }) => [key, 0]));
  const weight = { ...sum };
  const tactic = TACTICS[team.tactic] || TACTICS.balanced;
  let goalkeeping = 45;
  let distribution = 65;

  for (const entry of team.lineup) {
    const change = changeAt(changes, entry.slotId, minute);
    const { metrics, role, weight: roleWeight, penalty } = change?.model ?? entry.model;
    const form = formByPlayer?.get((change?.player ?? entry.player).id) ?? 0;
    const elapsed = minute - (change?.minute ?? 0);
    if (role === 0) {
      goalkeeping = clamp(metrics.goalkeeping - penalty + form - elapsed / 90 * 1.5, 0, 100);
      distribution = clamp(metrics.distribution - penalty * 0.5 + form * 0.5, 0, 100);
      continue;
    }
    const stamina = metrics.stamina + form * 0.35;
    const fatigue = (elapsed / 90) * (17 - stamina * 0.13) * tactic.fatigue;

    for (const { key } of SKILLS) {
      const effective = key === 'stamina' ? stamina : metrics[key] + form - penalty - fatigue;
      sum[key] += effective * roleWeight[key];
      weight[key] += roleWeight[key];
    }
  }

  const result = { goalkeeping };
  for (const { key } of SKILLS) {
    result[key] = clamp(sum[key] / (weight[key] || 1) + (tactic[key] || 0), 0, 100);
  }
  const buildupWeight = team.tactic === 'possession' || team.tactic === 'counter' ? 0.22 : 0.12;
  result.passing = clamp(result.passing + (distribution - 75) * buildupWeight, 0, 100);
  if (team.tacticalInstructions.length) applyTacticalInstructions(team, result, minute, changes, formByPlayer);
  return result;
}

function matchupBonus(tactic, opposition) {
  if (tactic === 'press' && opposition === 'possession') return 0.1;
  if (tactic === 'counter' && opposition === 'press') return 0.12;
  if (tactic === 'possession' && opposition === 'counter') return 0.09;
  return 0;
}

function goalRate(attack, defense, tactic, opposition, home) {
  const attackEdge = (attack.attack - defense.defense) * 0.019;
  const midfieldEdge = (attack.passing - defense.passing) * 0.008;
  const keeperEdge = (79 - defense.goalkeeping) * 0.014;
  const tacticalEdge = matchupBonus(tactic, opposition);
  return clamp(1.37 * Math.exp(attackEdge + midfieldEdge + keeperEdge + tacticalEdge + (home ? 0.07 : 0)), 0.12, 4.8);
}

function matchRates(squad, opponent, changes, minute, conditions) {
  const home = profile(squad, minute, changes, conditions?.home);
  const away = profile(opponent, minute, [], conditions?.away);
  return [
    goalRate(home, away, squad.tactic, opponent.tactic, true),
    goalRate(away, home, opponent.tactic, squad.tactic, false),
  ];
}

function matchMinutes(changes) {
  return [...new Set([...MATCH_MINUTES, ...changes.map(({ minute }) => minute)])].sort((a, b) => a - b);
}

function expectedGoals(squad, opponent, changes, conditions) {
  const boundaries = matchMinutes(changes);
  const totals = [0, 0];
  for (let index = 1; index < boundaries.length; index += 1) {
    const start = boundaries[index - 1];
    const end = boundaries[index];
    const rates = matchRates(squad, opponent, changes, (start + end) / 2, conditions);
    totals[0] += rates[0] * (end - start) / 90;
    totals[1] += rates[1] * (end - start) / 90;
  }

  return totals;
}

function goalDistribution(rate) {
  const distribution = [Math.exp(-rate)];
  for (let count = 1; count < MAX_GOALS; count += 1) {
    distribution.push(distribution[count - 1] * rate / count);
  }
  const booked = distribution.reduce((total, value) => total + value, 0);
  distribution.push(Math.max(0, 1 - booked));
  return distribution;
}

function cumulative(distribution) {
  let total = 0;
  const thresholds = distribution.map((part) => {
    total += part;
    return total;
  });
  thresholds[thresholds.length - 1] = 1;
  return thresholds;
}

function drawGoals(thresholds, random) {
  const sample = random();
  return thresholds.findIndex((chance) => chance >= sample);
}

function winChance([home, away]) {
  const homeDistribution = goalDistribution(home);
  const awayThresholds = cumulative(goalDistribution(away));
  return homeDistribution.slice(1).reduce((total, chance, index) => (
    total + chance * awayThresholds[index]
  ), 0);
}

function randomSequence() {
  let seed = 0xa341316c;
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

function roundPercentages(counts, trials) {
  const precise = counts.map((count) => count / trials * 100);
  const rounded = precise.map(Math.floor);
  const remaining = 100 - rounded.reduce((total, value) => total + value, 0);
  const ranked = precise.map((percent, index) => ({ index, fraction: percent - rounded[index] }));
  ranked.sort((a, b) => b.fraction - a.fraction);
  for (const { index } of ranked.slice(0, remaining)) rounded[index] += 1;
  return rounded;
}

function trialProbabilities(xg, trials) {
  const [homeThresholds, awayThresholds] = xg.map((rate) => cumulative(goalDistribution(rate)));
  const random = randomSequence();
  const counts = [0, 0, 0];

  for (let index = 0; index < trials; index += 1) {
    const home = drawGoals(homeThresholds, random);
    const away = drawGoals(awayThresholds, random);
    if (home > away) counts[0] += 1;
    else if (home === away) counts[1] += 1;
    else counts[2] += 1;
  }

  const [win, draw, loss] = roundPercentages(counts, trials);
  return { win, draw, loss };
}

function selectedChanges(squad, substitutions) {
  if (!Array.isArray(substitutions) || substitutions.length > MAX_SUBSTITUTIONS) {
    throw new RangeError(`교체는 최대 ${MAX_SUBSTITUTIONS}명까지 계획할 수 있어요.`);
  }
  const starters = new Set(squad.lineup.map(({ player }) => player.id));
  const usedSlots = new Set();
  const usedPlayers = new Set();
  const changes = [];
  for (const substitution of substitutions) {
    const slot = squad.lineup.find(({ slotId }) => slotId === substitution?.slotId);
    const player = squad.reserve.find(({ id }) => id === substitution?.player?.id);
    const minute = Number(substitution?.minute);
    if (!slot || !player || !Number.isInteger(minute) || minute < 1 || minute > 89 || starters.has(player.id)) {
      throw new RangeError('교체 시간, 교체할 포지션, 대기 선수를 확인해 주세요.');
    }
    if (usedSlots.has(slot.slotId) || usedPlayers.has(player.id)) {
      throw new RangeError('나갈 선수와 들어갈 선수는 각각 한 번만 선택할 수 있어요.');
    }

    usedSlots.add(slot.slotId);
    usedPlayers.add(player.id);
    changes.push(prepareChange(squad, slot, player, minute));
  }
  return changes.sort((a, b) => a.minute - b.minute);
}

function featuredStrength(model) {
  return model.notes.filter(({ impact }) => impact === 'strength').sort((a, b) => b.influence - a.influence)[0];
}

function keyPlayer(team, side) {
  const ranked = team.lineup.map(({ position, player, model }) => {
    const skill = ['goalkeeping', 'defense', 'passing', 'attack'][model.role];
    const value = Math.round(clamp(model.metrics[skill] - model.penalty, 0, 100));
    const reasons = {
      attack: `공격 지표 ${value}점으로 득점 기회를 마무리합니다.`,
      defense: `수비 지표 ${value}점으로 상대의 득점 기회를 줄입니다.`,
      passing: `패스 지표 ${value}점으로 공격 전개를 돕습니다.`,
      goalkeeping: `골키핑 지표 ${value}점으로 상대 슈팅을 막습니다.`,
    };
    const note = featuredStrength(model);
    return {
      name: player.name, position, rating: player.rating,
      reason: note ? `${note.label} · ${note.detail}` : reasons[skill], side, team: team.name,
      contribution: value,
    };
  });
  const [{ contribution, ...best }] = ranked.sort((a, b) => b.contribution - a.contribution);
  return best;
}

function variation(random, range) {
  return (random() + random() - 1) * range;
}

function playConditions(team, side, changes, random) {
  const teamForm = variation(random, 5);
  const formByPlayer = new Map();
  const performances = [];
  for (const entry of team.lineup) {
    const change = changeAt(changes, entry.slotId, 90);
    const spells = [{ player: entry.player, model: entry.model, start: 0, end: change?.minute ?? 90 }];
    if (change) spells.push({ player: change.player, model: change.model, start: change.minute, end: 90 });
    for (const { player, model, start, end } of spells) {
      const form = Math.round(clamp(teamForm + variation(random, 11), -14, 14)) || 0;
      formByPlayer.set(player.id, form);
      const fit = positionFitRating(player, entry.position);
      const matchRating = decimal(clamp(6.15 + (fit - 75) * 0.022 + form * 0.12, 1, 10));
      const note = featuredStrength(model);
      performances.push({ side, id: player.id, name: player.name, position: entry.position,
        slotId: entry.slotId, start, end, form, matchRating,
        ...(note ? { trait: note.label, detail: note.detail } : {}),
      });
    }
  }
  return { formByPlayer, performances };
}

function sampleScore(rates, random) {
  // A more open game raises chances for both sides. Finishing can vary independently.
  const tempo = variation(random, 0.28);
  return rates.map((rate) => {
    const finishing = variation(random, 0.42);
    return drawGoals(cumulative(goalDistribution(rate * Math.exp(tempo + finishing))), random);
  });
}

function influentialTraits(team, side, featuredPlayer, changes = []) {
  const ranked = [];
  for (const entry of team.lineup) {
    const change = changeAt(changes, entry.slotId, 90);
    const contributions = [{ player: entry.player, model: entry.model, minutes: change?.minute ?? 90 }];
    if (change) contributions.push({ player: change.player, model: change.model, minutes: 90 - change.minute });

    for (const { player, model, minutes } of contributions) {
      for (const { label, detail, impact, influence } of model.notes) {
        ranked.push({ side, name: player.name, label, detail, impact, prominence: influence * minutes / 90 });
      }
    }
  }
  ranked.sort((a, b) => b.prominence - a.prominence);
  return ['strength', 'weakness'].flatMap((impact) => {
    const playerTrait = ranked.find((entry) => entry.impact === impact && entry.name === featuredPlayer);
    const ordered = playerTrait ? [playerTrait, ...ranked] : ranked;
    const names = new Set();
    const featured = [];
    for (const { prominence, ...entry } of ordered) {
      if (entry.impact !== impact || names.has(entry.name) || prominence < 1) continue;
      featured.push(entry);
      names.add(entry.name);
      if (featured.length === 3) break;
    }
    return featured;
  });
}

function analysis(squad, opponent, comparison, xg) {
  const ranked = [...comparison].sort((a, b) => (b.home - b.away) - (a.home - a.away));
  const strongest = ranked[0];
  const weakest = ranked.at(-1);
  const tactic = TACTICS[squad.tactic] || TACTICS.balanced;
  const positive = strongest.home - strongest.away;
  const negative = weakest.away - weakest.home;

  return {
    strengths: [
      positive > 0
        ? `${strongest.label}에서 ${positive}점 앞섭니다. 상대를 공략하는 데 쓰기 좋은 지표입니다.`
        : `${strongest.label}에서 상대와의 격차가 가장 작습니다. 이 지표를 중심으로 경기 균형을 잡을 수 있습니다.`,
      matchupBonus(squad.tactic, opponent.tactic) > 0
        ? `${tactic.name} 전술은 상대의 전술에 맞서는 데 유리합니다. 이 상성으로 득점 기대치가 높아집니다.`
        : `${tactic.name} 전술에서 90분 기대 득점은 ${xg[0].toFixed(2)}골입니다.`,
    ],
    weaknesses: [
      negative > 0
        ? `${weakest.label}에서 ${negative}점 뒤처집니다. 해당 지표를 보완할 포지션이나 교체 선수를 점검하세요.`
        : `${weakest.label}에서 우위가 가장 작습니다. 이 지표가 경기 중 유지되는지 살펴보세요.`,
      squad.tactic === 'press'
        ? '전방 압박은 활동량이 많아 후반에 체력 부담이 커집니다. 중원이나 측면의 교체를 준비하세요.'
        : `상대의 90분 기대 득점은 ${xg[1].toFixed(2)}골입니다. 수비 라인과 교체 타이밍을 점검하세요.`,
    ],
  };
}

function describeChanges(squad, changes) {
  return changes.map(({ minute, slotId, player }) => ({
    minute, slotId, incoming: player.name,
    outgoing: squad.lineup.find((entry) => entry.slotId === slotId).player.name,
  }));
}

function substitutionReport(squad, opponent, changes, descriptions, plannedWin) {
  const rows = descriptions.map(({ minute, outgoing, incoming }) => ({
    minute, title: `${outgoing} → ${incoming}`, planned: true,
    detail: `들어간 선수는 경기 종료까지 ${90 - minute}분간 출전합니다.`,
  }));
  if (rows.length >= 3) return rows;

  const occupied = new Set([...squad.lineup, ...changes].map(({ player }) => player.id));
  const usedSlots = new Set(changes.map(({ slotId }) => slotId));
  const candidates = [];
  for (const entry of squad.lineup) {
    if (usedSlots.has(entry.slotId)) continue;
    for (const replacement of squad.reserve) {
      if (occupied.has(replacement.id) || group(replacement.position) !== group(entry.position)) continue;
      const change = prepareChange(squad, entry, replacement, 55);
      const alternatives = [55, 65, 75].map((minute) => {
        const option = { ...change, minute };
        return { change: option, win: winChance(expectedGoals(squad, opponent, [...changes, option])) };
      });
      candidates.push(alternatives.sort((a, b) => b.win - a.win)[0]);
    }
  }

  candidates.sort((a, b) => b.win - a.win);
  for (const { change, win } of candidates) {
    if (usedSlots.has(change.slotId) || occupied.has(change.player.id) || win - plannedWin < 0.0005) continue;
    const outgoing = squad.lineup.find(({ slotId }) => slotId === change.slotId).player;
    const delta = ((win - plannedWin) * 100).toFixed(1);
    const condition = changes.length ? '등록한 계획에 이 교체를 더하면' : '이 교체를 하면';
    rows.push({
      minute: change.minute, title: `${outgoing.name} → ${change.player.name}`, planned: false,
      detail: `${condition} 모델 승률이 ${delta}%p 오릅니다.`,
    });
    usedSlots.add(change.slotId);
    occupied.add(change.player.id);
    if (rows.length === 3) break;
  }
  return rows.length ? rows : [
    { minute: null, title: '선발 유지', detail: '현재 대기 선수 구성에서 승률을 높이는 교체 조합이 없습니다.' },
  ];
}

export function simulateMatch({
  squad: sourceSquad, opponent: sourceOpponent, substitutions, substitution, tacticalPlan,
}, { trials = 10000, random = Math.random } = {}) {
  for (const team of [sourceSquad, sourceOpponent]) {
    if (team?.lineup?.length !== 11 || team.lineup.some(({ player }) => !player)) {
      throw new RangeError('양 팀의 선발 11명을 채워 주세요.');
    }
  }

  const squad = prepareTeam(sourceSquad, sourceOpponent.tactic, tacticalPlan);
  const opponent = prepareTeam(sourceOpponent, sourceSquad.tactic);
  const changes = selectedChanges(squad, substitutions ?? (substitution ? [substitution] : []));
  const xg = expectedGoals(squad, opponent, changes);
  const matchSeed = Math.floor(random() * 0x100000000);
  const homeDay = playConditions(squad, 'home', changes, random);
  const awayDay = playConditions(opponent, 'away', [], random);
  const conditions = { home: homeDay.formByPlayer, away: awayDay.formByPlayer };
  const score = sampleScore(expectedGoals(squad, opponent, changes, conditions), random);
  const plannedWin = winChance(xg);
  const descriptions = describeChanges(squad, changes);
  const scenario = changes.length ? {
    deltaWin: decimal((plannedWin - winChance(expectedGoals(squad, opponent, []))) * 100),
    minute: changes[0].minute,
    changes: descriptions,
  } : null;
  const home = profile(squad, 0);
  const away = profile(opponent, 0);
  const comparison = COMPARISON.map(({ key, label }) => ({
    label, home: Math.round(home[key]), away: Math.round(away[key]),
  }));
  const momentum = matchMinutes(changes).map((minute) => {
    const [homeRate, awayRate] = matchRates(squad, opponent, changes, minute, conditions);
    const homeShare = Math.round(homeRate / (homeRate + awayRate) * 100);
    return { minute, home: homeShare, away: 100 - homeShare };
  });
  const keyPlayers = [keyPlayer(squad, 'home'), keyPlayer(opponent, 'away')];
  const trialCount = clamp(Math.trunc(Number(trials) || 10000), 1, 200000);

  return {
    score,
    matchSeed,
    performances: [...homeDay.performances, ...awayDay.performances],
    probabilities: trialProbabilities(xg, trialCount),
    xg: xg.map((value) => decimal(value, 2)),
    comparison,
    keyPlayers,
    traits: [
      ...influentialTraits(squad, 'home', keyPlayers[0].name, changes),
      ...influentialTraits(opponent, 'away', keyPlayers[1].name),
    ],
    ...analysis(squad, opponent, comparison, xg),
    ...(squad.tacticalInstructions.length ? { tacticalNotes: describeTacticalInstructions(squad) } : {}),
    substitutions: substitutionReport(squad, opponent, changes, descriptions, plannedWin),
    momentum,
    scenario,
  };
}
