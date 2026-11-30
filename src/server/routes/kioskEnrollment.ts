import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createDrinker, getUser, claimDrinkerLogin } from '../db/users.js';
import { deleteFaceEmbeddingsForDrinker, insertFaceEmbedding } from '../db/faceEmbeddings.js';
import { requireRole } from './auth.js';
import { requireDisplayToken } from './displayAuth.js';
import { bearerToken, isNativeKiosk, tokensMatch } from './nativeAgentAuth.js';
import { getWallBySlug } from './crud.js';
import { cosineSimilarity } from '../core/faceMatch.js';
import { FACE_MODELS, type FaceModel } from '../core/faceModels.js';
import { parseWallConfig } from '../core/wallConfig.js';
import {
  EMBEDDING_LENGTH, ENROLLMENT_SAMPLES, type EnrollmentPhase, type PhoneEnrollmentStatus,
} from '../core/kioskEnrollment.js';

const SESSION_MS = 120_000;
const KIOSK_LEASE_MS = 12_000;
const CAPTURE_MS = 45_000;
const PREVIEW_MS = 20_000;
const MAX_PENDING_PREVIEWS = 8;
const MAX_PREVIEW_LENGTH = 64_000;
const RESULT_MS = 300_000;
const base = '/api/face-enrollment';
const wallSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const sessionSchema = z.object({ id: z.uuid() });
const wallParams = z.object({ wall: wallSchema });
const phoneCredential = /^[a-f0-9]{64}$/;

interface Enrollment {
  id: string;
  phone: string;
  kiosk: string;
  wall: string;
  phoneHost: string;
  code: string;
  model: FaceModel;
  phase: EnrollmentPhase;
  expiresAt: number;
  name?: string;
  existingId?: number;
  profileId?: number;
  badCodes: number;
}

function live(session: Enrollment) {
  return session.phase === 'awaiting' || session.phase === 'capturing';
}

// A browser must send a same-origin JSON request to the HTTPS guest origin. TLS
// proxies must overwrite X-Forwarded-Proto as they do for the existing login cookie.
async function securePhone(req: FastifyRequest, reply: FastifyReply) {
  reply.header('cache-control', 'no-store');
  if ((req.protocol !== 'https' && req.headers['x-forwarded-proto'] !== 'https') ||
      req.headers['x-kegwall-enrollment'] !== '1' ||
      (req.headers.origin && req.headers.origin !== `https://${req.headers.host}`)) {
    return reply.code(403).send({ error: 'Open enrollment on the configured HTTPS address' });
  }
}

export async function kioskEnrollmentRoutes(app: FastifyInstance) {
  const db = app.ctx.db;
  const sessions = new Map<string, Enrollment>();
  const byWall = new Map<string, Enrollment>();
  const kiosks = new Map<string, { key: string; until: number }>();
  const completed = new Map<string, { key: string; until: number; id: string }>();
  const cameraTests = new Map<string, number>();
  const cameraPreviews = new Map<string, { id: string; key: string; ownerId: number; expiresAt: number; frame?: string }>();
  const cameras = new Map<string, { wall: string; key: string; seenAt: number; provider: 'browser'; status: z.infer<typeof cameraStatus> }>();
  const cameraStatus = z.object({
    state: z.enum(['starting', 'streaming', 'recovering', 'blocked']),
    label: z.string().max(160).optional(),
    deviceId: z.string().max(256).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    fps: z.number().positive().max(1000).optional(),
    frameCount: z.number().int().nonnegative(),
    lastFrameAt: z.number().int().nonnegative().optional(),
    attempts: z.number().int().nonnegative(),
    error: z.string().max(160).optional(),
    faceModel: z.enum(FACE_MODELS).optional(),
    faceState: z.enum(['disabled', 'loading', 'ready', 'error']).optional(),
    faceBackend: z.string().max(30).optional(),
  }).nullable();

  function finish(session: Enrollment, phase: EnrollmentPhase) {
    session.phase = phase;
    session.expiresAt = Date.now() + RESULT_MS;
    session.name = undefined;
    if (phase === 'committed') completed.set(session.wall, { key: session.kiosk, until: Date.now() + 10_000, id: session.id });
    if (byWall.get(session.wall) === session) {
      byWall.delete(session.wall);
      app.ctx.presence.releaseHold(session.wall, session.id);
    }
  }

  function sweep() {
    const now = Date.now();
    for (const [wall, kiosk] of kiosks) if (kiosk.until <= now) kiosks.delete(wall);
    for (const [wall, result] of completed) if (result.until <= now) completed.delete(wall);
    for (const [wall, camera] of cameras) if (now - camera.seenAt > 25_000) cameras.delete(wall);
    for (const [wall, until] of cameraTests) if (until <= now) cameraTests.delete(wall);
    for (const [wall, preview] of cameraPreviews) if (preview.expiresAt <= now) cameraPreviews.delete(wall);
    const settings = app.ctx.settings.get('faceSignIn');
    for (const session of sessions.values()) {
      if (!live(session)) {
        if (session.expiresAt <= now) sessions.delete(session.id);
        continue;
      }
      const kiosk = kiosks.get(session.wall);
      if (session.expiresAt <= now || kiosk?.key !== session.kiosk || !getWallBySlug(db, session.wall) || !settings.enabled || session.model !== settings.model) {
        finish(session, 'expired');
      }
    }
  }

  const sweeper = setInterval(sweep, 2_000);
  sweeper.unref();
  app.addHook('onClose', () => clearInterval(sweeper));

  const displayAuth = requireDisplayToken(app);
  const kioskOptions = {
    preHandler: displayAuth,
    bodyLimit: 96_000,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  };
  const phoneOptions = {
    preHandler: securePhone,
    bodyLimit: 2048,
    config: { rateLimit: { max: 90, timeWindow: '1 minute' } },
  };

  function kioskKey(req: FastifyRequest, wall: string) {
    const pairing = req.headers['x-display-token'];
    if (req.display && typeof pairing === 'string' && req.display.wallId === getWallBySlug(db, wall)?.id) {
      return `paired:${req.display.id}:${pairing}`;
    }
    return getWallBySlug(db, wall) && isNativeKiosk(req, wall) ? 'native' : null;
  }
  function kioskSession(req: FastifyRequest, wall: string, id: string) {
    const key = kioskKey(req, wall);
    sweep();
    const session = sessions.get(id);
    return key && session?.wall === wall && session.kiosk === key ? session : undefined;
  }

  function phoneSession(req: FastifyRequest) {
    const { id } = sessionSchema.parse(req.params);
    const token = bearerToken(req);
    sweep();
    const session = sessions.get(id);
    return session && req.headers.host === session.phoneHost && token && phoneCredential.test(token) && tokensMatch(token, session.phone) &&
      (session.existingId === undefined || req.user?.id === session.existingId) ? session : undefined;
  }

  app.get(`${base}/kiosk/:wall`, kioskOptions, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const { wall } = wallParams.parse(req.params);
    const key = kioskKey(req, wall);
    if (!key) return reply.code(403).send({ error: 'Pair this kiosk to enable monitor capture' });
    sweep();
    const session = byWall.get(wall);
    const result = completed.get(wall);
    if (!session || session.kiosk === key) kiosks.set(wall, { key, until: Date.now() + KIOSK_LEASE_MS });
    return {
      available: true,
      committedId: result?.key === key ? result.id : undefined,
      session: session?.kiosk === key ? { id: session.id, phase: session.phase, model: session.model } : null,
    };
  });

  app.post(`${base}/kiosk/:wall/camera`, { ...kioskOptions, bodyLimit: 2048 }, async (req, reply) => {
    const { wall } = wallParams.parse(req.params);
    const key = kioskKey(req, wall);
    if (!key) return reply.code(403).send({ error: 'Unauthorized display' });
    const { status } = z.object({ status: cameraStatus }).parse(req.body);
    cameras.set(wall, { wall, key, status, provider: 'browser', seenAt: Date.now() });
    const deadline = cameraTests.get(wall) ?? 0;
    const preview = cameraPreviews.get(wall);
    return {
      testRemainingMs: Math.max(deadline - Date.now(), 0),
      preview: preview && preview.key === key && !preview.frame && preview.expiresAt > Date.now()
        ? { id: preview.id, remainingMs: preview.expiresAt - Date.now() } : undefined,
    };
  });

  app.get(`${base}/diagnostics`, { preHandler: requireRole('admin') }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    sweep();
    return [...cameras.values()].map(({ key: _key, ...camera }) => ({
      ...camera, testUntil: cameraTests.get(camera.wall),
      lastMotionAt: app.ctx.motion.statusOf(`camera:${camera.wall}`).lastTriggeredAt,
    }));
  });

  app.post(`${base}/diagnostics/:wall/test`, { preHandler: requireRole('admin'),
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { wall } = wallParams.parse(req.params);
    sweep();
    if (!cameras.has(wall)) return reply.code(409).send({ error: 'The kiosk is not reporting diagnostics' });
    if (!cameraTests.has(wall)) cameraTests.set(wall, Date.now() + 25_000);
    return { testUntil: cameraTests.get(wall) };
  });

  app.post(`${base}/diagnostics/:wall/preview`, {
    preHandler: requireRole('admin'),
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const { wall } = wallParams.parse(req.params);
    sweep();
    const camera = cameras.get(wall);
    if (!camera) return reply.code(409).send({ error: 'The kiosk is not reporting diagnostics' });
    if (byWall.has(wall)) return reply.code(409).send({ error: 'The kiosk camera is in use for enrollment' });
    if (!cameraPreviews.has(wall) && cameraPreviews.size >= MAX_PENDING_PREVIEWS) {
      return reply.code(429).send({ error: 'Camera preview is busy. Try again shortly.' });
    }
    const existing = cameraPreviews.get(wall);
    if (existing && existing.ownerId !== req.user!.id) {
      return reply.code(409).send({ error: 'Another administrator requested a preview for this wall' });
    }
    const id = randomUUID();
    cameraPreviews.set(wall, { id, key: camera.key, ownerId: req.user!.id, expiresAt: Date.now() + PREVIEW_MS });
    return { id };
  });

  const previewParams = wallParams.extend(sessionSchema.shape);
  app.post(`${base}/kiosk/:wall/preview/:id`, {
    ...kioskOptions, bodyLimit: MAX_PREVIEW_LENGTH + 1024,
  }, async (req, reply) => {
    const { wall, id } = previewParams.parse(req.params);
    const key = kioskKey(req, wall);
    const preview = cameraPreviews.get(wall);
    if (!key || !preview || preview.key !== key || preview.id !== id ||
        preview.expiresAt <= Date.now() || byWall.has(wall)) return reply.code(404).send();
    if (!preview.frame) {
      const { frame } = z.object({
        frame: z.string().max(MAX_PREVIEW_LENGTH).regex(/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/),
      }).parse(req.body);
      preview.frame = frame;
    }
    return reply.code(204).send();
  });

  app.get(`${base}/diagnostics/:wall/preview/:id`, { preHandler: requireRole('admin') }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const { wall, id } = previewParams.parse(req.params);
    const preview = cameraPreviews.get(wall);
    if (!preview || preview.id !== id || preview.ownerId !== req.user!.id ||
        preview.expiresAt <= Date.now()) {
      return reply.code(404).send({ error: 'No frame arrived. Check the kiosk camera and retry.' });
    }
    if (!preview.frame) return { frame: null };
    cameraPreviews.delete(wall);
    return { frame: preview.frame };
  });

  app.post(`${base}/phone/:wall`, {
    ...phoneOptions,
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    sweep();
    const { wall } = wallParams.parse(req.params);
    const body = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      linkAccount: z.boolean().default(false),
      consent: z.literal(true),
    }).parse(req.body);
    const kiosk = kiosks.get(wall);
    const cfg = app.ctx.settings.get('faceSignIn');
    const assigned = getWallBySlug(db, wall);
    if (!cfg.enabled || !kiosk || !assigned) {
      return reply.code(409).send({ error: 'The monitor is not available for face enrollment' });
    }
    const configuredOrigin = parseWallConfig(assigned.config).kioskGuestOrigin;
    if (configuredOrigin && new URL(configuredOrigin).host !== req.headers.host) {
      return reply.code(403).send({ error: 'Scan the QR code for the configured guest address' });
    }
    if (byWall.has(wall) || sessions.size >= 256) {
      return reply.code(409).send({ error: 'The monitor is busy. Try again shortly.' });
    }
    if (body.linkAccount ? !req.user?.isDrinker : !body.name) {
      return reply.code(400).send({ error: 'Enter a name or sign in to your pourer account' });
    }
    const session: Enrollment = {
      id: randomUUID(), phone: randomBytes(32).toString('hex'), kiosk: kiosk.key,
      wall, phoneHost: req.headers.host!, code: String(randomInt(0, 1_000_000)).padStart(6, '0'), model: cfg.model,
      phase: 'awaiting', expiresAt: Date.now() + SESSION_MS, badCodes: 0,
      name: body.linkAccount ? undefined : body.name,
      existingId: body.linkAccount ? req.user!.id : undefined,
    };
    if (!app.ctx.presence.holdActive(wall, session.id, SESSION_MS + CAPTURE_MS)) {
      return reply.code(409).send({ error: 'The monitor is unavailable' });
    }
    cameraPreviews.delete(wall);
    sessions.set(session.id, session);
    byWall.set(wall, session);
    return reply.code(201).send({ id: session.id, token: session.phone, code: session.code });
  });

  app.get(`${base}/status/:id`, phoneOptions, async (req, reply) => {
    const session = phoneSession(req);
    if (!session) return reply.code(404).send({ error: 'Enrollment is no longer available' });
    const profile = session.profileId === undefined ? null : getUser(db, session.profileId);
    const status: PhoneEnrollmentStatus = {
      phase: session.phase,
      code: session.phase === 'awaiting' ? session.code : undefined,
      profileId: profile?.id,
      displayName: profile?.displayName,
      accountAvailable: session.phase === 'committed' && session.existingId === undefined &&
        profile?.username === null,
    };
    return status;
  });

  app.delete(`${base}/status/:id`, phoneOptions, async (req, reply) => {
    const session = phoneSession(req);
    if (!session) return reply.code(404).send({ error: 'Enrollment is no longer available' });
    if (live(session)) finish(session, 'cancelled');
    return reply.code(204).send();
  });

  app.post(`${base}/account/:id`, {
    ...phoneOptions, config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const session = phoneSession(req);
    if (session?.phase !== 'committed' || session.existingId !== undefined || !session.profileId) {
      return reply.code(404).send({ error: 'This profile cannot be linked to a new login' });
    }
    const { username, password } = z.object({
      username: z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,40}$/),
      password: z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
    }).parse(req.body);
    if (!await claimDrinkerLogin(db, session.profileId, username, password,
      () => sessions.get(session.id) === session && session.expiresAt > Date.now())) {
      return reply.code(409).send({ error: 'Username unavailable, or this profile already has a login' });
    }
    return reply.code(204).send();
  });

  app.post(`${base}/kiosk/:wall/:id/confirm`, kioskOptions, async (req, reply) => {
    const { wall, id } = wallParams.extend(sessionSchema.shape).parse(req.params);
    const session = kioskSession(req, wall, id);
    if (session?.phase !== 'awaiting') return reply.code(409).send({ error: 'Enrollment expired' });
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    if (!tokensMatch(code, session.code)) {
      if (++session.badCodes >= 5) finish(session, 'failed');
      return reply.code(400).send({ error: 'The confirmation code did not match' });
    }
    session.phase = 'capturing';
    session.expiresAt = Date.now() + CAPTURE_MS;
    return { ok: true };
  });

  app.delete(`${base}/kiosk/:wall/:id`, kioskOptions, async (req, reply) => {
    const { wall, id } = wallParams.extend(sessionSchema.shape).parse(req.params);
    const session = kioskSession(req, wall, id);
    if (!session) return reply.code(404).send({ error: 'Enrollment expired' });
    if (live(session)) finish(session, 'cancelled');
    return reply.code(204).send();
  });

  app.post(`${base}/kiosk/:wall/:id/commit`, kioskOptions, async (req, reply) => {
    const { wall, id } = wallParams.extend(sessionSchema.shape).parse(req.params);
    const session = kioskSession(req, wall, id);
    if (session?.phase === 'committed') return { committed: true };
    if (session?.phase !== 'capturing') return reply.code(409).send({ error: 'Enrollment expired' });
    const { model, embeddings } = z.object({
      model: z.enum(FACE_MODELS),
      embeddings: z.array(z.array(z.number().min(-1e6).max(1e6)).max(2048)).length(ENROLLMENT_SAMPLES),
    }).parse(req.body);
    if (model !== session.model || embeddings.some((sample) =>
      sample.length !== EMBEDDING_LENGTH[model] || !Number.isFinite(Math.hypot(...sample)) ||
      Math.hypot(...sample) < 0.00001) ||
      embeddings.some((sample, index) => embeddings.slice(0, index)
        .some((other) => cosineSimilarity(other, sample) < 0.45)) ||
      new Set(embeddings.map((sample) => JSON.stringify(sample))).size !== ENROLLMENT_SAMPLES) {
      return reply.code(400).send({ error: 'Capture three distinct samples for the selected face model' });
    }
    const profile = db.transaction(() => {
      const user = session.existingId === undefined
        ? createDrinker(db, { displayName: session.name! })
        : getUser(db, session.existingId);
      if (!user?.isDrinker) return null;
      for (const embedding of embeddings) insertFaceEmbedding(db, user.id, embedding, model);
      return user;
    })();
    if (!profile) {
      finish(session, 'failed');
      return reply.code(409).send({ error: 'The requested pourer profile is unavailable' });
    }
    session.profileId = profile.id;
    finish(session, 'committed');
    app.ctx.bus.emit('state_changed', { scope: 'faces', ts: new Date().toISOString() });
    app.ctx.log.info('faces', 'Monitor face enrollment committed');
    return { committed: true };
  });

  app.delete(`${base}/account/face`, phoneOptions, async (req, reply) => {
    if (!req.user?.isDrinker) return reply.code(401).send({ error: 'Sign in to delete your face data' });
    for (const session of sessions.values()) {
      if (session.existingId === req.user.id && live(session)) finish(session, 'cancelled');
    }
    const deleted = deleteFaceEmbeddingsForDrinker(db, req.user.id);
    if (deleted) app.ctx.bus.emit('state_changed', { scope: 'faces', ts: new Date().toISOString() });
    app.ctx.log.info('faces', 'Face enrollment deleted by the signed-in pourer');
    return reply.code(204).send();
  });
}
