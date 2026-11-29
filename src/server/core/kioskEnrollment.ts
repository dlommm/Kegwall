import type { FaceModel } from './faceModels.js';

export const ENROLLMENT_SAMPLES = 3;
export const EMBEDDING_LENGTH: Record<FaceModel, number> = {
  faceres: 1024,
  mobilefacenet: 192,
  'faceres-deep': 1024,
};
export type EnrollmentPhase = 'awaiting' | 'capturing' | 'committed' | 'cancelled' | 'expired' | 'failed';
export interface PhoneEnrollmentStatus {
  phase: EnrollmentPhase;
  code?: string;
  profileId?: number;
  displayName?: string;
  accountAvailable?: boolean;
}
export interface KioskEnrollmentStatus {
  id: string;
  phase: 'awaiting' | 'capturing';
  model: FaceModel;
}
