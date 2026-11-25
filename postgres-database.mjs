import { randomUUID } from "node:crypto";
import { patchTeamDetails } from "./catalog-details.mjs";

const schema = `
  CREATE SCHEMA IF NOT EXISTS pocket_tactician;
  CREATE TABLE IF NOT EXISTS pocket_tactician.users (
    id uuid PRIMARY KEY,
    google_subject text NOT NULL UNIQUE,
    name text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pocket_tactician.catalog_owner (
    singleton integer PRIMARY KEY CHECK (singleton = 1),
    user_id uuid NOT NULL REFERENCES pocket_tactician.users(id),
    pin_salt text NOT NULL,
    pin_hash text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pocket_tactician.public_teams (
    id text PRIMARY KEY,
    sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    payload jsonb NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pocket_tactician.matches (
    id uuid PRIMARY KEY,
    owner uuid NOT NULL REFERENCES pocket_tactician.users(id) ON DELETE CASCADE,
    sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    created_at timestamptz NOT NULL,
    completed boolean NOT NULL DEFAULT false,
    payload jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS completed_matches_by_owner
    ON pocket_tactician.matches (owner, created_at DESC, sequence DESC) WHERE completed;
  CREATE TABLE IF NOT EXISTS pocket_tactician.auth_sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES pocket_tactician.users(id) ON DELETE CASCADE,
    expires_at bigint NOT NULL
  );
  CREATE INDEX IF NOT EXISTS auth_sessions_by_expiration ON pocket_tactician.auth_sessions (expires_at);
  CREATE TABLE IF NOT EXISTS pocket_tactician.oauth_flows (
    state_hash text PRIMARY KEY,
    verifier text NOT NULL,
    return_path text NOT NULL,
    expires_at bigint NOT NULL
  );
  CREATE INDEX IF NOT EXISTS oauth_flows_by_expiration ON pocket_tactician.oauth_flows (expires_at);
  CREATE TABLE IF NOT EXISTS pocket_tactician.user_workspaces (
    user_id uuid PRIMARY KEY REFERENCES pocket_tactician.users(id) ON DELETE CASCADE,
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    payload jsonb NOT NULL
  );
`;

async function createPool(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a PostgreSQL connection URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error("DATABASE_URL must be a PostgreSQL connection URL.");
  }
  const sslMode = url.searchParams.get("sslmode");
  if (sslMode && !["require", "verify-ca", "verify-full"].includes(sslMode)) {
    throw new Error("DATABASE_URL must use TLS verification. Use sslmode=verify-full.");
  }
  // Keep the rest of Neon's pooled connection URL, including its database and routing options.
  url.searchParams.set("sslmode", "verify-full");
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url.toString(), enableChannelBinding: true,
    max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000,
    statement_timeout: 15000, application_name: "pocket-tactician" });
  pool.on("error", (error) => console.error("Idle PostgreSQL connection closed", error.code ?? error.name));
  return pool;
}

async function initialize(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize first startup so parallel deployments cannot race the same DDL.
    await client.query("SELECT pg_advisory_xact_lock(498225973, 1)");
    await client.query(schema);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function openPostgresDatabase({ connectionString, pool: injectedPool } = {}) {
  const pool = injectedPool ?? await createPool(connectionString);
  try {
    await initialize(pool);
  } catch (error) {
    if (!injectedPool) await pool.end().catch(() => {});
    throw error;
  }

  async function row(query, values) {
    const { rows } = await pool.query(query, values);
    return rows[0] ?? null;
  }

  async function writeCatalog(change) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await change(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    catalog: {
      async read() {
        const { rows } = await pool.query("SELECT payload FROM pocket_tactician.public_teams ORDER BY sequence");
        return rows.map(({ payload }) => payload);
      },
      async add(team) {
        await pool.query("INSERT INTO pocket_tactician.public_teams (id, payload) VALUES ($1, $2::jsonb)",
          [team.id, JSON.stringify(team)]);
      },
      async addMany(teams) {
        try {
          // Use a consistent key order so overlapping imports acquire unique-index locks in the same order.
          await pool.query(`INSERT INTO pocket_tactician.public_teams (id, payload)
            SELECT value ->> 'id', value FROM jsonb_array_elements($1::jsonb)
            ORDER BY value ->> 'id'`, [JSON.stringify(teams)]);
          return true;
        } catch (error) {
          if (error.code === "23505" && error.constraint === "public_teams_pkey") return false;
          throw error;
        }
      },
      async updateTactics(changes) {
        return writeCatalog(async (client) => {
          const ids = changes.map(({ id }) => id);
          const { rows } = await client.query(`SELECT id FROM pocket_tactician.public_teams
            WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE`, [ids]);
          if (rows.length !== ids.length) return null;
          const updated = await client.query(`UPDATE pocket_tactician.public_teams AS team
            SET payload = team.payload || changes.value
            FROM jsonb_array_elements($1::jsonb) AS changes(value)
            WHERE team.id = changes.value ->> 'id' RETURNING team.id, team.payload`, [JSON.stringify(changes)]);
          const byId = new Map(updated.rows.map(({ id, payload }) => [id, payload]));
          return ids.map((id) => byId.get(id));
        });
      },
      async updateDetails(change) {
        return writeCatalog(async (client) => {
          const { rows } = await client.query(`SELECT payload FROM pocket_tactician.public_teams
            WHERE id = $1 FOR UPDATE`, [change.id]);
          const updated = patchTeamDetails(rows[0]?.payload, change);
          if (updated) {
            await client.query("UPDATE pocket_tactician.public_teams SET payload = $2::jsonb WHERE id = $1",
              [change.id, JSON.stringify(updated)]);
          }
          return updated;
        });
      },
    },
    catalogOwner: {
      read() {
        return row(`SELECT user_id AS "userId", pin_salt AS salt, pin_hash AS hash
          FROM pocket_tactician.catalog_owner WHERE singleton = 1`);
      },
      async bind({ userId, salt, hash }) {
        const saved = await row(`INSERT INTO pocket_tactician.catalog_owner VALUES (1, $1, $2, $3)
          ON CONFLICT (singleton) DO NOTHING RETURNING singleton`, [userId, salt, hash]);
        return Boolean(saved);
      },
    },
    matches: {
      async create(owner, report) {
        await pool.query(`INSERT INTO pocket_tactician.matches (id, owner, created_at, payload)
          VALUES ($1, $2, $3, $4::jsonb)`, [report.id, owner, report.createdAt, JSON.stringify(report)]);
        return report;
      },
      async finish(owner, id) {
        const match = await row(`UPDATE pocket_tactician.matches SET completed = true
          WHERE owner = $1 AND id = $2 RETURNING payload`, [owner, id]);
        return match?.payload ?? null;
      },
      async list(owner) {
        const { rows } = await pool.query(`SELECT payload FROM pocket_tactician.matches
          WHERE owner = $1 AND completed ORDER BY created_at DESC, sequence DESC LIMIT 60`, [owner]);
        return rows.map(({ payload }) => payload);
      },
    },
    accounts: {
      async putOAuthFlow({ stateHash, verifier, returnPath, expiresAt }) {
        await pool.query("DELETE FROM pocket_tactician.oauth_flows WHERE expires_at <= $1", [Date.now()]);
        await pool.query(`INSERT INTO pocket_tactician.oauth_flows (state_hash, verifier, return_path, expires_at)
          VALUES ($1, $2, $3, $4)`, [stateHash, verifier, returnPath, expiresAt]);
      },
      async takeOAuthFlow(stateHash, now) {
        const flow = await row(`DELETE FROM pocket_tactician.oauth_flows WHERE state_hash = $1
          RETURNING state_hash AS "stateHash", verifier, return_path AS "returnPath", expires_at AS "expiresAt"`, [stateHash]);
        return flow && Number(flow.expiresAt) > now ? { ...flow, expiresAt: Number(flow.expiresAt) } : null;
      },
      upsertGoogleUser({ subject, name }) {
        return row(`INSERT INTO pocket_tactician.users (id, google_subject, name) VALUES ($1, $2, $3)
          ON CONFLICT (google_subject) DO UPDATE SET name = excluded.name RETURNING id, name`, [randomUUID(), subject, name]);
      },
      async createSession({ tokenHash, userId, expiresAt }) {
        await pool.query("DELETE FROM pocket_tactician.auth_sessions WHERE expires_at <= $1", [Date.now()]);
        await pool.query(`INSERT INTO pocket_tactician.auth_sessions (token_hash, user_id, expires_at)
          VALUES ($1, $2, $3)`, [tokenHash, userId, expiresAt]);
      },
      findSession(tokenHash, now) {
        return row(`SELECT users.id, users.name FROM pocket_tactician.auth_sessions AS sessions
          JOIN pocket_tactician.users AS users ON users.id = sessions.user_id
          WHERE sessions.token_hash = $1 AND sessions.expires_at > $2`, [tokenHash, now]);
      },
      async deleteSession(tokenHash) {
        await pool.query("DELETE FROM pocket_tactician.auth_sessions WHERE token_hash = $1", [tokenHash]);
      },
    },
    workspaces: {
      async read(userId) {
        const stored = await row("SELECT revision, payload FROM pocket_tactician.user_workspaces WHERE user_id = $1", [userId]);
        return stored ? { revision: Number(stored.revision), workspace: stored.payload } : { revision: 0, workspace: null };
      },
      async save(userId, revision, workspace) {
        if (revision >= Number.MAX_SAFE_INTEGER) return null;
        const payload = JSON.stringify(workspace);
        const result = revision === 0
          ? await row(`INSERT INTO pocket_tactician.user_workspaces (user_id, revision, payload) VALUES ($1, 1, $2::jsonb)
              ON CONFLICT (user_id) DO NOTHING RETURNING revision`, [userId, payload])
          : await row(`UPDATE pocket_tactician.user_workspaces SET revision = revision + 1, payload = $2::jsonb
              WHERE user_id = $1 AND revision = $3 RETURNING revision`, [userId, payload, revision]);
        return result ? { revision: Number(result.revision), workspace } : null;
      },
    },
    close: () => pool.end(),
  };
}
