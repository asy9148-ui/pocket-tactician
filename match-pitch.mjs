import { FORMATIONS, lineupShirtNumbers, substituteShirtNumber } from "./squads.mjs";

const attackDepth = { attack: 58, chance: 72, save: 75, goal: 79 };
const scoringRoles = ["ST", "LW", "RW", "CAM"];
const markingRoles = ["CB", "LB", "RB", "CDM"];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function isShirtNumber(number) {
  return Number.isInteger(number) && number >= 1 && number <= 99;
}

function teamShape(side, formation, shirtNumbers) {
  const slots = Object.hasOwn(FORMATIONS, formation) ? FORMATIONS[formation] : FORMATIONS["4-3-3"];
  const supplied = slots.map(({ slotId }) => shirtNumbers?.[slotId]);
  const numbers = supplied.every(isShirtNumber) && new Set(supplied).size === slots.length
    ? shirtNumbers : lineupShirtNumbers({ lineup: slots });
  const direction = side === "home" ? 1 : -1;
  return slots.map(({ slotId, position, x, y }) => {
    const depth = clamp((87 - y) / 74, 0, 1);
    return { slotId, position, depth, side, number: numbers[slotId],
      x: 50 + direction * (-41 + depth * 36), y: 50 + direction * (x - 50) * 0.94, action: "" };
  });
}

function attackingPlayer(attackers, event) {
  const named = attackers.find(({ slotId, position }) => slotId === event.actorSlot && position !== "GK");
  const forwards = attackers.filter(({ position }) => scoringRoles.includes(position));
  return named ?? forwards[event.minute % forwards.length] ?? attackers.find(({ position }) => position !== "GK");
}

function spacePlayers(players) {
  const priority = (player) => player.action ? 2 : player.position === "GK" ? 1 : 0;
  const placed = [];
  for (const player of [...players].sort((a, b) => priority(b) - priority(a))) {
    let candidate;
    for (const dx of [0, 4, -4]) {
      candidate = [0, 7, -7, 14, -14, 21, -21].map((dy) => ({
        x: clamp(player.x + dx, 7, 93), y: clamp(player.y + dy, 10, 90),
      })).find(({ x, y }) => placed.every((other) => Math.abs(other.x - x) >= 3.1 || Math.abs(other.y - y) >= 6.2));
      if (candidate) break;
    }
    if (candidate) Object.assign(player, candidate);
    placed.push(player);
  }
}

function applyTacticalMovement(home, move, support = false) {
  const movers = home.filter(({ slotId, action }) => !action && move?.slotIds?.includes(slotId));
  if (!movers.length) return null;
  switch (move.type) {
    case "inverted-fullback":
      for (const player of movers) {
        Object.assign(player, { x: support ? 47 : 36, y: player.position.startsWith("L") ? 39 : 61, action: "tactic" });
      }
      break;
    case "lavolpiana": {
      if (support) return null;
      const backs = home.filter(({ position }) => position === "CB").sort((a, b) => a.y - b.y);
      if (backs.length !== 2) return null;
      const depth = (backs[0].x + backs[1].x) / 2;
      Object.assign(backs[0], { y: 25, action: "tactic" });
      Object.assign(backs[1], { y: 75, action: "tactic" });
      Object.assign(movers[0], { x: depth, y: 50, action: "tactic" });
      break;
    }
    case "single-pivot":
    case "double-pivot": {
      const paired = move.type === "double-pivot" && movers.length === 2;
      movers.sort((a, b) => a.y - b.y).forEach((player, index) => {
        Object.assign(player, { x: support ? 42 : 31, y: paired ? (index === 0 ? 35 : 65) : 50, action: "tactic" });
      });
      break;
    }
    default:
      return null;
  }
  return movers[0];
}

function scene(event, homeFormation, awayFormation, shirtNumbers, tacticalMoves) {
  const home = teamShape("home", homeFormation, shirtNumbers?.home);
  const away = teamShape("away", awayFormation, shirtNumbers?.away);
  const players = [...home, ...away];
  const ball = { x: 50, y: 50 };
  let touch = ball;
  let passFrom;
  if (Object.hasOwn(attackDepth, event.type) && (event.side === "home" || event.side === "away")) {
    const attackers = event.side === "home" ? home : away;
    const defenders = event.side === "home" ? away : home;
    const direction = event.side === "home" ? 1 : -1;
    const face = (depth) => direction === 1 ? depth : 100 - depth;
    const leader = attackingPlayer(attackers, event);
    const passer = attackers.find(({ slotId }) => slotId === event.targetSlot && slotId !== leader.slotId);
    const lane = clamp(leader.y + (event.minute % 5 - 2) * 3, 15, 85);
    const shotY = clamp(50 + (lane - 50) * 0.22, 43, 57);

    for (const player of attackers) {
      if (player.position === "GK") continue;
      player.x += direction * (9 + 17 * player.depth);
      player.y += (lane - player.y) * (0.13 + player.depth * 0.11);
    }
    for (const player of defenders) {
      if (player.position === "GK") continue;
      player.x += direction * (5 + 9 * player.depth);
      player.y += (lane - player.y) * (0.18 + (1 - player.depth) * 0.13);
    }

    Object.assign(leader, { x: face(attackDepth[event.type]), y: lane, action: "shooter" });
    if (passer) {
      passer.action = "passer";
      if (passer.position !== "GK") {
        passer.x = face(attackDepth[event.type] - 15);
        passer.y = clamp(passer.y + (lane - passer.y) * 0.28, 16, 84);
      }
    }
    const covering = defenders.filter(({ position }) => markingRoles.includes(position));
    const distance = (player) => Math.hypot((player.x - leader.x) * 1.3, player.y - lane);
    const marker = defenders.find(({ slotId, position }) => slotId === event.defenderSlot && position !== "GK")
      ?? covering.sort((a, b) => distance(a) - distance(b))[0];
    if (marker) {
      const depth = attackDepth[event.type] + (event.type === "goal" ? -3 : 4);
      Object.assign(marker, { x: face(depth), y: lane + (lane < 50 ? 8 : -8), action: "defender" });
    }

    const keeper = defenders.find(({ position }) => position === "GK");
    if (event.type === "save" || event.type === "goal") {
      Object.assign(keeper, {
        x: face(event.type === "save" ? 86 : 89), y: event.type === "save" ? shotY : 50 - (shotY - 50),
        action: "keeper",
      });
    }

    if (event.type === "attack" && event.side === "home") {
      for (const move of tacticalMoves) applyTacticalMovement(home, move, true);
    }
    spacePlayers(players);
    if (passer) passFrom = { x: passer.x + direction * 1.4, y: passer.y + 2.8 };
    touch = { x: leader.x + direction * 1.4, y: leader.y + 2.8 };
    if (event.type === "attack") Object.assign(ball, marker ? { x: marker.x, y: marker.y + 3 } : touch);
    if (event.type === "chance") Object.assign(ball, { x: face(93), y: lane < 50 ? 20 : 80 });
    if (event.type === "save") Object.assign(ball, { x: keeper.x - direction * 1.6, y: keeper.y + 1.8 });
    if (event.type === "goal") Object.assign(ball, { x: face(95), y: shotY });
  } else if (event.type === "tactic") {
    const receiver = applyTacticalMovement(home, event.tacticMove);
    if (receiver) {
      spacePlayers(players);
      Object.assign(ball, { x: receiver.x + 1.4, y: receiver.y + 2.8 });
      touch = { x: Math.max(14, receiver.x - 9), y: 50 };
    }
  } else if (event.type === "substitution") {
    const squad = event.side === "away" ? away : home;
    const entering = squad.find(({ slotId }) => slotId === event.actorSlot);
    if (entering) entering.action = "substitute";
  }
  return { players, ball, touch, passFrom };
}

function coordinates(from, to) {
  return `--from-x:${from.x.toFixed(1)}%;--from-y:${from.y.toFixed(1)}%;--to-x:${to.x.toFixed(1)}%;--to-y:${to.y.toFixed(1)}%`;
}

export function renderMatchPitch({ event, previousEvent, homeFormation, awayFormation, shirtNumbers, tacticalMoves = [],
  substitutions = event.type === "substitution" ? [event] : [], secondHalf = false, playing = true, fast = false }) {
  const current = scene(event, homeFormation, awayFormation, shirtNumbers, tacticalMoves);
  const previous = previousEvent ? scene(previousEvent, homeFormation, awayFormation, shirtNumbers, tacticalMoves) : current;
  // Rotate the entire scene so the attacking direction and each player's flank change together.
  const orient = (point) => secondHalf ? { x: 100 - point.x, y: 100 - point.y } : point;
  const moving = Boolean(previousEvent && playing && event.type !== "summary" && event.type !== "restart");
  const people = ["home", "away"].map((side) => {
    const team = current.players.filter((player) => player.side === side);
    const assigned = Object.fromEntries(team.map(({ slotId, number }) => [slotId, number]));
    for (const { side: changeSide, actorSlot, shirtNumber } of substitutions) {
      if (changeSide !== side || !Object.hasOwn(assigned, actorSlot)) continue;
      assigned[actorSlot] = substituteShirtNumber(assigned, { shirtNumber }, actorSlot);
    }
    const figures = current.players.map((player, index) => {
      if (player.side !== side) return "";
      const from = player.action === "substitute" ? { x: player.x, y: player.y <= 50 ? 5 : 95 } : previous.players[index];
      const number = assigned[player.slotId];
      return `<span class="match-player" data-position="${player.position}" data-number="${number}"${player.position === "GK" ? ' data-role="keeper"' : ""}
        ${player.action ? ` data-action-role="${player.action}"` : ""} style="${coordinates(orient(from), orient(player))}">${number}</span>`;
    }).join("");
    return `<div class="match-pitch-players match-pitch-players-${side}">${figures}</div>`;
  }).join("");
  const ball = coordinates(orient(current.passFrom ?? previous.ball), orient(current.ball));
  const touch = orient(current.touch);
  const via = `--via-x:${touch.x.toFixed(1)}%;--via-y:${touch.y.toFixed(1)}%`;
  const type = event.type === "tactic" || Object.hasOwn(attackDepth, event.type) ? event.type : "set";
  return `<div class="match-pitch" aria-hidden="true" data-motion="${moving ? "play" : "still"}" data-speed="${fast ? "fast" : "normal"}" data-scene="${type}">
    <div class="match-field-lines"><i class="match-circle"></i><i class="match-box match-box-left"></i><i class="match-box match-box-right"></i>
      <i class="match-goal match-goal-left"></i><i class="match-goal match-goal-right"></i></div>
    ${people}<div class="match-ball" style="${ball};${via}"></div>
  </div>`;
}
