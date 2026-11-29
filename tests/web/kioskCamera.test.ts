import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KioskCamera, type CameraStatus } from '../../src/web/lib/kioskCamera';

let manager: KioskCamera;
let status: CameraStatus[];
let frameTime: number;
let stop: ReturnType<typeof vi.fn>;
let getUserMedia: ReturnType<typeof vi.fn>;
let originalMedia: PropertyDescriptor | undefined;
let track: { label: string; muted: boolean; readyState: string; stop: typeof stop; getSettings: () => { frameRate: number } };
let stream: MediaStream;

beforeEach(() => {
  vi.useFakeTimers();
  status = [];
  frameTime = 0;
  stop = vi.fn();
  track = { label: 'Color camera', muted: false, readyState: 'live', stop, getSettings: () => ({ frameRate: 30 }) };
  stream = { getTracks: () => [track], getVideoTracks: () => [track], clone: vi.fn(() => ({ shared: true })) } as unknown as MediaStream;
  getUserMedia = vi.fn().mockResolvedValue(stream);
  originalMedia = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { enumerateDevices: vi.fn().mockResolvedValue([]), getUserMedia },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(2);
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(720);
  vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'get').mockImplementation(() => frameTime);
  manager = new KioskCamera((value) => status.push(value));
});

afterEach(() => {
  manager.close();
  if (originalMedia) Object.defineProperty(navigator, 'mediaDevices', originalMedia);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('kiosk camera manager', () => {
  it('validates advancing frames and clones a shared unconstrained video stream', async () => {
    manager.start();
    await vi.advanceTimersByTimeAsync(201);
    expect(status.at(-1)?.state).toBe('starting');
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: false });
    const clone = manager.clone();
    frameTime = 1;
    await vi.advanceTimersByTimeAsync(200);
    expect(await clone).toEqual({ shared: true });
    expect(status.at(-1)).toMatchObject({ state: 'streaming', width: 1280, height: 720, fps: 30, frameCount: 1 });
    frameTime = 2;
    await vi.advanceTimersByTimeAsync(500);
    expect(status.at(-1)?.frameCount).toBe(2);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('releases a dead track and reopens once after a bounded delay', async () => {
    manager.start();
    frameTime = 1;
    await vi.advanceTimersByTimeAsync(200);
    track.readyState = 'ended';
    await vi.advanceTimersByTimeAsync(500);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(status.at(-1)?.state).toBe('recovering');
    await vi.advanceTimersByTimeAsync(999);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    track.readyState = 'live';
    frameTime = 2;
    await vi.advanceTimersByTimeAsync(201);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(status.at(-1)?.state).toBe('streaming');
  });

  it('stops a late stream after camera disable and does not retry denied permissions', async () => {
    let resolve!: (value: MediaStream) => void;
    getUserMedia.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    manager.start();
    await vi.advanceTimersByTimeAsync(0);
    manager.close();
    resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    expect(stop).toHaveBeenCalledTimes(1);
    getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    manager = new KioskCamera((value) => status.push(value));
    manager.start();
    await vi.advanceTimersByTimeAsync(35_000);
    expect(status.at(-1)?.state).toBe('blocked');
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });
});
