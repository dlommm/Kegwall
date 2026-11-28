import type Database from 'better-sqlite3';
import { DEFAULT_FACE_MODEL, type FaceModel } from '../core/faceModels.js';

/** Cap per drinker and model (spec B2 "a few"): inserting beyond it evicts oldest-first, so an
 * enthusiastic re-enroller can never grow the table or drown their own good samples. */
export const MAX_EMBEDDINGS_PER_DRINKER = 5;

export interface FaceEmbeddingRow { id: number; drinkerId: number; embedding: number[]; createdAt: string; model: FaceModel }

interface RawRow { id: number; drinker_id: number; embedding: string; created_at: string; model: FaceModel }

function parse(r: RawRow): FaceEmbeddingRow {
  return { id: r.id, drinkerId: r.drinker_id, embedding: JSON.parse(r.embedding), createdAt: r.created_at, model: r.model };
}

export function listFaceEmbeddings(db: Database.Database, model: FaceModel = DEFAULT_FACE_MODEL): FaceEmbeddingRow[] {
  return (db.prepare('SELECT * FROM face_embeddings WHERE model = ? ORDER BY id').all(model) as RawRow[]).map(parse);
}

export function insertFaceEmbedding(
  db: Database.Database, drinkerId: number, embedding: number[], model: FaceModel = DEFAULT_FACE_MODEL,
): FaceEmbeddingRow {
  return db.transaction(() => {
    const res = db.prepare(
      'INSERT INTO face_embeddings (drinker_id, embedding, created_at, model) VALUES (?, ?, ?, ?)',
    ).run(drinkerId, JSON.stringify(embedding), new Date().toISOString(), model);
    db.prepare(`DELETE FROM face_embeddings WHERE drinker_id = ? AND model = ? AND id NOT IN (
        SELECT id FROM face_embeddings WHERE drinker_id = ? AND model = ? ORDER BY id DESC LIMIT ?
      )`).run(drinkerId, model, drinkerId, model, MAX_EMBEDDINGS_PER_DRINKER);
    const row = db.prepare('SELECT * FROM face_embeddings WHERE id = ?').get(res.lastInsertRowid) as RawRow;
    return parse(row);
  })();
}

export function hasFaceEmbedding(db: Database.Database, drinkerId: number, model: FaceModel): boolean {
  return !!db.prepare('SELECT 1 FROM face_embeddings WHERE drinker_id = ? AND model = ? LIMIT 1').get(drinkerId, model);
}

export function deleteFaceEmbeddingsForDrinker(db: Database.Database, drinkerId: number): number {
  return db.prepare('DELETE FROM face_embeddings WHERE drinker_id = ?').run(drinkerId).changes;
}

export function countFaceEmbeddingsByDrinker(db: Database.Database): Map<number, number> {
  const rows = db.prepare('SELECT drinker_id, COUNT(*) AS n FROM face_embeddings GROUP BY drinker_id')
    .all() as Array<{ drinker_id: number; n: number }>;
  return new Map(rows.map((r) => [r.drinker_id, r.n]));
}
