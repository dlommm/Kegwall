export interface CameraStatus {
  state: 'starting' | 'streaming' | 'recovering' | 'blocked';
  label?: string;
  deviceId?: string;
  width?: number;
  height?: number;
  fps?: number;
  frameCount: number;
  lastFrameAt?: number;
  attempts: number;
  error?: string;
}

const FRAME_TIMEOUT = 8_000;

function stop(stream: MediaStream | undefined) {
  stream?.getTracks().forEach((track) => track.stop());
}

// getUserMedia cannot be cancelled while the browser is deciding permission.
let captureQueue = Promise.resolve();
function acquire(media: MediaDevices, constraint: boolean | MediaTrackConstraints, signal: AbortSignal) {
  const capture = captureQueue.then(async () => {
    signal.throwIfAborted();
    const stream = await media.getUserMedia({ video: constraint, audio: false });
    if (signal.aborted) stop(stream);
    signal.throwIfAborted();
    return stream;
  });
  captureQueue = capture.then(() => {}, () => {});
  return capture;
}

function attach(stream: MediaStream) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  return video;
}

function hasFrame(video: HTMLVideoElement) {
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
}

function firstFrame(video: HTMLVideoElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = performance.now() + FRAME_TIMEOUT;
    const finish = (error?: Error) => {
      clearInterval(timer);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish(new DOMException('Camera stopped', 'AbortError'));
    const timer = setInterval(() => {
      if (hasFrame(video) && video.currentTime > 0) finish();
      else if (performance.now() >= deadline) finish(new Error('No camera frames received'));
    }, 200);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    else void video.play().catch(finish);
  });
}

function captureCandidates(devices: MediaDeviceInfo[], preferred?: string): MediaTrackConstraints[] {
  return devices.filter((device) => device.kind === 'videoinput' && device.deviceId
    && !/metadata|infrared|\bir camera\b/i.test(device.label))
    .sort((a, b) => Number(b.deviceId === preferred) - Number(a.deviceId === preferred))
    .slice(0, 4)
    .map(({ deviceId }) => ({ deviceId: { exact: deviceId } }));
}

/** One capture owner per kiosk. Consumers get clones and own their own track cleanup. */
export class KioskCamera {
  private controller: AbortController | undefined;
  private pending: Promise<MediaStream> | undefined;
  private stream: MediaStream | undefined;
  private video: HTMLVideoElement | undefined;
  private monitor: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private failures = 0;
  private status: CameraStatus = { state: 'starting', frameCount: 0, attempts: 0 };

  constructor(private publish: (status: CameraStatus) => void, private preferred?: string) {}

  start() {
    this.running = true;
    navigator.mediaDevices?.addEventListener?.('devicechange', this.deviceChanged);
    void this.ensureCapture().catch(() => {});
  }

  snapshot(): string | null {
    const video = this.video;
    if (!video || !hasFrame(video)) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = Math.max(1, Math.round(320 * video.videoHeight / video.videoWidth));
    if (canvas.height > 320) {
      canvas.width = Math.max(1, Math.round(320 * video.videoWidth / video.videoHeight));
      canvas.height = 320;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const frame = canvas.toDataURL('image/jpeg', 0.6);
      return frame.startsWith('data:image/jpeg;base64,') ? frame : null;
    } catch {
      return null;
    }
  }

  async clone(): Promise<MediaStream> {
    if (!this.running) throw new Error('Camera is stopped');
    const stream = await this.ensureCapture();
    if (!this.running || this.stream !== stream) throw new Error('Camera was released');
    return stream.clone();
  }

  close() {
    this.running = false;
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.deviceChanged);
    this.controller?.abort();
    clearTimeout(this.retry);
    this.release();
  }

  private update(status: Partial<CameraStatus>) {
    this.status = { ...this.status, ...status };
    if (this.running) this.publish(this.status);
  }

  private release() {
    clearInterval(this.monitor);
    if (this.video) this.video.srcObject = null;
    stop(this.stream);
    this.video = undefined;
    this.stream = undefined;
  }

  private deviceChanged = () => {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.failures = 0;
    if (this.status.state === 'blocked') this.update({ state: 'starting' });
    if (this.running) void this.ensureCapture().catch(() => {});
  };

  private ensureCapture(): Promise<MediaStream> {
    if (this.stream) return Promise.resolve(this.stream);
    if (this.pending) return this.pending;
    if (this.retry || this.status.state === 'blocked') {
      return Promise.reject(new Error('Camera is waiting to recover'));
    }
    const controller = new AbortController();
    this.controller = controller;
    this.pending = this.open(controller.signal).catch((error: unknown) => {
      if (this.running) {
        const name = error instanceof DOMException ? error.name : '';
        const message = error instanceof Error ? error.message : 'Camera unavailable';
        if (name === 'NotAllowedError' || name === 'SecurityError' || !navigator.mediaDevices) {
          this.update({ state: 'blocked', error: message.slice(0, 160) });
        } else {
          this.recover(message);
        }
      }
      throw error;
    }).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async open(signal: AbortSignal) {
    this.update({ state: 'starting', error: undefined, attempts: this.status.attempts + 1 });
    const media = navigator.mediaDevices;
    if (!media) throw new Error('Camera API unavailable');
    const devices = await media.enumerateDevices().catch(() => []);
    const ranked = captureCandidates(devices, this.preferred);
    const preferred = ranked.find((candidate) => candidate.deviceId &&
      typeof candidate.deviceId === 'object' && 'exact' in candidate.deviceId &&
      candidate.deviceId.exact === this.preferred);
    const candidates: (boolean | MediaTrackConstraints)[] = [
      ...(preferred ? [preferred] : []), true, ...ranked.filter((candidate) => candidate !== preferred),
      { width: { max: 1280 }, height: { max: 720 } },
      { width: { max: 640 }, height: { max: 480 } },
      { width: { max: 320 }, height: { max: 240 } },
    ];
    let failure: unknown;
    let refreshedDevices = false;
    for (let index = 0; index < candidates.length; index++) {
      const videoConstraint = candidates[index]!;
      signal.throwIfAborted();
      let stream: MediaStream | undefined;
      let video: HTMLVideoElement | undefined;
      try {
        const waitForCamera = setTimeout(() => this.update({
          state: 'starting', error: 'Waiting for camera permission or a device response',
        }), 10_000);
        try {
          stream = await acquire(media, videoConstraint, signal);
        } finally {
          clearTimeout(waitForCamera);
        }
        signal.throwIfAborted();
        const track = stream.getVideoTracks()[0];
        if (!track || /metadata|infrared|\bir camera\b/i.test(track.label)) {
          if (!refreshedDevices) {
            refreshedDevices = true;
            const visibleDevices = await media.enumerateDevices().catch(() => []);
            candidates.splice(index + 1, 0, ...captureCandidates(visibleDevices));
          }
          throw new Error('Camera is not a usable color capture device');
        }
        video = attach(stream);
        await firstFrame(video, signal);
        signal.throwIfAborted();
        this.stream = stream;
        this.video = video;
        this.watch(track, video);
        return stream;
      } catch (error) {
        if (video) video.srcObject = null;
        stop(stream);
        if (error instanceof DOMException && ['NotAllowedError', 'SecurityError', 'NotFoundError'].includes(error.name)) {
          // An exact device can disappear between enumeration and opening.
          if (error.name !== 'NotFoundError' || videoConstraint === true) throw error;
        }
        failure = error;
      }
    }
    throw failure ?? new Error('No usable camera');
  }

  private watch(track: MediaStreamTrack, video: HTMLVideoElement) {
    let time = video.currentTime;
    let lastFrame = performance.now();
    const settings = track.getSettings?.() ?? {};
    this.update({
      state: 'streaming', label: track.label.slice(0, 160), deviceId: settings.deviceId, width: video.videoWidth, height: video.videoHeight,
      fps: settings.frameRate, error: undefined, lastFrameAt: Date.now(),
      frameCount: this.status.frameCount + 1,
    });
    this.monitor = setInterval(() => {
      if (!track.muted && hasFrame(video) && video.currentTime !== time) {
        time = video.currentTime;
        lastFrame = performance.now();
        this.failures = 0;
        this.update({ frameCount: this.status.frameCount + 1, lastFrameAt: Date.now() });
      } else if (track.readyState === 'ended' || performance.now() - lastFrame >= FRAME_TIMEOUT) {
        this.release();
        this.recover('Camera frames stopped');
      }
    }, 500);
  }

  private recover(error: string) {
    this.update({ state: 'recovering', error: error.slice(0, 160) });
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.failures++, 5));
    this.retry = setTimeout(() => {
      this.retry = undefined;
      if (this.running) void this.ensureCapture().catch(() => {});
    }, delay);
  }
}
