import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../../src/server/app.js';
import type { FastifyInstance } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let app: FastifyInstance;
let drinkerId: number;
beforeEach(async () => {
  app = await buildApp({ dataDir: mkdtempSync(join(tmpdir(), 'ktdash-')) });
  const res = await app.inject({ method: 'POST', url: '/api/public/pourers', payload: { name: 'Dave' } });
  drinkerId = res.json().id;
});
afterEach(async () => { await app.close(); });

const EMB = Array.from({ length: 64 }, (_, i) => i / 64);
// Orthogonal to EMB (nonzero only where EMB is zero) → cosine 0 → never matches.
const ORTHO = EMB.map((_, i) => (i === 0 ? 1 : 0));

function enable() { app.ctx.settings.set('faceSignIn', { enabled: true, threshold: 0.6, model: 'faceres' }); }
function arm(id: number) {
  return app.inject({ method: 'POST', url: '/api/public/tablet/arm', payload: { drinkerId: id } });
}
function enroll(id: number, embedding: number[] = EMB) {
  return app.inject({ method: 'POST', url: '/api/public/faces', payload: { drinkerId: id, embedding } });
}

describe('/api/public/faces', () => {
  it('GET reports only whether the feature is enabled — never the vectors', async () => {
    expect((await app.inject({ url: '/api/public/faces' })).json()).toEqual({ enabled: false, model: 'faceres' });
    enable();
    await arm(drinkerId);
    await enroll(drinkerId);
    const after = (await app.inject({ url: '/api/public/faces' })).json();
    expect(after).toEqual({ enabled: true, model: 'faceres' }); // no `faces`, no `threshold` — the corpus never leaves the server
  });

  it('enroll 403s while disabled', async () => {
    expect((await enroll(drinkerId)).statusCode).toBe(403);
  });

  it('enroll requires the drinker to be ARMED at the kiosk (anti-impersonation, anti-eviction)', async () => {
    enable();
    expect((await enroll(drinkerId)).statusCode).toBe(403); // not armed
    const other = (await app.inject({
      method: 'POST', url: '/api/public/pourers', payload: { name: 'Eve' },
    })).json().id;
    await arm(other);
    expect((await enroll(drinkerId)).statusCode).toBe(403); // armed as someone else

    const scopes: string[] = [];
    app.ctx.bus.on('state_changed', (e) => scopes.push(e.scope));
    await arm(drinkerId);
    expect((await enroll(drinkerId)).statusCode).toBe(201); // armed as the target
    expect(scopes).toContain('faces');
  });

  it('enroll 400s for a bad embedding (while armed)', async () => {
    enable();
    await arm(drinkerId);
    expect((await enroll(drinkerId, [1, 2])).statusCode).toBe(400);
  });

  it('GET /faces/enrolled/:id reports a boolean, never a vector', async () => {
    enable();
    expect((await app.inject({ url: `/api/public/faces/enrolled/${drinkerId}` })).json())
      .toEqual({ enrolled: false });
    await arm(drinkerId);
    await enroll(drinkerId);
    expect((await app.inject({ url: `/api/public/faces/enrolled/${drinkerId}` })).json())
      .toEqual({ enrolled: true });
  });

  it('POST /match runs server-side: matches a probe, returns only {drinkerId, score}, 403s while disabled', async () => {
    expect((await app.inject({
      method: 'POST', url: '/api/public/faces/match', payload: { embedding: EMB },
    })).statusCode).toBe(403);

    enable();
    await arm(drinkerId);
    await enroll(drinkerId);

    const hit = await app.inject({ method: 'POST', url: '/api/public/faces/match', payload: { embedding: EMB } });
    expect(hit.statusCode).toBe(200);
    expect(hit.json().match).toMatchObject({ drinkerId });
    expect(Object.keys(hit.json().match)).toEqual(['drinkerId', 'score']); // no embedding echoed back

    const miss = await app.inject({ method: 'POST', url: '/api/public/faces/match', payload: { embedding: ORTHO } });
    expect(miss.json().match).toBeNull();
  });

  it('registers a new phone profile and template together without arming the taps', async () => {
    const register = (embedding: number[]) => app.inject({
      method: 'POST', url: '/api/public/faces/register', payload: { name: 'New guest', embedding },
    });
    expect((await register(EMB)).statusCode).toBe(403);
    enable();
    expect((await register([1, 2])).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/public/pourers' })).json()).toHaveLength(1);
    const response = await register(EMB);
    expect(response.statusCode).toBe(201);
    const profile = response.json();
    expect(profile).toMatchObject({ displayName: 'New guest' });
    expect(profile.id).not.toBe(drinkerId);
    expect((await app.inject({ url: '/api/public/tablet/arm' })).json()).toEqual({ armed: false });
    expect((await app.inject({ url: `/api/public/faces/enrolled/${profile.id}` })).json()).toEqual({ enrolled: true });
  });

  it('uses only the active model and makes the original enrollment available again on switching back', async () => {
    enable();
    await arm(drinkerId);
    await enroll(drinkerId);
    const useModel = (model: 'faceres' | 'mobilefacenet') => {
      app.ctx.settings.set('faceSignIn', { enabled: true, threshold: 0.6, model });
    };
    const match = (model?: string) => app.inject({
      method: 'POST', url: '/api/public/faces/match', payload: { embedding: EMB, model },
    });
    const enrolled = async () => (await app.inject({ url: `/api/public/faces/enrolled/${drinkerId}` })).json();

    useModel('mobilefacenet');
    expect(await enrolled()).toEqual({ enrolled: false });
    expect((await match()).statusCode).toBe(409);
    expect((await enroll(drinkerId)).statusCode).toBe(409);
    expect((await match('mobilefacenet')).json().match).toBeNull();

    const sample = await app.inject({
      method: 'POST', url: '/api/public/faces',
      payload: { drinkerId, embedding: ORTHO, model: 'mobilefacenet' },
    });
    expect(sample.statusCode).toBe(201);
    expect(await enrolled()).toEqual({ enrolled: true });
    expect((await match('mobilefacenet')).json().match).toBeNull();

    useModel('faceres');
    expect(await enrolled()).toEqual({ enrolled: true });
    expect((await match()).json().match).toMatchObject({ drinkerId });
    expect((await match('mobilefacenet')).statusCode).toBe(409);
  });

  it('public DELETE requires armed + enabled (self-service at the kiosk)', async () => {
    enable();
    await arm(drinkerId);
    await enroll(drinkerId);
    expect((await app.inject({
      method: 'DELETE', url: `/api/public/faces/drinker/${drinkerId}`,
    })).json()).toEqual({ deleted: 1 });
  });

  it('admin DELETE /api/faces/drinker/:id is admin-gated and deletes anyone\'s data', async () => {
    enable();
    await arm(drinkerId);
    await enroll(drinkerId);
    await app.inject({ method: 'DELETE', url: '/api/public/tablet/arm' }); // disarm — admin isn't at the kiosk

    expect((await app.inject({ method: 'DELETE', url: `/api/faces/drinker/${drinkerId}` })).statusCode).toBe(401);

    const setup = await app.inject({
      method: 'POST', url: '/api/auth/setup',
      payload: { username: 'a', displayName: 'A', password: 'password1' },
    });
    const cookies = { session: setup.cookies.find((c: any) => c.name === 'session')!.value };
    const del = await app.inject({ method: 'DELETE', url: `/api/faces/drinker/${drinkerId}`, cookies });
    expect(del.statusCode).toBe(200);
    expect(del.json().deleted).toBe(1);
  });
});
