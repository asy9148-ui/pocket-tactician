const fullbackPositions = new Set(["LB", "RB", "LWB", "RWB"]);
const centralRanks = { CDM: 0, DM: 0, CM: 1, MF: 1 };
const positionNames = {
  LB: "왼쪽 풀백", LWB: "왼쪽 윙백", RB: "오른쪽 풀백", RWB: "오른쪽 윙백",
  CDM: "수비형 미드필더", DM: "수비형 미드필더", CM: "중앙 미드필더", MF: "중앙 미드필더",
};
const terms = [
  ["inverted-fullback", /인버티드(?:풀백|윙백)|inverted(?:fullbacks?|wingbacks?|fbs?)/],
  ["lavolpiana", /라볼피아나|라볼피안[나아]|salida(?:la)?volpiana|lavolpiana/],
  ["single-pivot", /(?:원|1|한명)볼란[치테]|(?:싱글|single|one|1)(?:피[벗봇]|pivot)|(?:수비형미드필더|수미)(?:를|는|가)?(?:한|1)명/],
  ["double-pivot", /(?:투|두|2|두명)볼란[치테]|(?:더블|double|two|2)(?:피[벗봇]|pivot)|(?:수비형미드필더|수미)(?:를|는|가)?(?:두|2)명/],
];
const tacticNames = {
  "inverted-fullback": "인버티드 풀백",
  lavolpiana: "라볼피아나",
  "single-pivot": "원볼란치",
  "double-pivot": "투볼란치",
};

function splitNotes(note) {
  const clauses = [];
  let clause = "";
  let depth = 0;
  for (const letter of note.replace(/\s+(?:그리고|또한)\s+/g, ", ")) {
    if (letter === "(") depth += 1;
    if (letter === ")") depth = Math.max(0, depth - 1);
    if (!depth && /[\n.!?;,。！？]/.test(letter)) {
      if (clause.trim()) clauses.push(clause.trim());
      clause = "";
    } else clause += letter;
  }
  if (clause.trim()) clauses.push(clause.trim());
  return clauses;
}

function compact(clause) {
  return clause.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC").replace(/[\s_\-‐–]+/g, "");
}

function shirtReferences(key) {
  const combined = /(?:#|등번호)\s*([1-9]\d?)(?!\d)|(?<!\d)([1-9]\d?)(?=\s*번)/g;
  return [...key.matchAll(combined)].map((match) => ({
    number: Number(match[1] ?? match[2]), index: match.index,
  }));
}

function slotNumber(slot, numbers) {
  return Number(numbers[slot.slotId] ?? slot.player?.shirtNumber) || null;
}

function fullbackSides(clause, key) {
  const all = /(?:양쪽|양측|양|두)(?:측면)?(?:풀백|윙백)|both(?:fullbacks?|wingbacks?)/.test(key);
  const left = /(?:왼쪽|왼|좌측|좌)(?:측면)?(?:풀백|윙백)|left(?:fullback|wingback|back)/.test(key)
    || /\b(?:lb|lwb)\b/i.test(clause);
  const right = /(?:오른쪽|오른|우측|우)(?:측면)?(?:풀백|윙백)|right(?:fullback|wingback|back)/.test(key)
    || /\b(?:rb|rwb)\b/i.test(clause);
  return { left: all || left, right: all || right };
}

function isInversionDescription(clause, key, numberedFullback) {
  const fullback = numberedFullback || /풀백|윙백|fullback|wingback/.test(key) || /\b[lr](?:b|wb)\b/i.test(clause);
  return fullback && /가운데|중앙|안쪽|중원|midfield|inside/.test(key)
    && /들어|이동|합류|좁혀|가담|수적|숫자|tuck|move/.test(key)
    && !/(?:들어오|들어가|이동하|합류하|가담하)지(?:않|말)/.test(key);
}

function isExcluded(key, match) {
  return /^(?:으로|로|[은는을를이])?(?:대신|말고|없이|제외|금지|쓰지말|쓰지않|하지말|하지않|안쓰|안쓴|안쓸|안써|사용하지않|사용하지말)/
    .test(key.slice(match.index + match[0].length));
}

function numbersForTactics(references, matches, lineup, numbers) {
  const targets = new Map(matches.map((match) => [match, new Set()]));
  for (const { number, index } of references) {
    if (!matches.length) break;
    const slot = lineup.find((entry) => slotNumber(entry, numbers) === number);
    const compatible = matches.filter(({ type }) => type === "inverted-fullback"
      ? fullbackPositions.has(slot?.position) : Object.hasOwn(centralRanks, slot?.position));
    const candidates = compatible.length ? compatible : matches;
    const distance = ({ match }) => Math.abs(index - (match?.index ?? 0));
    const closest = candidates.reduce((current, candidate) => distance(candidate) < distance(current) ? candidate : current);
    targets.get(closest).add(number);
  }
  return targets;
}

function namesFor(slots, numbers) {
  return slots.map((slot) => {
    const number = slotNumber(slot, numbers);
    const name = slot.player.name || positionNames[slot.position] || slot.position;
    return number ? `${number}번 ${name}` : name;
  }).join(" · ");
}

function describe(type, slots, numbers) {
  const players = namesFor(slots, numbers);
  const details = {
    "inverted-fullback": `${players} 선수가 볼을 소유할 때 측면에서 중원으로 합류해요.`,
    lavolpiana: `${players} 선수가 빌드업할 때 센터백 사이로 내려와 패스 길을 만들어요.`,
    "single-pivot": `${players} 선수가 중앙에 홀로 자리 잡아 수비와 공격을 연결해요.`,
    "double-pivot": `${players} 선수가 수비 라인 앞에서 나란히 패스 길을 만들어요.`,
  };
  return { type, label: tacticNames[type], detail: details[type], slotIds: slots.map(({ slotId }) => slotId) };
}

function chooseFullbacks(clause, key, requested, lineup, numbers, warnings) {
  const sides = fullbackSides(clause, key);
  const backs = lineup.filter(({ position }) => fullbackPositions.has(position));
  const bySide = (side) => backs.find(({ position }) => position.startsWith(side));
  if (!backs.length) {
    warnings.add("인버티드 풀백을 쓸 선발 풀백이나 윙백이 없어요.");
    return [];
  }

  const numbered = backs.filter((slot) => requested.includes(slotNumber(slot, numbers)));
  if (numbered.length) return numbered.slice(0, 2);
  if (sides.left || sides.right) {
    const selected = [sides.left && bySide("L"), sides.right && bySide("R")].filter(Boolean);
    if (selected.length < Number(sides.left) + Number(sides.right)) {
      warnings.add("인버티드 풀백으로 지정한 쪽에 선발 풀백이나 윙백이 없어요.");
    }
    if (selected.length && requested.length) {
      warnings.add("지정한 등번호의 풀백을 찾지 못해 문장에 적은 포지션으로 적용했어요.");
    }
    return selected;
  }
  if (requested.length) {
    warnings.add(`인버티드 풀백으로 지정한 ${requested.map((number) => `${number}번`).join("·")} 선수가 풀백이나 윙백으로 선발되어 있는지 확인해 주세요.`);
    return [];
  }
  const fallback = bySide("R") ?? backs[0];
  if (backs.length > 1) warnings.add(`인버티드 풀백의 대상을 지정하지 않아 ${positionNames[fallback.position]}에 적용했어요.`);
  return [fallback];
}

function chooseCentral(type, requested, lineup, numbers, warnings) {
  const label = tacticNames[type];
  if (type === "lavolpiana" && lineup.filter(({ position }) => position === "CB").length !== 2) {
    warnings.add("라볼피아나는 선발 센터백 2명 사이에 미드필더가 들어오는 장면이라 센터백 2명이 필요해요.");
    return [];
  }
  const count = type === "double-pivot" ? 2 : 1;
  const central = lineup.filter(({ position }) => Object.hasOwn(centralRanks, position))
    .sort((first, second) => centralRanks[first.position] - centralRanks[second.position]);
  if (central.length < count) {
    warnings.add(`${label}에 필요한 선발 중앙 미드필더 ${count}명을 배치해 주세요.`);
    return [];
  }
  const numbered = requested.map((number) => central.find((slot) => slotNumber(slot, numbers) === number)).filter(Boolean);
  if (requested.length && !numbered.length) {
    warnings.add(`${label}로 지정한 등번호를 선발 중앙 미드필더에서 찾지 못했어요.`);
    return [];
  }
  if (numbered.length && numbered.length < Math.min(requested.length, count)) {
    warnings.add(`${label}에서 찾지 못한 등번호 대신 다른 선발 중앙 미드필더를 배치했어요.`);
  }
  return [...new Set([...numbered, ...central])].slice(0, count);
}

export function parseTacticalNote(note, squad, numbers = {}) {
  const instructions = [];
  const warnings = new Set();
  const lineup = (squad?.lineup ?? []).filter((slot) => slot?.player && typeof slot.slotId === "string");
  const clauses = splitNotes(typeof note === "string" ? note.normalize("NFKC") : "");
  const selected = new Map();
  let unrecognized = 0;
  let recognized = 0;
  let pivot;

  for (const clause of clauses) {
    const key = compact(clause);
    const references = shirtReferences(key);
    const matches = terms.map(([type, pattern]) => ({ type, match: key.match(pattern) }))
      .filter(({ match }) => match).sort((a, b) => a.match.index - b.match.index);
    const numberedFullback = lineup.some((slot) => fullbackPositions.has(slot.position)
      && references.some(({ number }) => slotNumber(slot, numbers) === number));
    if (!matches.some(({ type }) => type === "inverted-fullback") && isInversionDescription(clause, key, numberedFullback)) {
      matches.unshift({ type: "inverted-fullback" });
    }
    if (!matches.length) unrecognized += 1;

    recognized += matches.length;
    const accepted = matches.filter(({ match }) => !match || !isExcluded(key, match));
    const targets = numbersForTactics(references, matches, lineup, numbers);
    for (const intent of accepted) {
      const { type } = intent;
      const requested = [...targets.get(intent)];
      const slots = type === "inverted-fullback"
        ? chooseFullbacks(clause, key, requested, lineup, numbers, warnings)
        : chooseCentral(type, requested, lineup, numbers, warnings);
      if (!slots.length) continue;

      if (type === "single-pivot" || type === "double-pivot") {
        if (pivot && pivot !== type) {
          warnings.add("원볼란치와 투볼란치가 함께 적혀 있어 마지막으로 지정한 볼란치 구성을 적용했어요.");
          selected.delete(pivot);
        }
        pivot = type;
      }
      const previous = type === "inverted-fullback" ? selected.get(type) ?? [] : [];
      selected.set(type, [...new Set([...previous, ...slots])]);
    }
  }

  if (clauses.length && !recognized) warnings.add("전술을 인식하지 못했어요. 인버티드 풀백, 라볼피아나, 원볼란치, 투볼란치를 입력할 수 있어요.");
  else if (unrecognized) warnings.add("지원되는 전술을 찾지 못한 문장이 있어요.");
  for (const [type, slots] of selected) instructions.push(describe(type, slots, numbers));
  return { instructions, warnings: [...warnings] };
}
