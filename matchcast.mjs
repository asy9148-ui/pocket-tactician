import { crest, escapeHtml as esc, pageHead } from "./ui.mjs";
import { renderMatchPitch } from "./match-pitch.mjs";
import { lineupShirtNumbers, playerShirtNumber } from "./squads.mjs";

const TYPES = {
  kickoff: "킥오프",
  attack: "공격",
  chance: "슈팅",
  save: "선방",
  goal: "골",
  half: "전반 종료",
  restart: "후반 시작",
  substitution: "교체",
  tactic: "전술 적용",
  summary: "기록 요약",
  full: "경기 종료",
};

const SHOT_WEIGHTS = { ST: 5, LW: 3, RW: 3, CAM: 3, LM: 2, RM: 2, CM: 2 };
const homeMarkerColor = "#ff625e";
const awayMarkerColor = "#62a4ff";
const playImpact = {
  attack: { actor: 0.09, passer: 0.14, defender: 0.26, pressure: 0.9 },
  chance: { actor: 0.16, passer: 0.18, defender: 0, pressure: 1.2 },
  save: { actor: 0.10, passer: 0.16, defender: 0.58, pressure: 1.25 },
  goal: { actor: 0.92, passer: 0.55, defender: -0.30, pressure: 1.65 },
};
const tacticalDescriptions = {
  "inverted-fullback": "측면에서 중원으로 합류해 패스 선택지를 늘립니다.",
  lavolpiana: "센터백 사이로 내려와 후방 빌드업을 시작합니다.",
  "single-pivot": "센터백 앞 중앙에서 수비와 공격을 잇습니다.",
  "double-pivot": "수비 라인 앞에서 간격을 나눠 패스 길을 두 개 만듭니다.",
};
const tacticalLabels = {
  "inverted-fullback": "인버티드 풀백", lavolpiana: "라볼피아나",
  "single-pivot": "원볼란치", "double-pivot": "투볼란치",
};

function seededRandom(value) {
  let seed = 2166136261;
  for (const char of value) seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function lineupAt(team, minute, substitutions = []) {
  return (team.lineup ?? []).map((entry) => {
    const change = substitutions.find(({ slotId, minute: at }) => slotId === entry.slotId && at <= minute);
    return change ? { ...entry, player: change.player, shirtNumber: change.shirtNumber } : entry;
  }).filter(({ player }) => Boolean(player));
}

function shooter(lineup, random, performances, side, minute) {
  const candidates = lineup.filter(({ position }) => position !== "GK");
  const weights = candidates.map(({ slotId, position, player }) => {
    const form = performances?.find((entry) => entry.side === side && entry.slotId === slotId
      && entry.start <= minute && minute < entry.end)?.form ?? 0;
    return (SHOT_WEIGHTS[position] ?? 1) * (Number(player.attack) || 48) * Math.max(0.55, 1 + form * 0.045);
  });
  let remaining = random() * weights.reduce((total, value) => total + value, 0);
  return candidates.find((_entry, index) => {
    remaining -= weights[index];
    return remaining < 0;
  }) ?? candidates.at(-1);
}

function pickMinute(used, from, to, random) {
  const minutes = Array.from({ length: to - from + 1 }, (_value, index) => from + index)
    .filter((minute) => !used.has(minute));
  if (minutes.length === 0) return null;
  const minute = minutes[Math.floor(random() * minutes.length)];
  used.add(minute);
  return minute;
}

function homeShare(momentum, minute) {
  if (!momentum?.length) return 50;
  const nextIndex = momentum.findIndex((point) => point.minute >= minute);
  if (nextIndex === 0) return momentum[0].home;
  if (nextIndex < 0) return momentum.at(-1).home;
  const before = momentum[nextIndex - 1];
  const after = momentum[nextIndex];
  const progress = (minute - before.minute) / (after.minute - before.minute);
  return before.home + (after.home - before.home) * progress;
}

function actionForPlay(type, team, defense, minute, substitutions, side, random, performances) {
  const attackingLine = lineupAt(team, minute, side === "home" ? substitutions : undefined);
  const defendingLine = lineupAt(defense, minute, side === "away" ? substitutions : undefined);
  const selected = shooter(attackingLine, random, performances, side, minute);
  const player = selected?.player.name ?? team.name;
  const save = defendingLine.find(({ position }) => position === "GK")?.player.name;
  const alternatives = {
    goal: [
      `${player}, 수비 사이로 들어가 낮게 때린 슛이 골문 안으로 들어갑니다!`,
      `${player}의 마무리! 박스 안에서 공을 잡자마자 때려 골망을 흔듭니다.`,
      `${player}의 슈팅이 골문 구석에 꽂힙니다. ${team.name}의 득점입니다!`,
    ],
    chance: [
      `${player}의 슈팅이 골대 옆으로 살짝 빗나갑니다.`,
      `${player}, 페널티 지역 바깥에서 슈팅! 공이 크로스바 위로 넘어갑니다.`,
      `${player}까지 공이 연결됐지만, 방향을 바꿔 찬 슛이 옆 그물에 걸립니다.`,
    ],
    save: [
      `${player}의 슈팅! ${save ? `${save} 골키퍼` : `${defense.name} 골키퍼`}의 선방으로 막힙니다.`,
      `${player}의 낮은 슛을 ${save ?? defense.name} 골키퍼가 몸을 날려 막아냅니다.`,
    ],
    attack: [
      `${team.name}, 중원에서 공을 되찾고 전진합니다. ${player}에게 향한 패스를 수비가 끊습니다.`,
      `${team.name}의 측면 전개. 문전으로 향한 크로스를 수비가 걷어냅니다.`,
      `${team.name}이 빠르게 역습에 나섭니다. 상대 수비가 먼저 자리 잡으며 공격이 끊깁니다.`,
    ],
  };
  const options = alternatives[type];
  return { text: options[Math.floor(random() * options.length)], actorSlot: selected?.slotId };
}

function aiPlay(event, teams, changes) {
  const home = event.side === "home";
  const attacking = lineupAt(teams[home ? 0 : 1], event.minute, home ? changes : []);
  const defending = lineupAt(teams[home ? 1 : 0], event.minute, home ? [] : changes);
  const actor = attacking.find(({ slotId }) => slotId === event.actorSlot).player.name;
  const passer = attacking.find(({ slotId }) => slotId === event.targetSlot)?.player.name;
  const defender = defending.find(({ slotId }) => slotId === event.defenderSlot)?.player.name;
  const opening = passer ? `${passer}의 패스를 받은 ${actor}` : actor;
  const text = {
    attack: `${opening}, 전진을 시도하지만 ${defender ?? "상대 수비"}가 공을 끊습니다.`,
    chance: `${opening}, 슛을 시도합니다. 공이 골문을 벗어납니다.`,
    save: `${opening}의 슈팅을 ${defender ?? "상대 골키퍼"}가 막아냅니다.`,
    goal: `${opening}, 골문을 향해 슛! 골망이 흔들립니다.`,
  };
  return { ...event, text: text[event.type] };
}

function tacticMove(instruction) {
  if (!instruction || !Object.hasOwn(tacticalDescriptions, instruction.type) || !Array.isArray(instruction.slotIds)) return null;
  const slotIds = [...new Set(instruction.slotIds.filter((id) => typeof id === "string" && /^[a-z0-9-]{1,24}$/.test(id)))].slice(0, 2);
  return slotIds.length ? { type: instruction.type, slotIds } : null;
}

function tacticalScenes(plan, squad, substitutions, shirtNumbers, used, random) {
  const moves = (Array.isArray(plan?.instructions) ? plan.instructions : []).map(tacticMove).filter(Boolean).slice(0, 4);
  const centres = [9, 24, 38, 63];
  return moves.flatMap((move, index) => {
    const center = centres[index];
    const minute = pickMinute(used, center - 4, center + 4, random) ?? pickMinute(used, 3, 89, random);
    if (minute === null) return [];
    const starters = lineupAt(squad, minute, substitutions);
    const names = move.slotIds.map((id) => {
      const slot = starters.find(({ slotId }) => id === slotId);
      if (!slot) return "";
      const number = slot.shirtNumber ?? shirtNumbers[id];
      return number ? `${number}번 ${slot.player.name}` : slot.player.name;
    }).filter(Boolean).join(" · ");
    if (!names) return [];
    return [{ minute, type: "tactic", side: "home", tacticMove: move,
      text: `${tacticalLabels[move.type]}. ${names} 선수가 ${tacticalDescriptions[move.type]}` }];
  });
}

function numberSubstitutions(plans, shirtNumbers) {
  const changes = plans.flatMap((plan) => {
    const minute = Number(plan?.minute);
    return plan?.player && Number.isInteger(minute) && minute > 0 && minute < 90
      ? [{ slotId: plan.slotId, minute, player: plan.player }] : [];
  }).sort((first, second) => first.minute - second.minute);
  const used = new Set(Object.values(shirtNumbers));
  // Keep preferred numbers available for later substitutions before allocating fallbacks.
  for (const change of changes) {
    const number = playerShirtNumber(change.player);
    if (number === undefined || used.has(number)) continue;
    change.shirtNumber = number;
    used.add(number);
  }
  let fallback = 12;
  for (const change of changes) {
    if (change.shirtNumber !== undefined) continue;
    while (used.has(fallback)) fallback += 1;
    change.shirtNumber = fallback;
    used.add(fallback);
  }
  return changes;
}

export function createMatchTimeline({ squad, opponent, outcome, substitution, substitutions, tacticalPlan, shirtNumbers, scenes }) {
  const goalCounts = outcome.score.map((value) => Math.max(0, Math.trunc(Number(value) || 0)));
  const signature = [squad, opponent].map((team) => (
    [team.id, team.name, team.formation, team.tactic, team.lineup?.map(({ player }) => player?.id)]
  ));
  const homeNumbers = shirtNumbers?.home ?? (squad.lineup ? lineupShirtNumbers(squad) : {});
  const changes = numberSubstitutions(substitutions ?? [substitution], homeNumbers);
  const random = seededRandom(JSON.stringify([signature, goalCounts, outcome.matchSeed,
    changes.map(({ slotId, minute, player }) => [slotId, minute, player.id])]));
  const used = new Set([0, 45, 46, 90, ...changes.map(({ minute }) => minute)]);

  const events = [
    { minute: 0, type: "kickoff", text: `${squad.name}와 ${opponent.name}의 경기가 시작됩니다.` },
    { minute: 45, type: "half", text: "전반전이 끝났습니다. 두 팀이 라커룸으로 향합니다." },
    { minute: 46, type: "restart", text: "양 팀이 진영을 바꿔 후반전을 시작합니다." },
    { minute: 90, type: "full", text: "주심의 휘슬과 함께 경기가 끝났습니다." },
  ];
  for (const { slotId, minute, player, shirtNumber } of changes) {
    const previous = squad.lineup?.find((entry) => entry.slotId === slotId)?.player?.name;
    const incoming = player.name;
    const outgoingNumber = homeNumbers[slotId];
    const outgoing = outgoingNumber ? `${outgoingNumber}번 ${previous}` : previous;
    const text = previous
      ? `${squad.name} 교체. ${outgoing} 대신 ${shirtNumber}번 ${incoming} 선수가 그라운드에 들어옵니다.`
      : `${squad.name} 교체. ${shirtNumber}번 ${incoming} 선수가 그라운드에 들어옵니다.`;
    events.push({ minute, side: "home", type: "substitution", text, actorSlot: slotId, shirtNumber });
  }

  const teams = [squad, opponent];
  if (scenes) {
    for (const event of scenes) {
      used.add(event.minute);
      events.push(aiPlay(event, teams, changes));
    }
  } else {
    events.push(...standardScenes(teams, goalCounts, changes, outcome, used, random));
  }
  events.push(...tacticalScenes(tacticalPlan, squad, changes, homeNumbers, used, random));

  const score = [0, 0];
  return events.sort((a, b) => a.minute - b.minute).map((event) => {
    if (event.type === "goal") score[event.side === "home" ? 0 : 1] += 1;
    return { side: "neutral", ...event, score: [...score] };
  });
}

function standardScenes(teams, goalCounts, changes, { momentum, performances }, used, random) {
  const events = [];
  for (const [index, goals] of goalCounts.entries()) {
    const side = index === 0 ? "home" : "away";
    for (let count = 0; count < goals; count += 1) {
      const minute = pickMinute(used, 3, 89, random);
      events.push({
        minute: minute ?? 89, side, type: "goal",
        ...actionForPlay("goal", teams[index], teams[1 - index], minute ?? 89, changes, side, random, performances),
      });
    }
  }

  const intervals = [[5, 12], [14, 22], [24, 32], [35, 43], [49, 56], [58, 66], [68, 75], [77, 88]];
  const sequence = ["attack", "chance", "save", "attack", "chance", "save", "attack", "chance"];
  for (const [index, [from, to]] of intervals.entries()) {
    const minute = pickMinute(used, from, to, random);
    if (minute === null) continue;
    const side = random() * 100 <= homeShare(momentum, minute) ? "home" : "away";
    const attacking = side === "home" ? 0 : 1;
    const type = sequence[index];
    events.push({
      minute, side, type,
      ...actionForPlay(type, teams[attacking], teams[1 - attacking], minute, changes, side, random, performances),
    });
  }
  return events;
}

function playedFlow(momentum, events) {
  return momentum.map(({ minute, home }) => {
    const samples = [home * 0.024, (100 - home) * 0.024];
    for (const event of events) {
      const impact = playImpact[event.type];
      const age = minute - event.minute;
      if (!impact || age < 0 || age >= 18) continue;
      samples[event.side === "home" ? 0 : 1] += impact.pressure * (1 - age / 18);
    }
    const share = Math.round(100 * samples[0] / (samples[0] + samples[1]));
    return { minute, home: share, away: 100 - share };
  });
}

function matchKeyPlayers(performances, events) {
  const players = performances.map((entry) => ({ ...entry, impact: 0, goals: 0, assists: 0, saves: 0 }));
  function playerAt(side, minute, slotId, keeper = false) {
    return players.find((entry) => entry.side === side && entry.start <= minute && minute < entry.end
      && (keeper ? entry.position === "GK" : entry.slotId === slotId));
  }
  for (const { type, side, minute, actorSlot, targetSlot, defenderSlot } of events) {
    const impact = playImpact[type];
    if (!impact) continue;
    const attack = playerAt(side, minute, actorSlot);
    const passer = playerAt(side, minute, targetSlot);
    const opposing = side === "home" ? "away" : "home";
    const defender = playerAt(opposing, minute, defenderSlot, type === "save" || (type === "goal" && !defenderSlot));
    if (attack) {
      attack.impact += impact.actor;
      if (type === "goal") attack.goals += 1;
    }
    if (passer) {
      passer.impact += impact.passer;
      if (type === "goal") passer.assists += 1;
    }
    if (defender) {
      defender.impact += impact.defender;
      if (type === "save") defender.saves += 1;
    }
  }
  const graded = players.map((entry) => {
    const minutes = entry.end - entry.start;
    const grade = 6 + (entry.matchRating - 6) * Math.min(1, minutes / 45) + entry.impact;
    return { ...entry, minutes, grade };
  });
  return ["home", "away"].flatMap((side) => {
    const best = graded.filter((entry) => entry.side === side).sort((a, b) => b.grade - a.grade || b.minutes - a.minutes)[0];
    if (!best) return [];
    const { name, position, form, trait, detail, minutes, grade, goals, assists, saves } = best;
    const matchRating = Number(Math.min(10, Math.max(1, grade)).toFixed(1));
    return [{ side, name, position, form, trait, detail, matchRating, minutes, goals, assists, saves }];
  });
}

export function finalizeMatchOutcome(outcome, events) {
  const { performances, matchSeed, ...report } = outcome;
  if (!Array.isArray(performances) || !performances.length) return report;
  return { ...report, flowSource: "played", momentum: playedFlow(report.momentum, events),
    keyPlayers: matchKeyPlayers(performances, events) };
}

function isShirtNumber(number) {
  return Number.isInteger(number) && number >= 1 && number <= 99;
}

function safeShirtNumbers(numbers) {
  return Object.fromEntries(Object.entries(numbers ?? {}).filter(([slot, number]) => /^[a-z0-9-]{1,24}$/.test(slot) && isShirtNumber(number)));
}

function copyEvent({ minute, type, side, text, score, actorSlot, targetSlot, defenderSlot, shirtNumber, tacticMove: moveInput }) {
  const move = tacticMove(moveInput);
  return { minute, type, side, text, score: [...score],
    ...(typeof actorSlot === "string" ? { actorSlot } : {}),
    ...(typeof targetSlot === "string" ? { targetSlot } : {}),
    ...(typeof defenderSlot === "string" ? { defenderSlot } : {}),
    ...(isShirtNumber(shirtNumber) ? { shirtNumber } : {}),
    ...(move ? { tacticMove: move } : {}) };
}

export function captureReplay(match) {
  return { version: 1, formations: { home: match.squad.formation, away: match.opponent.formation },
    shirtNumbers: { home: safeShirtNumbers(match.shirtNumbers?.home), away: safeShirtNumbers(match.shirtNumbers?.away) },
    events: match.events.map(copyEvent) };
}

function isScore(score) {
  return Array.isArray(score) && score.length === 2
    && score.every((goals) => Number.isSafeInteger(goals) && goals >= 0);
}

function savedReplayEvents(replay, finalScore) {
  const events = replay?.events;
  if (replay?.version !== 1 || !Array.isArray(events) || events.length < 2
      || events[0]?.type !== "kickoff" || events[0].minute !== 0
      || events.at(-1)?.type !== "full" || events.at(-1).minute !== 90) return null;

  const score = [0, 0];
  let previousMinute = 0;
  for (const event of events) {
    if (!event || !Object.hasOwn(TYPES, event.type) || event.type === "summary"
        || !["home", "away", "neutral"].includes(event.side)
        || typeof event.text !== "string" || !isScore(event.score)
        || !Number.isInteger(event.minute) || event.minute < previousMinute || event.minute > 90) return null;
    if (event.type === "tactic" && (event.side !== "home" || !tacticMove(event.tacticMove))) return null;

    if (event.type === "goal") {
      if (event.side === "neutral") return null;
      score[event.side === "home" ? 0 : 1] += 1;
    }
    if (event.score.some((goals, index) => goals !== score[index])) return null;
    previousMinute = event.minute;
  }
  return score.every((goals, index) => goals === finalScore[index]) ? events.map(copyEvent) : null;
}

function summaryEvents(report, squad, opponent) {
  const events = [{
    minute: 0, type: "kickoff", side: "neutral", score: [0, 0],
    text: `${squad.name}와 ${opponent.name}의 경기 요약을 시작합니다.`,
  }];
  if (Array.isArray(report.xg) && report.xg.length === 2 && report.xg.every(Number.isFinite)) {
    const [home, away] = report.xg.map((value) => value.toFixed(2));
    events.push({
      minute: null, type: "summary", side: "neutral", score: [0, 0],
      text: `리포트의 기대 득점은 ${squad.name} ${home}, ${opponent.name} ${away}입니다.`,
    });
  }
  events.push({
    minute: 90, type: "full", side: "neutral", score: [...report.score],
    text: `저장된 최종 스코어는 ${squad.name} ${report.score[0]} 대 ${report.score[1]} ${opponent.name}입니다.`,
  });
  return events;
}

export function restoreReplay(report) {
  if (!isScore(report?.score)) return null;
  const squad = { name: typeof report.squadName === "string" ? report.squadName : "내 팀", formation: report.replay?.formations?.home };
  const opponent = { name: typeof report.opponentName === "string" ? report.opponentName : "상대 팀", formation: report.replay?.formations?.away };
  const events = savedReplayEvents(report.replay, report.score);
  return {
    squad, opponent, outcome: report, homeColor: report.homeColor, awayColor: report.awayColor,
    shirtNumbers: { home: safeShirtNumbers(report.replay?.shirtNumbers?.home), away: safeShirtNumbers(report.replay?.shirtNumbers?.away) },
    events: events ?? summaryEvents(report, squad, opponent), reconstructed: !events, source: report.source,
  };
}

function teamCard(team, color, label) {
  const short = team.name.replace(/\s+/g, "").slice(0, 3);
  return `<div class="match-team">${crest({ short, color })}
    <div><p>${label}</p><strong>${esc(team.name)}</strong></div>
  </div>`;
}

function matchEnds(match, secondHalf) {
  const home = { name: match.squad.name, side: "home" };
  const away = { name: match.opponent.name, side: "away" };
  const ends = secondHalf ? [away, home] : [home, away];
  return `<dl class="match-ends" aria-label="경기장 진영">${ends.map(({ name, side }, index) => `
    <div data-side="${side}"><dt>${index === 0 ? "왼쪽 진영" : "오른쪽 진영"}</dt><dd>${esc(name)}</dd></div>`).join("")}</dl>`;
}

function currentScene(event) {
  const minute = event.minute === null ? "요약" : `${esc(event.minute)}분`;
  return `<div class="match-current-scene" data-scene="${esc(event.type)}">
    <span class="match-current-minute">${minute}</span>
    <div><strong>${esc(TYPES[event.type])}</strong><p>${esc(event.text)}</p></div>
  </div>`;
}

function commentaryItem(event, newest) {
  const scoreText = event.type === "goal" ? `<strong class="match-entry-score">${event.score.map(esc).join(" : ")}</strong>` : "";
  return `<li class="match-entry match-event-${event.type} match-event-${event.side}${newest ? " match-entry-latest" : ""}"${newest ? ' aria-current="step"' : ""}>
    <span class="match-entry-minute">${event.minute === null ? "요약" : `${esc(event.minute)}′`}</span>
    <div><div class="match-entry-caption"><strong>${esc(TYPES[event.type])}</strong>${scoreText}</div><p>${esc(event.text)}</p></div>
  </li>`;
}

function matchCommentary(events, finished) {
  const entries = finished ? events : [...events].reverse();
  const newest = finished ? entries.length - 1 : 0;
  return `<ol class="match-entries${finished ? " is-complete" : ""}" aria-label="${finished ? "경기 시간순" : "최근 장면부터"}">
    ${entries.map((entry, index) => commentaryItem(entry, index === newest)).join("")}</ol>`;
}

export function renderMatchcast(match, { cursor = 0, playing = true, fast = false, replaying = false, view = "animation" } = {}) {
  if (!match?.events?.length) {
    return pageHead("경기 진행", "매치업을 설정하고 경기를 시작하세요.",
      '<a class="btn primary" href="#simulation">시뮬레이션 설정</a>');
  }
  const index = Math.max(0, Math.min(match.events.length - 1, cursor));
  const event = match.events[index];
  const finished = index === match.events.length - 1;
  const status = finished ? "경기 종료" : playing ? "중계 진행 중" : "중계 일시정지";
  const played = match.events.slice(0, index + 1);
  const showText = view === "commentary";
  const secondHalf = !match.reconstructed && event.minute > 45;
  const title = replaying ? "경기 다시 보기" : "경기 진행";
  const description = match.reconstructed ? "저장된 결과로 재구성한 중계예요."
    : match.source === "ai" ? "AI가 만든 경기 장면을 경기장과 문자 중계에서 볼 수 있어요."
    : replaying ? "킥오프부터 경기 종료까지 다시 보세요." : "경기장과 문자 중계에서 같은 장면을 볼 수 있어요.";
  const reportLabel = replaying ? "전술 리포트로 돌아가기" : "전술 리포트 보기";
  const content = showText ? matchCommentary(played, finished) : `${matchEnds(match, secondHalf)}${renderMatchPitch({
    event, previousEvent: match.events[index - 1], homeFormation: match.squad.formation,
    awayFormation: match.opponent.formation, shirtNumbers: match.shirtNumbers,
    tacticalMoves: match.events.filter(({ type }) => type === "tactic").map(({ tacticMove }) => tacticMove),
    substitutions: played.filter(({ type }) => type === "substitution"),
    secondHalf, playing, fast,
  })}${finished ? "" : currentScene(event)}`;
  return `${pageHead(title, description)}
    <div class="matchcast" data-matchcast-index="${index}" style="--match-home:${homeMarkerColor};--match-away:${awayMarkerColor}">
      <section class="panel match-board" aria-label="경기 스코어">
        <p class="match-status"><span aria-hidden="true"></span>${status}</p>
        <div class="match-board-row">
          ${teamCard(match.squad, homeMarkerColor, "내 팀")}
          <div class="match-score"><strong aria-label="${esc(event.score[0])} 대 ${esc(event.score[1])}">${event.score.map(esc).join(" : ")}</strong>
            <span>${event.minute === null ? "경기 요약" : `${esc(event.minute)}분`}</span></div>
          ${teamCard(match.opponent, awayMarkerColor, "상대 팀")}
        </div>
        <progress class="match-progress" aria-label="경기 진행 시간" max="90" value="${esc(event.minute ?? 0)}"></progress>
      </section>
      <div class="matchcast-body">
        <section class="panel match-scene" aria-labelledby="match-view-title">
          <div class="match-view-bar"><h2 id="match-view-title">${showText ? "문자 중계" : "경기장"}</h2>
            <button class="btn secondary" type="button" data-action="toggle-match-view" aria-controls="match-live-view">${showText ? "애니메이션" : "문자 중계"}</button>
          </div>
          <div id="match-live-view" data-match-view="${showText ? "commentary" : "animation"}">
            ${content}
          </div>
          <div class="match-actions">
            ${finished
              ? `<button class="btn primary" type="button" data-action="show-match-report">${reportLabel} <span aria-hidden="true">→</span></button>
                 <button class="btn secondary" type="button" data-action="restart-match">경기 다시 보기</button>`
              : `<button class="btn secondary" type="button" data-action="toggle-match-play">${playing ? "일시정지" : "다시 재생"}</button>
                 <button class="btn secondary" type="button" data-action="toggle-match-speed" aria-pressed="${fast}">빠르게 보기</button>
                 <button class="btn primary" type="button" data-action="finish-match">경기 끝까지</button>`}
          </div>
        </section>
        ${finished && !showText ? `<section class="panel match-feed" aria-labelledby="match-feed-title">
          <div class="panel-title"><h2 id="match-feed-title">전체 문자 중계</h2></div>
          ${matchCommentary(played, true)}
        </section>` : ""}
      </div>
    </div>`;
}
