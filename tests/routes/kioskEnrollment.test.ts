import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app.js';
import { createDisplay, pairDisplay } from '../../src/server/db/displays.js';
import { createWall } from '../../src/server/routes/crud.js';
import { listFaceEmbeddings } from '../../src/server/db/faceEmbeddings.js';

let app: FastifyInstance;
let dataDir: string;
let kiosk: { 'x-display-token': string };
let other: { 'x-display-token': string };
const base = '/api/face-enrollment';
const phone = { 'x-kegwall-enrollment': '1', 'x-forwarded-proto': 'https' };
const model = 'mobilefacenet' as const;
const embeddings = [1, 2, 3].map((offset) => Array.from({ length: 192 }, (_, i) => (i + offset) / 192));

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'ktdash-enrollment-'));
  app = await buildApp({ dataDir });
  const wall = createWall(app.ctx.db, { slug: 'main', name: 'Main' });
  const patio = createWall(app.ctx.db, { slug: 'patio', name: 'Patio' });
  const display = createDisplay(app.ctx.db, { name: 'Kiosk', wallId: wall.id });
  const another = createDisplay(app.ctx.db, { name: 'Other', wallId: patio.id });
  kiosk = { 'x-display-token': pairDisplay(app.ctx.db, display.code)!.token };
  other = { 'x-display-token': pairDisplay(app.ctx.db, another.code)!.token };
  app.ctx.settings.set('faceSignIn', { enabled: true, threshold: 0.6, model });
  app.ctx.bus.emit('state_changed', { scope: 'walls', ts: new Date().toISOString() });
});
afterEach(async () => { await app.close(); });

async function start(name = 'Same name') {
  await app.inject({ url: `${base}/kiosk/main`, headers: kiosk });
  return app.inject({
    method: 'POST', url: `${base}/phone/main`, headers: phone, payload: { name, consent: true },
  });
}

describe('monitor face enrollment', () => {
  it('binds confirmation and commit to the paired wall, and creates one profile transactionally', async () => {
    app.ctx.presence.setState('main', 'off');
    const created = await start();
    expect(created.statusCode).toBe(201);
    expect(created.headers['cache-control']).toBe('no-store');
    expect(app.ctx.presence.stateOf('main')).toBe('active');
    app.ctx.presence.setState('main', 'off');
    expect(app.ctx.presence.stateOf('main')).toBe('active');
    const { id, code, token } = created.json();
    expect((await start()).statusCode).toBe(409);
    const path = `${base}/kiosk/main/${id}`;
    const poll = await app.inject({ url: `${base}/kiosk/main`, headers: kiosk });
    expect(poll.json()).toEqual({ available: true, session: { id, phase: 'awaiting', model } });
    expect((await app.inject({ url: `${base}/status/${id}`, headers: phone })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `${path}/confirm`, headers: other,
      payload: { code } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: `${path}/commit`, headers: kiosk,
      payload: { model, embeddings } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: `${path}/confirm`, headers: kiosk,
      payload: { code } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `${path}/commit`, headers: kiosk,
      payload: { model, embeddings: [embeddings[0], embeddings[0], embeddings[0]] } })).statusCode).toBe(400);
    const commit = () => app.inject({ method: 'POST', url: `${path}/commit`, headers: kiosk,
      payload: { model, embeddings } });
    expect((await commit()).json()).toEqual({ committed: true });
    expect((await commit()).json()).toEqual({ committed: true });

    const headers = { ...phone, authorization: `Bearer ${token}` };
    const result = await app.inject({ url: `${base}/status/${id}`, headers });
    expect(result.json()).toMatchObject({ phase: 'committed', accountAvailable: true });
    const profileId = result.json().profileId;
    expect(listFaceEmbeddings(app.ctx.db, model)).toHaveLength(3);
    expect((await app.inject({ url: '/api/public/pourers' })).json()).toHaveLength(1);
    const login = { username: 'guest.one', password: 'long-enough-password' };
    const claim = () => app.inject({ method: 'POST', url: `${base}/account/${id}`, headers, payload: login });
    expect((await claim()).statusCode).toBe(204);
    expect((await claim()).statusCode).toBe(409);
    expect((await app.inject({ url: '/api/auth/needs-setup' })).json()).toEqual({ needsSetup: true });
    const signedIn = await app.inject({ method: 'POST', url: '/api/auth/login', payload: login });
    expect(signedIn.json()).toMatchObject({ id: profileId, role: null });
    const cookies = { session: signedIn.cookies[0]!.value };
    expect((await app.inject({ url: '/api/walls', cookies })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `${base}/account/face`, headers: phone, cookies })).statusCode).toBe(204);
    expect(listFaceEmbeddings(app.ctx.db, model)).toHaveLength(0);
  });

  it('rejects unpaired kiosks and cross-origin or insecure phone writes', async () => {
    expect((await app.inject({ url: `${base}/kiosk/main` })).statusCode).toBe(403);
    expect((await app.inject({ url: `${base}/kiosk/main`, headers: other })).statusCode).toBe(403);
    const request = { method: 'POST' as const, url: `${base}/phone/main`, payload: { name: 'Guest', consent: true } };
    expect((await app.inject(request)).statusCode).toBe(403);
    expect((await app.inject({ ...request, headers: { ...phone, origin: 'https://other.example' } })).statusCode).toBe(403);
    expect((await app.inject({ ...request, headers: phone })).statusCode).toBe(409);
  });

  it('releases the wall after cancellation, invalidates on model change and rejects sessions after restart', async () => {
    const original = (await start()).json();
    const headers = { ...phone, authorization: `Bearer ${original.token}` };
    expect((await app.inject({ method: 'DELETE', url: `${base}/status/${original.id}`, headers })).statusCode).toBe(204);
    app.ctx.presence.setState('main', 'off');
    expect(app.ctx.presence.stateOf('main')).toBe('off');
    const next = (await start()).json();
    app.ctx.settings.set('faceSignIn', { enabled: true, threshold: 0.6, model: 'faceres' });
    expect((await app.inject({
      url: `${base}/status/${next.id}`, headers: { ...phone, authorization: `Bearer ${next.token}` },
    })).json()).toEqual({ phase: 'expired', accountAvailable: false });
    const pending = (await start()).json();
    await app.close();
    app = await buildApp({ dataDir });
    expect((await app.inject({
      url: `${base}/status/${pending.id}`, headers: { ...phone, authorization: `Bearer ${pending.token}` },
    })).statusCode).toBe(404);
    expect(listFaceEmbeddings(app.ctx.db, model)).toHaveLength(0);
  });
});
