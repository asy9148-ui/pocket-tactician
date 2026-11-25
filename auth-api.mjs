import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { sendJson } from "./catalog-api.mjs";

const googleAuthorization = "https://accounts.google.com/o/oauth2/v2/auth";
const googleToken = "https://oauth2.googleapis.com/token";
const googleUserInfo = "https://openidconnect.googleapis.com/v1/userinfo";
const callbackPath = "/api/auth/google/callback";
const flowAge = 10 * 60;
const sessionAge = 30 * 24 * 60 * 60;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const returnPages = new Set(["home", "squad", "simulation", "report", "data", "admin"]);
const methods = new Map([
  ["/api/auth/me", "GET"], ["/api/auth/google/start", "GET"],
  [callbackPath, "GET"], ["/api/auth/logout", "POST"],
]);

function canonicalOrigin(value) {
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return "";
    return url.protocol === "https:" || (local && url.protocol === "http:") ? url.origin : "";
  } catch {
    return "";
  }
}

function returnPath(value) {
  const page = /^\/?#([a-z]+)$/.exec(value ?? "")?.[1];
  return returnPages.has(page) ? `/#${page}` : "/#home";
}

function readCookie(request, name) {
  const field = (request.headers.cookie ?? "").split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  const value = field?.slice(name.length + 1);
  return tokenFormat.test(value ?? "") ? value : null;
}

function hashToken(value, encoding = "hex") {
  return createHash("sha256").update(value).digest(encoding);
}

function randomToken() {
  return randomBytes(32).toString("base64url");
}

function nonceFor(verifier) {
  return hashToken(`google-nonce:${verifier}`, "base64url");
}

function googleSubject(idToken, clientId, nonce) {
  // The ID token is accepted only from the fixed Google HTTPS token endpoint.
  if (typeof idToken !== "string" || idToken.length > 16_384 || !/^(?:[A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(idToken)) {
    throw new Error("Missing Google ID token");
  }
  const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8"));
  if (!["https://accounts.google.com", "accounts.google.com"].includes(claims?.iss) || claims.aud !== clientId
      || (claims.azp !== undefined && claims.azp !== clientId) || !Number.isFinite(claims.exp)
      || claims.exp <= Date.now() / 1000 || claims.nonce !== nonce
      || typeof claims.sub !== "string" || !/^[\x21-\x7e]{1,255}$/.test(claims.sub)) {
    throw new Error("Invalid Google ID token claims");
  }
  return claims.sub;
}

function redirect(response, location, cookies = []) {
  if (cookies.length) response.setHeader("Set-Cookie", cookies);
  response.writeHead(303, { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  response.end();
}

function authReturn(path, status) {
  return status ? `/?auth=${status}${path.slice(1)}` : path;
}

async function providerJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, { ...options, redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Google rejected login");
  return response.json();
}

export function createAuthApi({ accounts, appOrigin, googleClientId, googleClientSecret, fetchImpl = globalThis.fetch }) {
  const origin = canonicalOrigin(appOrigin);
  const configured = Boolean(origin && googleClientId && googleClientSecret);
  const secure = origin.startsWith("https:");
  const flowCookie = `${secure ? "__Host-" : ""}pt-google-flow`;
  const sessionCookie = `${secure ? "__Host-" : ""}pt-account`;
  const redirectUri = `${origin}${callbackPath}`;
  const cookie = (name, value, age) => `${name}=${value}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;

  async function sessionFor(request) {
    const token = origin && readCookie(request, sessionCookie);
    if (!token) return null;
    const sessionHash = hashToken(token);
    const user = await accounts.findSession(sessionHash, Date.now());
    return user ? { user, sessionHash } : null;
  }

  async function userFor(request) {
    return (await sessionFor(request))?.user ?? null;
  }

  async function start(request, response) {
    const state = randomToken();
    const verifier = randomToken();
    const page = returnPath(new URL(request.url, origin).searchParams.get("returnTo"));
    await accounts.putOAuthFlow({ stateHash: hashToken(state), verifier, returnPath: page,
      expiresAt: Date.now() + flowAge * 1000 });
    const google = new URL(googleAuthorization);
    google.search = new URLSearchParams({ response_type: "code", client_id: googleClientId,
      scope: "openid profile", redirect_uri: redirectUri, state, code_challenge: hashToken(verifier, "base64url"),
      code_challenge_method: "S256", nonce: nonceFor(verifier), access_type: "online", prompt: "select_account" });
    redirect(response, google.href, [cookie(flowCookie, state, flowAge)]);
  }

  async function complete(request, response) {
    const query = new URL(request.url, origin).searchParams;
    const state = query.get("state");
    const bound = readCookie(request, flowCookie);
    if (!bound || !tokenFormat.test(state ?? "") || !timingSafeEqual(Buffer.from(bound), Buffer.from(state))) {
      redirect(response, authReturn("/#home", "google-failed"));
      return;
    }
    const flow = await accounts.takeOAuthFlow(hashToken(state), Date.now());
    const clearFlow = cookie(flowCookie, "", 0);
    const page = returnPath(flow?.returnPath);
    const code = query.get("code");
    const issuer = query.get("iss");
    if (flow && query.get("error") === "access_denied") {
      redirect(response, authReturn(page, "google-cancelled"), [clearFlow]);
      return;
    }
    if (!flow || !code || code.length > 4096 || query.has("error") || (issuer && issuer !== "https://accounts.google.com")) {
      redirect(response, authReturn(page, "google-failed"), [clearFlow]);
      return;
    }
    try {
      const tokens = await providerJson(fetchImpl, googleToken, { method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: googleClientId, client_secret: googleClientSecret,
          redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: flow.verifier }) });
      if (!/^[\x21-\x7e]{1,4096}$/.test(tokens?.access_token ?? "") || !/^Bearer$/i.test(tokens.token_type ?? "")) {
        throw new Error("Google did not return a bearer token");
      }
      const subject = googleSubject(tokens.id_token, googleClientId, nonceFor(flow.verifier));
      const profile = await providerJson(fetchImpl, googleUserInfo, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      if (profile?.sub !== subject) throw new Error("Google UserInfo subject does not match the ID token");
      const displayName = typeof profile.name === "string" ? profile.name.replace(/[\x00-\x1f\x7f]/g, "").trim() : "";
      const name = Array.from(displayName).slice(0, 80).join("") || "Google 사용자";
      const user = await accounts.upsertGoogleUser({ subject, name });
      const session = randomToken();
      const previous = readCookie(request, sessionCookie);
      await accounts.createSession({ tokenHash: hashToken(session), userId: user.id, expiresAt: Date.now() + sessionAge * 1000 });
      if (previous) await accounts.deleteSession(hashToken(previous));
      redirect(response, authReturn(page), [clearFlow, cookie(sessionCookie, session, sessionAge)]);
    } catch {
      redirect(response, authReturn(page, "google-failed"), [clearFlow]);
    }
  }

  async function logout(request, response) {
    request.resume();
    if (!origin || request.headers.origin !== origin) {
      sendJson(response, 403, { error: "같은 사이트에서 로그아웃해 주세요." });
      return;
    }
    const expected = request.headers["x-pocket-account"];
    if (expected !== undefined && expected !== (await userFor(request))?.id) {
      sendJson(response, 401, { error: "이 탭의 로그인 상태가 바뀌었어요." });
      return;
    }
    const token = readCookie(request, sessionCookie);
    if (token) await accounts.deleteSession(hashToken(token));
    response.setHeader("Set-Cookie", cookie(sessionCookie, "", 0));
    sendJson(response, 200, { user: null });
  }

  async function handle(request, response, path) {
    const method = methods.get(path);
    if (!method) return false;
    try {
      if (request.method !== method) {
        request.resume();
        response.setHeader("Allow", method);
        sendJson(response, 405, { error: "이 주소에서 지원하지 않는 요청 방식이에요." });
      } else if (path === "/api/auth/me") {
        sendJson(response, 200, { user: await userFor(request), googleConfigured: configured });
      } else if (path === "/api/auth/logout") {
        await logout(request, response);
      } else if (!configured) {
        sendJson(response, 503, { error: "서버에 Google 로그인이 설정되어 있지 않아요." });
      } else if (path === callbackPath) {
        await complete(request, response);
      } else {
        await start(request, response);
      }
    } catch {
      request.resume();
      sendJson(response, 500, { error: "로그인 요청을 처리하지 못했어요. 다시 시도해 주세요." });
    }
    return true;
  }

  return { handle, userFor, sessionFor, configured };
}
