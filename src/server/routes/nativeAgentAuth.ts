import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

const configSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  wall: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  port: z.number().int().min(1).max(65535),
  route: z.enum(['kiosk', 'wall']),
});

export function isDirectLoopback(req: FastifyRequest) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.raw.socket.remoteAddress ?? '')
    && !Object.keys(req.headers).some((key) => key === 'forwarded' || key.startsWith('x-forwarded-'));
}

export function readNativeAgentConfig() {
  if (process.env.KEGWALL_INSTALL !== 'native') return null;
  try {
    return configSchema.parse(JSON.parse(readFileSync('/etc/kegwall/native-agent.json', 'utf8')));
  } catch {
    return null;
  }
}

export function bearerToken(req: FastifyRequest) {
  return req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
}

export function tokensMatch(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

export function authenticateNativeAgent(req: FastifyRequest, wall: string) {
  const token = bearerToken(req);
  if (!token || !isDirectLoopback(req)) return false;
  const config = readNativeAgentConfig();
  return !!config && config.wall === wall && tokensMatch(token, config.token);
}

export function isNativeKiosk(req: FastifyRequest, wall: string) {
  if (!isDirectLoopback(req) || req.headers['x-kegwall-kiosk'] !== '1') return false;
  const config = readNativeAgentConfig();
  return config?.route === 'kiosk' && config.wall === wall &&
    req.headers.host === (config.port === 80 ? 'localhost' : `localhost:${config.port}`);
}
