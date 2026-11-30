import { describe, it, expect, vi } from 'vitest';
import { diffFraction, motionMask, startCameraMotion } from '../../src/web/lib/cameraMotion.js';

describe('diffFraction', () => {
  it('is 0 for identical frames', () => {
    const a = new Uint8ClampedArray([10, 10, 10, 255, 200, 200, 200, 255]);
    expect(diffFraction(a, a)).toBe(0);
  });
  it('is 1 when every pixel moved past the luma delta', () => {
    const prev = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
    const curr = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
    expect(diffFraction(prev, curr)).toBe(1);
  });
  it('is 0.5 when half the pixels moved', () => {
    const prev = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
    const curr = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    expect(diffFraction(prev, curr)).toBe(0.5);
  });
});

describe('camera motion ignore zones', () => {
  it('ignores changes inside the zone and measures only the remaining pixels', () => {
    const prev = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
    const left = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    const right = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
    const ignored = motionMask(2, 1, [{ x: 0, y: 0, width: 50, height: 100 }]);
    expect(diffFraction(prev, left, ignored)).toBe(0);
    expect(diffFraction(prev, right, ignored)).toBe(1);
    expect(diffFraction(prev, right, motionMask(2, 1, [{ x: 0, y: 0, width: 100, height: 100 }]))).toBe(0);
  });
});

describe('startCameraMotion', () => {
  it('uses the configured threshold to ignore motion that would wake at the default', async () => {
    vi.useFakeTimers();
    const stops: (() => void)[] = [];
    try {
      const before = new Uint8ClampedArray(160 * 120 * 4);
      const after = before.slice();
      after.fill(255, 0, after.length / 10);
      let frame = before;
      let time = 1;
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
      vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(2);
      vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'get').mockImplementation(() => time);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage: vi.fn(), getImageData: () => ({ data: frame }),
      } as unknown as CanvasRenderingContext2D);
      const normal = vi.fn();
      const lowerSensitivity = vi.fn();
      const getUserMedia = async () => ({ getTracks: () => [] }) as unknown as MediaStream;
      stops.push((await startCameraMotion({ onMotion: normal, getUserMedia }))!);
      stops.push((await startCameraMotion({ onMotion: lowerSensitivity, thresholdPercent: 15, getUserMedia }))!);
      vi.advanceTimersByTime(500);
      frame = after;
      time++;
      vi.advanceTimersByTime(500);
      expect(normal).toHaveBeenCalledTimes(1);
      expect(lowerSensitivity).not.toHaveBeenCalled();
    } finally {
      for (const stop of stops) stop();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('resolves null when the camera is unavailable', async () => {
    const stop = await startCameraMotion({
      onMotion: () => {}, getUserMedia: () => Promise.reject(new Error('denied')),
    });
    expect(stop).toBeNull();
  });
});
