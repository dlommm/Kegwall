export const FACE_MODELS = ['faceres', 'mobilefacenet', 'faceres-deep'] as const;
export type FaceModel = typeof FACE_MODELS[number];
export const DEFAULT_FACE_MODEL: FaceModel = 'faceres';
