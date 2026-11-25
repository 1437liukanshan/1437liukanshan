import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';

export const DAY = 24 * 60 * 60 * 1000;
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const hash = value => createHash('sha256').update(value).digest('hex');

export function createStore(filename = ':memory:', now = Date.now) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS turns (
      seq INTEGER PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      scene TEXT NOT NULL,
      provider TEXT NOT NULL,
      request_id TEXT NOT NULL,
      user_text TEXT NOT NULL,
      assistant_text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(session_id, scene, provider, request_id)
    );
    CREATE INDEX IF NOT EXISTS turns_session ON turns(session_id, scene, provider, seq);
    CREATE INDEX IF NOT EXISTS turns_created ON turns(created_at);
  `);
  const purge = () => {
    db.prepare('DELETE FROM turns WHERE created_at <= ?').run(now() - DAY);
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now());
  };
  const authenticate = token => {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      throw new ApiError(401, 'SESSION_INVALID', '请重新建立会话。');
    }
    const id = hash(token);
    if (!db.prepare('SELECT id FROM sessions WHERE id = ? AND expires_at > ?').get(id, now())) {
      throw new ApiError(401, 'SESSION_EXPIRED', '会话已过期，请重新建立会话。');
    }
    return id;
  };
  purge();
  return {
    purge,
    authenticate,
    createSession() {
      purge();
      const token = randomBytes(32).toString('hex');
      db.prepare('INSERT INTO sessions (id, expires_at) VALUES (?, ?)').run(hash(token), now() + DAY);
      return token;
    },
    history(id, scene, provider, limit = 100) {
      return db.prepare(`SELECT * FROM
        (SELECT * FROM turns WHERE session_id = ? AND scene = ? AND provider = ?
         AND created_at > ? ORDER BY seq DESC LIMIT ?)
        ORDER BY seq`).all(id, scene, provider, now() - DAY, limit);
    },
    existing(id, scene, provider, requestId) {
      return db.prepare(`SELECT * FROM turns WHERE session_id = ? AND scene = ?
        AND provider = ? AND request_id = ? AND created_at > ?`)
        .get(id, scene, provider, requestId, now() - DAY);
    },
    append(token, scene, provider, requestId, message, reply) {
      const id = authenticate(token);
      const time = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`INSERT INTO turns
          (session_id, scene, provider, request_id, user_text, assistant_text, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, scene, provider, requestId, message, reply, time);
        db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(time + DAY, id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return time;
    },
    reset(id, scene, provider) {
      db.prepare('DELETE FROM turns WHERE session_id = ? AND scene = ? AND provider = ?')
        .run(id, scene, provider);
    },
    close() { db.close(); },
  };
}
