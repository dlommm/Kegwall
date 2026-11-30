import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app.js';
import { createDisplay, pairDisplay } from '../../src/server/db/displays.js';
import { createWall } from '../../src/server/routes/crud.js';

let app: FastifyInstance;
let dataDir: string;
let origin: string;
let displayToken: string;
const guestOrigin = 'https://kegwall-guest.example';
const model = 'mobilefacenet';

test.beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  dataDir = mkdtempSync(join(tmpdir(), 'kegwall-kiosk-browser-'));
  app = await buildApp({ dataDir, webDir: resolve('dist/web'), startSources: false });
  const wall = createWall(app.ctx.db, { slug: 'main', name: 'Kiosk',
    config: { kioskGuestOrigin: guestOrigin } });
  const display = createDisplay(app.ctx.db, { name: 'Monitor', wallId: wall.id });
  displayToken = pairDisplay(app.ctx.db, display.code)!.token;
  app.ctx.settings.set('faceSignIn', { enabled: true, threshold: 0.6, model });
  app.ctx.bus.emit('state_changed', { scope: 'walls', ts: new Date().toISOString() });
  origin = await app.listen({ port: 0, host: '127.0.0.1' });
});

test.afterAll(async () => {
  await app?.close();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test('a phone requests monitor capture and reports success after the confirmed kiosk commits', async ({ browser }) => {
  const monitor = await browser.newContext();
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await monitor.addInitScript((token) => localStorage.setItem('kegwall.displayToken', token), displayToken);
  await phone.addInitScript(() => {
    (window as any).cameraRequested = false;
    navigator.mediaDevices.getUserMedia = async () => {
      (window as any).cameraRequested = true;
      throw new Error('Monitor enrollment must never open the phone camera');
    };
  });
  // Emulate TLS termination for the phone, forwarding the HTTPS origin and method
  // to the real server. The monitor uses its own origin, socket and pairing identity.
  await phone.route(`${guestOrigin}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const response = await route.fetch({
      url: `${origin}${url.pathname}${url.search}`,
      headers: { ...req.headers(), host: url.host, 'x-forwarded-proto': 'https' },
    });
    await route.fulfill({ response });
  });

  try {
    const kioskPage = await monitor.newPage();
    const phonePage = await phone.newPage();
    await kioskPage.goto(`${origin}/kiosk/main`);
    await expect(kioskPage.getByTestId('kiosk-enrollment-qr').locator('a'))
      .toHaveAttribute('href', `${guestOrigin}/enroll?wall=main`, { timeout: 10_000 });
    await phonePage.goto(`${guestOrigin}/enroll?wall=main`);
    await phonePage.getByRole('textbox', { name: 'Your name' }).fill('New pourer');
    await phonePage.getByRole('checkbox').check();
    const created = phonePage.waitForResponse((response) => response.url().endsWith('/phone/main'));
    await phonePage.getByRole('button', { name: 'Use the Kegwall camera' }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const { id, code } = await response.json();
    await expect(phonePage.getByText(code, { exact: true })).toBeVisible();
    await phonePage.reload();
    await expect(phonePage.getByText(code, { exact: true })).toBeVisible();
    expect(await phonePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(phonePage.getByText('Face sign-in is ready.')).toHaveCount(0);
    await kioskPage.getByRole('textbox', { name: 'Confirmation code' }).fill(code);
    const confirmed = kioskPage.waitForResponse((result) => result.url().endsWith('/confirm'));
    await kioskPage.getByRole('button', { name: 'Start local camera' }).click();
    expect((await confirmed).status()).toBe(200);
    await expect(phonePage.getByText(/look at the kegwall camera/i)).toBeVisible();

    // Deterministic templates exercise the real commit and replay paths without
    // a camera image fixture. Capture quality is exercised on physical hardware.
    const embeddings = [1, 2, 3].map((offset) => Array.from({ length: 192 }, (_, i) => (i + offset) / 192));
    const result = await app.inject({
      url: `/api/face-enrollment/kiosk/main/${id}/commit`, method: 'POST',
      headers: { 'x-display-token': displayToken }, payload: { model, embeddings },
    });
    expect(result.statusCode).toBe(200);
    await expect(phonePage.getByText(/face sign-in is ready/i)).toBeVisible();
    await expect(kioskPage.getByText('Face templates saved')).toBeVisible();
    expect(await phonePage.evaluate(() => (window as any).cameraRequested)).toBe(false);
    expect((await app.inject({ url: '/api/public/pourers' })).json()).toHaveLength(1);
  } finally {
    await Promise.all([monitor.close(), phone.close()]);
  }
});

test('an admin can snapshot the paired kiosk and draw a saved ignore zone', async ({ browser, page }) => {
  const monitor = await browser.newContext();
  await monitor.addInitScript((token) => {
    localStorage.setItem('kegwall.displayToken', token);
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const context = canvas.getContext('2d')!;
      let tick = 0;
      function draw() {
        context.fillStyle = '#21252b';
        context.fillRect(0, 0, 320, 180);
        context.fillStyle = '#e29b60';
        context.fillRect(tick++ % 100, 40, 100, 81);
      }
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(10);
    };
  }, displayToken);
  try {
    const kiosk = await monitor.newPage();
    await kiosk.goto(`${origin}/kiosk/main`);
    const admin = await page.request.post(`${origin}/api/auth/setup`, { data: {
      username: 'operator', displayName: 'Operator', password: 'local-test-password',
    } });
    expect(admin.ok()).toBe(true);
    await page.goto(`${origin}/admin/presence`);
    await page.getByRole('button', { name: 'Preview & ignore zones' }).click({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Take snapshot' }).click();
    const image = page.getByRole('img', { name: 'Snapshot from the kiosk camera' });
    await expect(image).toBeVisible({ timeout: 15_000 });
    const bounds = (await image.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width * 0.1, bounds.y + bounds.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.7);
    await page.mouse.up();
    await expect(page.getByRole('group', { name: 'Ignore zone 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Save zones' }).click();
    await expect(image).toHaveCount(0);
    const updated = await (await page.request.get(`${origin}/api/public/wall/main`)).json();
    expect(updated.wall.config.displayPower.cameraMotionIgnoreZones).toEqual([
      { x: 10, y: 20, width: 40, height: 50 },
    ]);
  } finally {
    await monitor.close();
  }
});
