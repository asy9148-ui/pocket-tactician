import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { FORMATIONS, POSITIONS, TACTICS } from "./squads.mjs";
import { getPlayerSkills } from "./player-profiles.mjs";
import { patchTeamDetails } from "./catalog-details.mjs";

const MAX_PLAYERS = 40;
const MAX_BULK_TEAMS = 40;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_BULK_BODY_BYTES = 1024 * 1024;
const PIN_GRANT_LIFETIME = 30 * 60 * 1000;
const PIN_RETRY_WINDOW = 15 * 60 * 1000;
const MAX_PIN_ATTEMPTS = 5;
const MAX_PIN_GRANTS = 20;
const derivePinHash = promisify(scrypt);
const DEFAULT_COLOR = "#b9ef82";
const rosterDatasetUrl = "https://github.com/florentfougeres/OpenFootballBase-Data";
const providerPositions = new Map([
  ["goalkeeper", "GK"], ["defence", "CB"], ["defense", "CB"], ["defender", "CB"], ["centre-back", "CB"], ["center-back", "CB"],
  ["left-back", "LB"], ["right-back", "RB"], ["midfield", "CM"], ["midfielder", "CM"],
  ["defensive midfield", "CDM"], ["central midfield", "CM"], ["attacking midfield", "CAM"], ["left midfield", "LM"], ["right midfield", "RM"],
  ["offence", "ST"], ["offense", "ST"], ["attack", "ST"], ["attacker", "ST"], ["forward", "ST"], ["centre-forward", "ST"], ["center-forward", "ST"],
  ["left winger", "LW"], ["right winger", "RW"], ["left wing", "LW"], ["right wing", "RW"], ["second striker", "ST"],
]);

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireText(value, name, length, fallback = "") {
  if (value !== undefined && value !== null && typeof value !== "string") {
    throw new ApiError(400, `${name} 항목을 확인해 주세요.`);
  }
  const label = value?.trim() || fallback;
  if (!label || Array.from(label).length > length || /[\x00-\x1f\x7f]/.test(label)) {
    throw new ApiError(400, `${name}은(는) ${length}자 이내로 입력해 주세요.`);
  }
  return label;
}

function requireSkill(value, label) {
  if (!Number.isInteger(value) || value < 1 || value > 99) {
    throw new ApiError(400, `${label}은(는) 1부터 99까지의 정수로 입력해 주세요.`);
  }
  return value;
}

function validShirtNumber(value) {
  return Number.isInteger(value) && value >= 1 && value <= 99;
}

function parseTeamDraft(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "등록할 팀 정보를 입력해 주세요.");
  }
  const name = requireText(value.name, "팀 이름", 60);
  const short = requireText(value.short, "약칭", 6, Array.from(name.replace(/\s/g, "")).slice(0, 3).join(""));
  const league = requireText(value.league, "리그", 48, "관리자 등록 팀");
  const formation = value.formation ?? "4-3-3";
  const tactic = value.tactic ?? "balanced";
  const color = value.color ?? DEFAULT_COLOR;
  if (typeof formation !== "string" || !Object.hasOwn(FORMATIONS, formation)) {
    throw new ApiError(400, "지원되는 포메이션을 선택해 주세요.");
  }
  if (typeof tactic !== "string" || !Object.hasOwn(TACTICS, tactic)) {
    throw new ApiError(400, "지원되는 전술을 선택해 주세요.");
  }
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) {
    throw new ApiError(400, "팀 색상을 확인해 주세요.");
  }
  if (!Array.isArray(value.players) || value.players.length < 11 || value.players.length > MAX_PLAYERS) {
    throw new ApiError(400, `선수는 11명부터 ${MAX_PLAYERS}명까지 등록할 수 있어요.`);
  }
  const players = value.players.map((raw, index) => {
    const playerName = requireText(raw?.name, `${index + 1}번 선수 이름`, 48);
    const position = raw.position;
    if (typeof position !== "string" || !Object.hasOwn(POSITIONS, position)) {
      throw new ApiError(400, `${playerName}의 포지션을 선택해 주세요.`);
    }
    const skills = Object.fromEntries(Object.entries(getPlayerSkills(position)).map(([key, label]) => [
      key, requireSkill(raw[key], `${playerName}의 ${label}`),
    ]));
    const rating = raw.rating === undefined
      ? Math.round(Object.values(skills).reduce((sum, skill) => sum + skill, 0) / Object.keys(skills).length)
      : requireSkill(raw.rating, `${playerName}의 종합 능력치`);
    const shirtNumber = raw.shirtNumber;
    if (shirtNumber !== undefined && shirtNumber !== null && shirtNumber !== "" && !validShirtNumber(shirtNumber)) {
      throw new ApiError(400, `${playerName}의 등번호는 1부터 99까지의 정수로 입력해 주세요.`);
    }
    return { name: playerName, position, rating, ...skills, ...(validShirtNumber(shirtNumber) ? { shirtNumber } : {}) };
  });
  const keepers = players.filter(({ position }) => position === "GK").length;
  if (keepers < 1 || players.length - keepers < 10) {
    throw new ApiError(400, "골키퍼 1명과 필드 선수 10명 이상이 필요해요.");
  }
  return { name, short, league, formation, tactic, color, players };
}

function assignTeamId(draft, id) {
  const players = draft.players.map((player, index) => ({ ...player, id: `${id}-${index + 1}` }));
  return { ...draft, id, players };
}

function rosterSourceUrl(value, provider) {
  if (provider === "OpenFootballBase" && (value === undefined || value === null || value === "")) return rosterDatasetUrl;
  if (typeof value !== "string" || value.length > 600) throw new ApiError(400, "명단 출처 주소를 확인해 주세요.");
  if (provider === "OpenFootballBase" && value === rosterDatasetUrl) return value;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ApiError(400, "명단 출처 주소를 확인해 주세요.");
  }
  if (url.protocol !== "https:" || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?\.wikipedia\.org$/i.test(url.hostname)
      || url.port || url.username || url.password || url.hash
      || url.pathname !== "/w/index.php" || !/^\?oldid=[1-9]\d{0,19}$/.test(url.search)) {
    throw new ApiError(400, "명단 출처에는 위키백과 문서의 이전 판 주소를 사용해 주세요.");
  }
  return url.href;
}

function parseBulkTeamDrafts(teams) {
  if (!Array.isArray(teams) || teams.length < 1 || teams.length > MAX_BULK_TEAMS) {
    throw new ApiError(400, `한 번에 1팀부터 ${MAX_BULK_TEAMS}팀까지 등록할 수 있어요.`);
  }
  const ids = new Set();
  return teams.map((value, index) => {
    const draft = parseTeamDraft(value);
    const season = value.season;
    if (typeof season !== "string" || !/^20\d{2}(?:\/\d{2})?$/.test(season)) {
      throw new ApiError(400, `${index + 1}번 팀의 시즌을 확인해 주세요.`);
    }
    const provider = value.sourceProvider ?? "OpenFootballBase";
    if (!["OpenFootballBase", "Wikipedia"].includes(provider)) {
      throw new ApiError(400, `${index + 1}번 팀의 명단 출처를 확인해 주세요.`);
    }
    // A stable ID makes retries and concurrent writes respect the catalog's primary key.
    const canonicalName = draft.name.normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
    const key = createHash("sha256").update(JSON.stringify([season, canonicalName])).digest("hex").slice(0, 32);
    const id = `managed-${key}`;
    if (ids.has(id)) throw new ApiError(409, `${draft.name} 팀의 같은 시즌 명단이 중복 선택됐어요.`);
    ids.add(id);
    const rosterSource = { provider, license: "CC BY-SA 4.0", season, sourceUrl: rosterSourceUrl(value.sourceUrl, provider) };
    return assignTeamId({ ...draft, rosterSource }, id);
  });
}

function tacticsDate(value) {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, "전술 근거 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.");
  }
  return value;
}

function tacticsEvidence(value = []) {
  if (!Array.isArray(value) || value.length > 8) throw new ApiError(400, "전술 근거는 항목별로 최대 8개까지 등록할 수 있어요.");
  return value.map((evidence) => {
    const label = requireText(evidence?.label, "출처 설명", 120);
    let url;
    try {
      if (typeof evidence.url !== "string" || evidence.url.length > 600) throw new Error("Invalid URL");
      url = new URL(evidence.url);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid URL");
    } catch {
      throw new ApiError(400, "전술 출처에는 https 주소를 사용해 주세요.");
    }
    return { date: tacticsDate(evidence.date), url: url.href, label };
  });
}

function parseTacticsChanges(teams) {
  if (!Array.isArray(teams) || teams.length < 1 || teams.length > MAX_BULK_TEAMS) {
    throw new ApiError(400, `한 번에 1팀부터 ${MAX_BULK_TEAMS}팀까지 전술을 수정할 수 있어요.`);
  }
  const ids = new Set();
  return teams.map((value) => {
    const { id, formation, tactic, tacticalNote, tacticsSource } = value ?? {};
    if (typeof id !== "string" || !/^managed-[\da-f-]{32,36}$/.test(id) || ids.has(id)) {
      throw new ApiError(400, "등록된 공용 팀을 한 번씩 선택해 주세요.");
    }
    ids.add(id);
    if (typeof formation !== "string" || !Object.hasOwn(FORMATIONS, formation)) {
      throw new ApiError(400, "지원되는 포메이션을 선택해 주세요.");
    }
    if (typeof tactic !== "string" || !Object.hasOwn(TACTICS, tactic)) {
      throw new ApiError(400, "지원되는 전술을 선택해 주세요.");
    }
    const change = { id, formation, tactic };
    if (tacticalNote !== undefined) {
      if (typeof tacticalNote !== "string" || Array.from(tacticalNote).length > 380 || /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(tacticalNote)) {
        throw new ApiError(400, "전술 메모는 380자 이내로 입력해 주세요.");
      }
      change.tacticalNote = tacticalNote.trim();
    }
    if (tacticsSource !== undefined) {
      if (tacticsSource !== null && (typeof tacticsSource !== "object" || Array.isArray(tacticsSource))) {
        throw new ApiError(400, "전술 출처를 확인해 주세요.");
      }
      change.tacticsSource = tacticsSource === null ? null : {
        ...(tacticsSource.lastMatchDate ? { lastMatchDate: tacticsDate(tacticsSource.lastMatchDate) } : {}),
        formation: tacticsEvidence(tacticsSource.formation),
        style: tacticsEvidence(tacticsSource.style),
      };
    }
    return change;
  });
}

function parseDetailsChanges(data) {
  const { id, color, players = [] } = data ?? {};
  if (typeof id !== "string" || !/^managed-[\da-f-]{32,36}$/.test(id)) {
    throw new ApiError(400, "등록된 공용 팀을 선택해 주세요.");
  }
  if (color !== undefined && (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))) {
    throw new ApiError(400, "팀 색상을 확인해 주세요.");
  }
  if (!Array.isArray(players) || players.length > MAX_PLAYERS) {
    throw new ApiError(400, "수정할 선수 명단을 확인해 주세요.");
  }
  if (color === undefined && !players.length) throw new ApiError(400, "수정할 항목을 입력해 주세요.");
  const ids = new Set();
  const names = players.map((player, index) => {
    const playerId = player?.id;
    if (typeof playerId !== "string" || !/^[^\x00-\x20\x7f]{1,100}$/.test(playerId) || ids.has(playerId)) {
      throw new ApiError(400, "수정할 선수를 한 번씩 선택해 주세요.");
    }
    ids.add(playerId);
    return { id: playerId, name: requireText(player.name, `${index + 1}번 선수 이름`, 48) };
  });
  return { id, color, players: names };
}

export function sendJson(response, status, data, head = false) {
  const body = JSON.stringify(data);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(head ? undefined : body);
}

export function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const type = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json") throw new ApiError(415, "JSON 형식의 요청이 필요해요.");
  if (Number(request.headers["content-length"]) > maxBytes) {
    throw new ApiError(413, "한 번에 등록할 수 있는 정보의 크기를 넘었어요.");
  }
  return new Promise((resolve, reject) => {
    let chunks = [];
    let bytes = 0;
    request.on("data", (chunk) => {
      if (!chunks) return;
      bytes += chunk.length;
      if (bytes > maxBytes) {
        chunks = null;
        reject(new ApiError(413, "한 번에 등록할 수 있는 정보의 크기를 넘었어요."));
      } else {
        chunks.push(chunk);
      }
    });
    request.once("end", () => {
      if (!chunks) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new ApiError(400, "요청 정보를 읽을 수 없어요."));
      }
    });
    request.once("error", reject);
  });
}

function tokenDigest(token) {
  return createHash("sha256").update(token).digest();
}

function requestAppOrigin(request, appOrigin) {
  return appOrigin || `${request.socket?.encrypted ? "https" : "http"}://${request.headers.host}`;
}

function authorizeOrigin(request, appOrigin, requireOrigin = false) {
  const origin = request.headers.origin;
  if (request.headers["sec-fetch-site"] === "cross-site" || ((requireOrigin || origin) && origin !== requestAppOrigin(request, appOrigin))) {
    throw new ApiError(403, "같은 사이트에서 보낸 관리자 요청만 사용할 수 있어요.");
  }
}

function bearerToken(request) {
  const [, token] = /^Bearer ([\x21-\x7e]{1,512})$/i.exec(request.headers.authorization ?? "") ?? [];
  return token;
}

function authorizeLocalClaim(request) {
  const { localPort, remoteAddress } = request.socket ?? {};
  const suffix = localPort === 80 ? "" : `:${localPort}`;
  const host = request.headers.host?.toLowerCase();
  const site = request.headers["sec-fetch-site"];
  const localHosts = ["localhost", "127.0.0.1", "[::1]"].map((name) => name + suffix);
  if (!Number.isInteger(localPort) || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddress)
      || !localHosts.includes(host) || request.headers.origin !== `http://${host}`
      || (site && site !== "same-origin")) {
    throw new ApiError(403, "같은 PC와 주소에서 관리자 실행 화면을 열어 주세요.");
  }
}

function createStore(catalogPath) {
  let writeTurn = Promise.resolve();
  async function read() {
    try {
      const stored = JSON.parse(await readFile(catalogPath, "utf8"));
      if (stored.version !== 1 || !Array.isArray(stored.teams)) throw new Error("Invalid catalog file");
      return stored.teams;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
  function writeTeams(adjust) {
    const pending = writeTurn.then(async () => {
      const teams = await read();
      const mutation = adjust(teams);
      if (!mutation) return null;
      const folder = dirname(catalogPath);
      const temporaryPath = `${catalogPath}.${randomUUID()}.tmp`;
      await mkdir(folder, { recursive: true });
      try {
        await writeFile(temporaryPath, JSON.stringify({ version: 1, teams: mutation.next }, null, 2), { flag: "wx", mode: 0o600 });
        await rename(temporaryPath, catalogPath);
      } catch (error) {
        await unlink(temporaryPath).catch(() => {});
        throw error;
      }
      return mutation.result;
    });
    writeTurn = pending.catch(() => {});
    return pending;
  }
  async function addMany(addedTeams) {
    return Boolean(await writeTeams((teams) => {
      const ids = new Set(teams.map(({ id }) => id));
      for (const { id } of addedTeams) {
        if (ids.has(id)) return null;
        ids.add(id);
      }
      return { next: [...teams, ...addedTeams], result: addedTeams };
    }));
  }
  function updateTactics(changes) {
    return writeTeams((teams) => {
      const byId = new Map(teams.map((team) => [team.id, team]));
      if (changes.some(({ id }) => !byId.has(id))) return null;
      const result = changes.map((change) => ({ ...byId.get(change.id), ...change }));
      const updated = new Map(result.map((team) => [team.id, team]));
      return { next: teams.map((team) => updated.get(team.id) ?? team), result };
    });
  }
  function updateDetails(change) {
    return writeTeams((teams) => {
      const current = teams.find(({ id }) => id === change.id);
      const updated = patchTeamDetails(current, change);
      if (!updated) return null;
      return { next: teams.map((team) => team === current ? updated : team), result: updated };
    });
  }
  return { read, add: (team) => addMany([team]), addMany, updateTactics, updateDetails };
}

async function readProvider(fetchImpl, url, request, message) {
  try {
    const response = await fetchImpl(url, { ...request, signal: AbortSignal.timeout(12000), redirect: "error" });
    if (response.ok) return { body: await response.json() };
    return { status: response.status };
  } catch {
    throw new ApiError(502, message);
  }
}

function providerText(value, limit) {
  return typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
}

async function footballDraft(fetchImpl, apiKey, teamId) {
  if (!apiKey) throw new ApiError(503, "서버에 축구 데이터 API 키가 설정되어 있지 않아요.");
  if ((typeof teamId !== "number" && typeof teamId !== "string") || !/^[1-9]\d{0,8}$/.test(String(teamId))) {
    throw new ApiError(400, "football-data.org의 숫자 팀 ID를 입력해 주세요.");
  }
  const failure = "축구 데이터 API에서 명단을 가져오지 못했어요. 키와 접근 가능한 리그를 확인해 주세요.";
  const { body, status } = await readProvider(
    fetchImpl, `https://api.football-data.org/v4/teams/${teamId}`, { headers: { "X-Auth-Token": apiKey } }, failure,
  );
  if (status === 404) throw new ApiError(404, "해당 ID의 팀 정보가 없어요.");
  if (status === 429) throw new ApiError(429, "축구 데이터 API 호출 한도에 도달했어요. 잠시 후 다시 시도해 주세요.");
  if (!body || !Array.isArray(body.squad) || !providerText(body.name, 60)) throw new ApiError(502, failure);

  const players = [];
  for (const person of body.squad) {
    const position = providerPositions.get(String(person?.position).trim().toLowerCase());
    const name = providerText(person?.name, 48);
    if (name && position) {
      const skills = Object.fromEntries(Object.keys(getPlayerSkills(position)).map((key) => [key, 70]));
      const shirtNumber = person.shirtNumber;
      players.push({ name, position, ...skills, ...(validShirtNumber(shirtNumber) ? { shirtNumber } : {}) });
      if (players.length >= MAX_PLAYERS) break;
    }
  }
  if (!players.length) throw new ApiError(502, "등록할 수 있는 선수 명단을 받지 못했어요.");
  const league = Array.isArray(body.runningCompetitions)
    ? body.runningCompetitions.find((competition) => competition?.type === "LEAGUE")?.name
    : "";
  return {
    name: providerText(body.name, 60), short: providerText(body.tla, 6), league: providerText(league, 48),
    formation: "4-3-3", tactic: "balanced", color: DEFAULT_COLOR, players,
  };
}

async function aiReview(fetchImpl, apiKey, model, draft) {
  if (!apiKey || !model) throw new ApiError(503, "서버에 AI 키와 모델이 설정되어 있지 않아요.");
  const counts = {};
  for (const { position } of draft.players) counts[position] = (counts[position] ?? 0) + 1;
  const input = { positions: counts, formation: draft.formation, tactic: draft.tactic };
  const prompt = `축구 팀의 등록 전 점검 메모를 한국어 세 문장 이내로 작성해 주세요. 주어진 포지션별 인원과 포메이션, 전술만 바탕으로 배치와 벤치 균형을 조언해 주세요. 개인 선수의 이름, 실제 능력치나 사실 관계를 추정하지 마세요. 집계: ${JSON.stringify(input)}`;
  const failure = "AI 검토를 가져오지 못했어요. 서버의 키와 모델을 확인해 주세요.";
  const { body, status } = await readProvider(fetchImpl, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 1024 } }),
  }, failure);
  if (status === 429) throw new ApiError(429, "AI API 호출 한도에 도달했어요. 잠시 후 다시 시도해 주세요.");
  const parts = body?.candidates?.[0]?.content?.parts;
  const review = Array.isArray(parts)
    ? parts.filter((part) => !part?.thought && typeof part?.text === "string").map(({ text }) => text).join("\n").trim()
    : "";
  if (!review) throw new ApiError(502, failure);
  return Array.from(review).slice(0, 1000).join("");
}

const adminRoutes = new Map([
  ["/api/admin/claim", "POST"],
  ["/api/admin/access", "GET"],
  ["/api/admin/pin/setup", "POST"],
  ["/api/admin/pin", "POST"],
  ["/api/admin/status", "GET"],
  ["/api/admin/teams", "POST"],
  ["/api/admin/teams/bulk", "POST"],
  ["/api/admin/teams/tactics", "POST"],
  ["/api/admin/teams/details", "POST"],
  ["/api/admin/football-draft", "POST"],
  ["/api/admin/ai-review", "POST"],
]);

function createAdminPin({ catalogOwner, adminSessionFor, adminHash }) {
  const enabled = Boolean(catalogOwner && adminSessionFor && adminHash);
  const grants = new Map();
  let pinAttempts = 0;
  let retryAt = 0;

  async function access(request) {
    const session = enabled ? await adminSessionFor(request) : null;
    const owner = session ? await catalogOwner.read() : null;
    return { pinAvailable: enabled, signedIn: Boolean(session), owner: Boolean(session && owner?.userId === session.user.id),
      canSetup: Boolean(session && !owner) };
  }

  function grantFor(session) {
    const now = Date.now();
    for (const [digest, grant] of grants) {
      if (grant.expires <= now || grant.sessionHash === session.sessionHash) grants.delete(digest);
    }
    if (grants.size >= MAX_PIN_GRANTS) grants.delete(grants.keys().next().value);
    const token = randomBytes(32).toString("base64url");
    grants.set(tokenDigest(token).toString("hex"), {
      userId: session.user.id, sessionHash: session.sessionHash, expires: now + PIN_GRANT_LIFETIME,
    });
    return token;
  }

  async function unlock(request, setup, data) {
    if (!enabled) throw new ApiError(503, "서버에 관리자 PIN이 설정되어 있지 않아요.");
    const session = await adminSessionFor(request);
    if (!session) throw new ApiError(401, "Google로 로그인한 뒤 관리자 PIN을 입력해 주세요.");
    const { pin, token } = data ?? {};
    if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) throw new ApiError(400, "관리자 PIN은 숫자 4자리로 입력해 주세요.");

    if (setup) {
      if (typeof token !== "string" || !/^[\x21-\x7e]{24,512}$/.test(token)
          || !timingSafeEqual(tokenDigest(token), adminHash)) {
        throw new ApiError(401, "기존 관리자 코드가 올바르지 않아요.");
      }
      if (await catalogOwner.read()) throw new ApiError(409, "이미 관리자 Google 계정을 등록했어요.");
      const salt = randomBytes(16).toString("hex");
      const hash = (await derivePinHash(pin, salt, 32)).toString("hex");
      if (!await catalogOwner.bind({ userId: session.user.id, salt, hash })) {
        throw new ApiError(409, "이미 관리자 Google 계정을 등록했어요.");
      }
      return grantFor(session);
    }

    const owner = await catalogOwner.read();
    if (owner?.userId !== session.user.id) throw new ApiError(403, "등록한 관리자 Google 계정으로 로그인해 주세요.");
    const now = Date.now();
    if (now >= retryAt) {
      pinAttempts = 0;
      retryAt = now + PIN_RETRY_WINDOW;
    }
    if (pinAttempts >= MAX_PIN_ATTEMPTS) throw new ApiError(429, "PIN 입력 시도가 너무 많아요. 잠시 뒤에 다시 시도해 주세요.");
    pinAttempts += 1;
    if (!timingSafeEqual(await derivePinHash(pin, owner.salt, 32), Buffer.from(owner.hash, "hex"))) {
      throw new ApiError(401, "관리자 PIN이 올바르지 않아요.");
    }
    pinAttempts = 0;
    retryAt = 0;
    return grantFor(session);
  }

  async function accepts(request, digest) {
    const grant = grants.get(digest.toString("hex"));
    if (!grant || grant.expires <= Date.now()) return false;
    const session = await adminSessionFor(request);
    return session?.user.id === grant.userId && session.sessionHash === grant.sessionHash;
  }

  return { access, unlock, accepts };
}

export function createCatalogApi({
  catalogPath, store = createStore(catalogPath), adminToken = "", catalogOwner, adminSessionFor,
  appOrigin = "", footballKey = "", aiKey = "", aiModel = "", localLaunch, fetchImpl = globalThis.fetch,
}) {
  const { ticket, token: launchToken, expiresAt } = localLaunch ?? {};
  const adminHashes = [...new Set([adminToken, launchToken].filter(Boolean))].map(tokenDigest);
  const pin = createAdminPin({ catalogOwner, adminSessionFor,
    adminHash: /^[\x21-\x7e]{24,512}$/.test(adminToken) ? tokenDigest(adminToken) : null });
  let launchHash = ticket ? tokenDigest(ticket) : null;
  const model = /^gemini-[a-z0-9.-]{1,80}$/i.test(aiModel) ? aiModel : "";
  const capabilities = { footballAvailable: Boolean(footballKey), aiAvailable: Boolean(aiKey && model) };
  return async (request, response, path) => {
    const isPublic = path === "/api/teams";
    if (!isPublic && !adminRoutes.has(path)) return false;
    const method = request.method;
    const allowed = isPublic ? ["GET", "HEAD"] : [adminRoutes.get(path)];
    try {
      if (!allowed.includes(method)) {
        response.setHeader("Allow", allowed.join(", "));
        throw new ApiError(405, "이 주소에서 지원되지 않는 요청 방식입니다.");
      }
      if (isPublic) {
        sendJson(response, 200, { teams: await store.read() }, method === "HEAD");
        return true;
      }
      if (path === "/api/admin/claim") {
        if (!launchToken) throw new ApiError(404, "관리자 실행 파일로 서버를 열어 주세요.");
        authorizeLocalClaim(request);
        const { ticket: claim } = (await readJson(request)) ?? {};
        if (!launchHash || !Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
          throw new ApiError(410, "관리자 실행 링크가 사용되었거나 만료됐어요. 관리자 실행 파일로 다시 열어 주세요.");
        }
        if (typeof claim !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(claim)
            || !timingSafeEqual(tokenDigest(claim), launchHash)) {
          throw new ApiError(401, "관리자 실행 링크를 확인해 주세요.");
        }
        launchHash = null;
        sendJson(response, 200, { token: launchToken, ...capabilities });
        return true;
      }
      authorizeOrigin(request, appOrigin);
      if (path === "/api/admin/access") {
        sendJson(response, 200, await pin.access(request));
        return true;
      }
      if (path === "/api/admin/pin/setup" || path === "/api/admin/pin") {
        authorizeOrigin(request, appOrigin, true);
        const token = await pin.unlock(request, path === "/api/admin/pin/setup", await readJson(request, 4096));
        sendJson(response, 200, { token, ...capabilities });
        return true;
      }
      if (!adminHashes.length) throw new ApiError(503, "서버에 관리자 인증이 설정되어 있지 않아요.");
      const token = bearerToken(request);
      const digest = token && tokenDigest(token);
      const strongCode = digest && adminHashes.some((hash) => timingSafeEqual(digest, hash));
      if (!strongCode && (!digest || !await pin.accepts(request, digest))) {
        throw new ApiError(401, "관리자 코드 또는 세션을 확인해 주세요.");
      }
      if (method !== "GET" && !strongCode) {
        authorizeOrigin(request, appOrigin, true);
      }
      if (path === "/api/admin/status") {
        sendJson(response, 200, capabilities);
        return true;
      }
      const data = await readJson(request, path === "/api/admin/teams/bulk" ? MAX_BULK_BODY_BYTES : MAX_BODY_BYTES);
      if (path === "/api/admin/football-draft") {
        sendJson(response, 200, { draft: await footballDraft(fetchImpl, footballKey, data?.teamId) });
      } else if (path === "/api/admin/ai-review") {
        sendJson(response, 200, { review: await aiReview(fetchImpl, aiKey, model, parseTeamDraft(data?.draft)) });
      } else if (path === "/api/admin/teams/bulk") {
        const teams = parseBulkTeamDrafts(data?.teams);
        if (!await store.addMany(teams)) {
          throw new ApiError(409, "이미 등록한 시즌 명단이 있어요. 해당 팀을 선택에서 빼고 다시 시도해 주세요.");
        }
        sendJson(response, 201, { teams });
      } else if (path === "/api/admin/teams/tactics") {
        const changes = parseTacticsChanges(data?.teams);
        const teams = await store.updateTactics(changes);
        if (!teams) throw new ApiError(404, "목록에서 팀을 찾을 수 없어요. 공용 팀 목록을 새로 불러와 주세요.");
        sendJson(response, 200, { teams });
      } else if (path === "/api/admin/teams/details") {
        const team = await store.updateDetails(parseDetailsChanges(data));
        if (!team) throw new ApiError(404, "팀이나 선수를 찾을 수 없어요. 공용 팀 목록을 새로 불러와 주세요.");
        sendJson(response, 200, { team });
      } else {
        const team = assignTeamId(parseTeamDraft(data), `managed-${randomUUID()}`);
        await store.add(team);
        sendJson(response, 201, { team });
      }
    } catch (error) {
      request.resume();
      if (!(error instanceof ApiError)) console.error("Could not process catalog request:", error.code ?? error.name);
      const status = error instanceof ApiError ? error.status : 500;
      sendJson(response, status, { error: error instanceof ApiError ? error.message : "공용 팀 명단을 처리하지 못했어요." }, method === "HEAD");
    }
    return true;
  };
}
