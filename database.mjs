import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { patchTeamDetails } from "./catalog-details.mjs";

const SQLITE_CONSTRAINT_PRIMARYKEY = 1555;

function migrateCatalog(database, legacyPath) {
  const migration = "legacy-catalog-v1";
  const applied = database.prepare("SELECT 1 FROM applied_migrations WHERE name = ?");
  if (!legacyPath || applied.get(migration)) return;

  let stored;
  try {
    stored = JSON.parse(readFileSync(legacyPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  if (stored?.version !== 1 || !Array.isArray(stored.teams)
      || stored.teams.some((team) => typeof team?.id !== "string" || !team.id
        || typeof team.name !== "string" || !Array.isArray(team.players))) {
    throw new Error("Invalid legacy club catalog");
  }

  const insert = database.prepare("INSERT INTO public_teams (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING");
  database.exec("BEGIN IMMEDIATE");
  try {
    // Another process can finish the migration before this connection starts its write transaction.
    if (!applied.get(migration)) {
      for (const team of stored.teams) insert.run(team.id, JSON.stringify(team));
      database.prepare("INSERT INTO applied_migrations (name) VALUES (?)").run(migration);
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function openDatabase({ path, legacyCatalogPath } = {}) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  try {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS applied_migrations (
        name TEXT PRIMARY KEY
      ) STRICT;
      CREATE TABLE IF NOT EXISTS public_teams (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL CHECK (json_valid(payload))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
        payload TEXT NOT NULL CHECK (json_valid(payload))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS completed_matches_by_owner ON matches(owner, completed, created_at DESC);
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        google_subject TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS catalog_owner (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        user_id TEXT NOT NULL REFERENCES users(id),
        pin_salt TEXT NOT NULL,
        pin_hash TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS auth_sessions_by_expiration ON auth_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS oauth_flows (
        state_hash TEXT PRIMARY KEY,
        verifier TEXT NOT NULL,
        return_path TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS oauth_flows_by_expiration ON oauth_flows(expires_at);
      CREATE TABLE IF NOT EXISTS user_workspaces (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        payload TEXT NOT NULL CHECK (json_valid(payload))
      ) STRICT;
    `);
    migrateCatalog(database, legacyCatalogPath);

    const insertTeam = database.prepare("INSERT INTO public_teams (id, payload) VALUES (?, ?)");
    const insertTeams = database.prepare(`
      INSERT INTO public_teams (id, payload)
      SELECT value ->> 'id', value FROM json_each(?) ORDER BY key
    `);
    const readTeams = database.prepare("SELECT payload FROM public_teams ORDER BY rowid");
    const readTeam = database.prepare("SELECT payload FROM public_teams WHERE id = ?");
    const updateTeam = database.prepare("UPDATE public_teams SET payload = ? WHERE id = ?");
    const readOwner = database.prepare("SELECT user_id AS userId, pin_salt AS salt, pin_hash AS hash FROM catalog_owner WHERE singleton = 1");
    const bindOwner = database.prepare("INSERT INTO catalog_owner VALUES (1, ?, ?, ?) ON CONFLICT(singleton) DO NOTHING");
    const insertMatch = database.prepare("INSERT INTO matches (id, owner, created_at, payload) VALUES (?, ?, ?, ?)");
    const finishMatch = database.prepare("UPDATE matches SET completed = 1 WHERE owner = ? AND id = ? RETURNING payload");
    const readMatches = database.prepare(`
      SELECT payload FROM matches WHERE owner = ? AND completed = 1
      ORDER BY created_at DESC, rowid DESC LIMIT 60
    `);
    const putFlow = database.prepare("INSERT INTO oauth_flows (state_hash, verifier, return_path, expires_at) VALUES (?, ?, ?, ?)");
    const takeFlow = database.prepare(`
      DELETE FROM oauth_flows WHERE state_hash = ?
      RETURNING state_hash AS stateHash, verifier, return_path AS returnPath, expires_at AS expiresAt
    `);
    const expireFlows = database.prepare("DELETE FROM oauth_flows WHERE expires_at <= ?");
    const upsertUser = database.prepare(`
      INSERT INTO users (id, google_subject, name) VALUES (?, ?, ?)
      ON CONFLICT(google_subject) DO UPDATE SET name = excluded.name
      RETURNING id, name
    `);
    const insertSession = database.prepare("INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)");
    const readSession = database.prepare(`
      SELECT users.id, users.name FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id
      WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?
    `);
    const removeSession = database.prepare("DELETE FROM auth_sessions WHERE token_hash = ?");
    const expireSessions = database.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?");
    const readWorkspace = database.prepare("SELECT revision, payload FROM user_workspaces WHERE user_id = ?");
    const insertWorkspace = database.prepare(`
      INSERT INTO user_workspaces (user_id, revision, payload) VALUES (?, 1, ?)
      ON CONFLICT(user_id) DO NOTHING RETURNING revision
    `);
    const updateWorkspace = database.prepare(`
      UPDATE user_workspaces SET revision = revision + 1, payload = ?
      WHERE user_id = ? AND revision = ? RETURNING revision
    `);

    function writeCatalog(change) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = change();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }

    return {
      catalog: {
        read: () => readTeams.all().map(({ payload }) => JSON.parse(payload)),
        add: (team) => insertTeam.run(team.id, JSON.stringify(team)),
        addMany(teams) {
          try {
            insertTeams.run(JSON.stringify(teams));
            return true;
          } catch (error) {
            if (error.errcode === SQLITE_CONSTRAINT_PRIMARYKEY) return false;
            throw error;
          }
        },
        updateTactics(changes) {
          return writeCatalog(() => {
            const rows = changes.map(({ id }) => readTeam.get(id));
            if (rows.some((row) => !row)) return null;
            const teams = changes.map((change, index) => ({ ...JSON.parse(rows[index].payload), ...change }));
            for (const team of teams) updateTeam.run(JSON.stringify(team), team.id);
            return teams;
          });
        },
        updateDetails(change) {
          return writeCatalog(() => {
            const current = readTeam.get(change.id);
            const updated = current ? patchTeamDetails(JSON.parse(current.payload), change) : null;
            if (updated) updateTeam.run(JSON.stringify(updated), change.id);
            return updated;
          });
        },
      },
      catalogOwner: {
        read() {
          const owner = readOwner.get();
          return owner ? { ...owner } : null;
        },
        bind({ userId, salt, hash }) {
          return bindOwner.run(userId, salt, hash).changes === 1;
        },
      },
      matches: {
        create(owner, report) {
          insertMatch.run(report.id, owner, report.createdAt, JSON.stringify(report));
          return report;
        },
        finish(owner, id) {
          const row = finishMatch.get(owner, id);
          return row ? JSON.parse(row.payload) : null;
        },
        list: (owner) => readMatches.all(owner).map(({ payload }) => JSON.parse(payload)),
      },
      accounts: {
        putOAuthFlow({ stateHash, verifier, returnPath, expiresAt }) {
          expireFlows.run(Date.now());
          putFlow.run(stateHash, verifier, returnPath, expiresAt);
        },
        takeOAuthFlow(stateHash, now) {
          const flow = takeFlow.get(stateHash);
          return flow && flow.expiresAt > now ? { ...flow } : null;
        },
        upsertGoogleUser({ subject, name }) {
          return { ...upsertUser.get(randomUUID(), subject, name) };
        },
        createSession({ tokenHash, userId, expiresAt }) {
          expireSessions.run(Date.now());
          insertSession.run(tokenHash, userId, expiresAt);
        },
        findSession(tokenHash, now) {
          const user = readSession.get(tokenHash, now);
          return user ? { ...user } : null;
        },
        deleteSession(tokenHash) {
          removeSession.run(tokenHash);
        },
      },
      workspaces: {
        read(userId) {
          const row = readWorkspace.get(userId);
          return row ? { revision: row.revision, workspace: JSON.parse(row.payload) } : { revision: 0, workspace: null };
        },
        save(userId, revision, workspace) {
          const payload = JSON.stringify(workspace);
          const row = revision === 0 ? insertWorkspace.get(userId, payload) : updateWorkspace.get(payload, userId, revision);
          return row ? { revision: row.revision, workspace } : null;
        },
      },
      close: () => database.close(),
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
