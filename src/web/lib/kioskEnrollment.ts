import type { FaceModel } from '../../server/core/faceModels.js';
import type { KioskEnrollmentStatus, PhoneEnrollmentStatus } from '../../server/core/kioskEnrollment.js';
import type { User } from '../../server/db/users.js';
import { getDisplayToken } from './displayToken';
import { httpRequest } from './http';
import type { CameraStatus } from './kioskCamera';

export interface PhoneEnrollment {
  id: string;
  token: string;
  code: string;
}

const base = '/api/face-enrollment';
const kiosk = (wall: string) => `${base}/kiosk/${encodeURIComponent(wall)}`;

function phoneHeaders(token?: string) {
  return {
    'X-Kegwall-Enrollment': '1',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function kioskHeaders() {
  const token = getDisplayToken();
  return { 'X-Kegwall-Kiosk': '1', ...(token ? { 'X-Display-Token': token } : {}) };
}

export function startEnrollment(wall: string, body: { name?: string; linkAccount: boolean }) {
  return httpRequest<PhoneEnrollment>(`${base}/phone/${encodeURIComponent(wall)}`, {
    method: 'POST', headers: phoneHeaders(), body: JSON.stringify({ ...body, consent: true }),
    signal: AbortSignal.timeout(8_000),
  });
}

export function phoneEnrollment(session: PhoneEnrollment, method: 'GET' | 'DELETE' = 'GET') {
  return httpRequest<PhoneEnrollmentStatus>(`${base}/status/${session.id}`, {
    method, headers: phoneHeaders(session.token), signal: AbortSignal.timeout(5_000),
  });
}

export function claimEnrollmentAccount(session: PhoneEnrollment, username: string, password: string) {
  return httpRequest<null>(`${base}/account/${session.id}`, {
    method: 'POST', headers: phoneHeaders(session.token), body: JSON.stringify({ username, password }),
  });
}

export function enrollmentAccount(action: 'me' | 'login' | 'logout', body?: { username: string; password: string }) {
  return httpRequest<User>(`/api/auth/${action}`, {
    method: action === 'me' ? 'GET' : 'POST', body: body ? JSON.stringify(body) : undefined,
  });
}

export function deleteOwnFace() {
  return httpRequest<null>(`${base}/account/face`, { method: 'DELETE', headers: phoneHeaders() });
}

export function pendingKioskEnrollment(wall: string) {
  return httpRequest<{ available: boolean; committedId?: string; session: KioskEnrollmentStatus | null }>(kiosk(wall), {
    headers: kioskHeaders(), signal: AbortSignal.timeout(4_000),
  });
}

export function updateKioskEnrollment(
  wall: string, id: string, action: 'confirm' | 'commit' | 'cancel',
  body?: { code: string } | { model: FaceModel; embeddings: number[][] },
) {
  return httpRequest<{ committed?: boolean }>(`${kiosk(wall)}/${id}${action === 'cancel' ? '' : `/${action}`}`, {
    method: action === 'cancel' ? 'DELETE' : 'POST',
    headers: kioskHeaders(), body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8_000),
  });
}

export function reportKioskCamera(wall: string, status: (CameraStatus & { faceModel?: FaceModel; faceState?: string; faceBackend?: string }) | null) {
  return httpRequest<{ testRemainingMs: number; preview?: { id: string; remainingMs: number } }>(`${kiosk(wall)}/camera`, {
    method: 'POST', headers: kioskHeaders(), body: JSON.stringify({ status }),
    signal: AbortSignal.timeout(4_000),
  });
}

export function submitKioskCameraPreview(wall: string, id: string, frame: string) {
  return httpRequest<null>(`${kiosk(wall)}/preview/${id}`, {
    method: 'POST', body: JSON.stringify({ frame }), headers: kioskHeaders(),
    signal: AbortSignal.timeout(4000),
  });
}
