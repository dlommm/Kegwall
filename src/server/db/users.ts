import type Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { ConflictError, NotFoundError } from '../core/errors.js';

export type Role = 'admin' | 'editor' | 'viewer';

export interface User {
  id: number; username: string | null; displayName: string; role: Role | null;
  isDrinker: boolean; avatarColor: string | null; createdAt: string;
}

/** bcrypt work factor — keep `hash`/`compare` and the boot-time dummy hash on the SAME
 * cost so verification timing stays uniform. */
const BCRYPT_COST = 10;

// Precomputed dummy hash for timing-safe password verification (prevents timing oracles).
// hashSync is fine HERE only: it runs once at module load, not on the request path.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_COST);

function rowToUser(r: any): User {
  return {
    id: r.id, username: r.username, displayName: r.display_name, role: r.role,
    isDrinker: !!r.is_drinker, avatarColor: r.avatar_color, createdAt: r.created_at,
  };
}

/** Async on purpose (as are `verifyPassword`/`updateUser`): a bcrypt hash/compare costs
 * ~100ms of CPU, and the sync variants blocked the event loop — freezing ingest packet
 * handling and every live socket — for the duration. The promise APIs run on libuv's
 * threadpool instead. Cost factor unchanged. */
export async function createUser(db: Database.Database, input: {
  username: string; displayName: string; password: string; role: Role; isDrinker?: boolean;
}): Promise<User> {
  const hash = await bcrypt.hash(input.password, BCRYPT_COST);
  const res = db.prepare(`INSERT INTO users
      (username, display_name, password_hash, role, is_drinker, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
    .run(input.username, input.displayName, hash, input.role,
      input.isDrinker === false ? 0 : 1, new Date().toISOString());
  return getUser(db, Number(res.lastInsertRowid))!;
}

export function createDrinker(db: Database.Database, input: {
  displayName: string; avatarColor?: string;
}): User {
  const res = db.prepare(`INSERT INTO users (display_name, avatar_color, is_drinker, created_at)
      VALUES (?, ?, 1, ?)`)
    .run(input.displayName, input.avatarColor ?? null, new Date().toISOString());
  return getUser(db, Number(res.lastInsertRowid))!;
}

/** Attach a password to a newly committed, drinker-only profile exactly once. */
export async function claimDrinkerLogin(
  db: Database.Database, drinkerId: number, username: string, password: string, stillAuthorized: () => boolean,
): Promise<boolean> {
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  if (!stillAuthorized()) return false;
  return db.prepare(`UPDATE OR IGNORE users SET username = ?, password_hash = ?
    WHERE id = ? AND is_drinker = 1 AND role IS NULL AND username IS NULL`)
    .run(username, hash, drinkerId).changes === 1;
}

export function getUser(db: Database.Database, id: number): User | null {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return r ? rowToUser(r) : null;
}

export function listUsers(db: Database.Database): User[] {
  return db.prepare('SELECT * FROM users ORDER BY display_name').all().map(rowToUser);
}

export function listDrinkers(db: Database.Database): User[] {
  return db.prepare('SELECT * FROM users WHERE is_drinker = 1 ORDER BY display_name')
    .all().map(rowToUser);
}

export async function verifyPassword(
  db: Database.Database, username: string, password: string,
): Promise<User | null> {
  const r = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as any;
  // Always run bcrypt comparison to prevent timing oracles
  const hash = r?.password_hash ?? DUMMY_HASH;
  const matches = await bcrypt.compare(password, hash);
  return matches && r?.password_hash ? rowToUser(r) : null;
}

export function countAdmins(db: Database.Database): number {
  return (db.prepare(`SELECT COUNT(*) c FROM users WHERE role = 'admin'`).get() as any).c;
}

export async function updateUser(db: Database.Database, id: number, input: {
  displayName?: string; role?: Role; password?: string; avatarColor?: string | null;
  isDrinker?: boolean;
}): Promise<User> {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
  if (!existing) throw new NotFoundError(`user ${id}`);
  if (existing.role === 'admin' && input.role && input.role !== 'admin' && countAdmins(db) === 1) {
    throw new ConflictError('cannot demote the last admin');
  }
  db.prepare(`UPDATE users SET display_name = ?, role = ?, password_hash = ?,
      avatar_color = ?, is_drinker = ? WHERE id = ?`)
    .run(input.displayName ?? existing.display_name,
      input.role ?? existing.role,
      input.password ? await bcrypt.hash(input.password, BCRYPT_COST) : existing.password_hash,
      input.avatarColor === undefined ? existing.avatar_color : input.avatarColor,
      input.isDrinker === undefined ? existing.is_drinker : (input.isDrinker ? 1 : 0),
      id);
  return getUser(db, id)!;
}

/** Revokes a user's sessions — every one, or all EXCEPT the row matching
 * `exceptTokenHash` (a `token_hash` value, see core/auth.ts's `hashToken`). Any password
 * change MUST be followed by this: sessions are validated purely by token lookup
 * (core/auth.ts re-checks nothing about the credential), so without it a stolen cookie
 * keeps working for the rest of its 30-day life after the password it was minted under is
 * rotated away. The exception exists for exactly one caller: a user changing their OWN
 * password keeps the acting session, so a self-service reset doesn't log them out. */
export function deleteSessionsForUser(
  db: Database.Database, userId: number, exceptTokenHash?: string,
): void {
  if (exceptTokenHash !== undefined) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
      .run(userId, exceptTokenHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

export function deleteUser(db: Database.Database, id: number): void {
  const r = db.prepare('SELECT role FROM users WHERE id = ?').get(id) as any;
  if (!r) throw new NotFoundError(`user ${id}`);
  if (r.role === 'admin' && countAdmins(db) === 1) {
    throw new ConflictError('cannot delete the last admin');
  }
  const tx = db.transaction(() => {
    db.prepare('UPDATE pours SET drinker_id = NULL WHERE drinker_id = ?').run(id);
    db.prepare('DELETE FROM face_embeddings WHERE drinker_id = ?').run(id); // cascade face sign-in data
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  });
  tx();
}
