ALTER TABLE face_embeddings ADD COLUMN model TEXT NOT NULL DEFAULT 'faceres';
CREATE INDEX idx_face_embeddings_model_drinker ON face_embeddings(model, drinker_id);
