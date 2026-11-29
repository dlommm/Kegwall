import type { Config, Human } from '@vladmandic/human';
import { DEFAULT_FACE_MODEL, type FaceModel } from '../../server/core/faceModels.js';
/** Cosine similarity in [−1, 1]; 0 when either vector has zero norm (a degenerate
 * embedding must never accidentally "match" everything). */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0; let na = 0; let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]!; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export interface EnrolledFace { id: number; drinkerId: number; embedding: number[] }
export interface MatchCandidate { drinkerId: number; score: number }

/** Spec B3: multiple close candidates ⇒ stay silent rather than risk mis-attribution. */
export const AMBIGUITY_MARGIN = 0.05;

export function bestMatch(
  embedding: number[], enrolled: EnrolledFace[], threshold: number,
): MatchCandidate | null {
  let best: MatchCandidate | null = null;
  let bestOther = -Infinity; // best score among drinkers OTHER than the current winner
  const perDrinkerBest = new Map<number, number>();
  for (const f of enrolled) {
    const score = cosineSimilarity(embedding, f.embedding);
    const prev = perDrinkerBest.get(f.drinkerId);
    if (prev === undefined || score > prev) perDrinkerBest.set(f.drinkerId, score);
  }
  for (const [drinkerId, score] of perDrinkerBest) {
    if (!best || score > best.score) best = { drinkerId, score };
  }
  if (!best || best.score < threshold) return null;
  for (const [drinkerId, score] of perDrinkerBest) {
    if (drinkerId !== best.drinkerId && score > bestOther) bestOther = score;
  }
  if (bestOther > best.score - AMBIGUITY_MARGIN) return null;
  return best;
}


// Human caches graphs at module scope. Serialize model changes and inference so a
// graph cannot switch between capturing a probe and labeling it for the server.
let active: { model: FaceModel; human: Human } | undefined;
let modelQueue = Promise.resolve();

function withModel<T>(model: FaceModel, run: (human: Human) => T | Promise<T>): Promise<T> {
  const operation = modelQueue.then(async () => {
    if (active?.model !== model) {
      const { default: Human } = await import('@vladmandic/human');
      if (active) {
        for (const graph of Object.values(active.human.models.models)) graph?.dispose();
        active.human.reset();
        active = undefined;
      }
      const face: Config['face'] = {
        enabled: true,
        detector: { maxDetected: 2, rotation: false },
        mesh: { enabled: true },
        attention: { enabled: false },
        iris: { enabled: false },
        emotion: { enabled: false },
        antispoof: { enabled: false },
        liveness: { enabled: false },
        gear: { enabled: false },
        description: { enabled: model !== 'mobilefacenet', modelPath: `${model}.json`, skipFrames: 0 },
      };
      // Human supports the alternative in its runtime, but FaceConfig omits it.
      if (model === 'mobilefacenet') {
        Object.assign(face, { mobilefacenet: { enabled: true, modelPath: 'mobilefacenet.json', skipFrames: 0 } });
      }
      const descriptorName = model === 'mobilefacenet' ? 'mobilefacenet' : 'faceres';
      const load = async (backend: 'webgl' | 'cpu') => {
        const human = new Human({
          backend,
          modelBasePath: '/models/',
          filter: { enabled: false },
          face,
          body: { enabled: false },
          hand: { enabled: false },
          object: { enabled: false },
          gesture: { enabled: false },
          warmup: 'none',
        });
        try {
          if (!await human.tf.setBackend(backend)) throw new Error(`Face backend unavailable: ${backend}`);
          await human.load({ backend });
          const descriptor = human.models.models[descriptorName];
          if (!descriptor?.inputs.length || !human.models.models.blazeface?.inputs.length) {
            throw new Error('Face model could not be loaded');
          }
          return human;
        } catch (error) {
          for (const graph of Object.values(human.models.models)) graph?.dispose();
          human.reset();
          throw error;
        }
      };
      active = { model, human: await load('webgl').catch(() => load('cpu')) };
    }
    return run(active.human);
  });
  modelQueue = operation.then(() => {}, () => {});
  return operation;
}

export function loadHuman(model: FaceModel = DEFAULT_FACE_MODEL) {
  return withModel(model, (human) => ({
    backend: human.tf.getBackend(),
    detect: (video: HTMLVideoElement | HTMLCanvasElement) => withModel(model, (human) => human.detect(video)),
  }));
}

/** Runs one detect pass on `video` and returns an embedding only for a single face. `human` is untyped (`unknown`) because callers only
 * ever obtain it from `loadHuman`/`loadHumanFn` — this is the one place that trusts its
 * shape. */
const previewCanvases = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();

export async function computeEmbedding(
  human: unknown, video: HTMLVideoElement,
): Promise<number[] | null> {
  let input: HTMLVideoElement | HTMLCanvasElement = video;
  if (video.videoWidth > 640) {
    const canvas = previewCanvases.get(video) ?? document.createElement('canvas');
    previewCanvases.set(video, canvas);
    const height = Math.max(1, Math.round(video.videoHeight * 640 / video.videoWidth));
    if (canvas.width !== 640) canvas.width = 640;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (context) {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      input = canvas;
    }
  }
  const res = await (human as any).detect(input);
  const emb = res?.face?.length === 1 ? res.face[0].embedding : null;
  return Array.isArray(emb) && emb.length && emb.every(Number.isFinite) ? Array.from(emb) : null;
}

type FacePipelineAction = {
  /** Match against the server-side face directory. */
  matchEmbedding: (embedding: number[]) => Promise<MatchCandidate | null>;
  onCandidate: (candidate: MatchCandidate) => void;
  onEmbedding?: never;
} | {
  /** Capture a single embedding for a new profile. */
  onEmbedding: (embedding: number[]) => void;
  matchEmbedding?: never;
  onCandidate?: never;
};

export type FacePipelineOptions = FacePipelineAction & {
  model?: FaceModel;
  onTimeout?: () => void;
  maxRunMs?: number;
  preview?: HTMLVideoElement;
  onReady?: () => void;
  /** Ms between detect passes. */
  intervalMs?: number;
  /** Self-stop after this long without a single detected face. */
  noFaceStopMs?: number;
  /** Aborting before the pipeline finishes starting (camera acquisition and model load,
   * run concurrently) stops any camera stream that already came up, skips starting the
   * interval, and resolves `null` — the same "feature unavailable" contract a denied/
   * missing camera already has, since a caller that aborted mid-start no longer wants
   * the disposer it would otherwise get. */
  signal?: AbortSignal;
  /** Test seam — defaults to `navigator.mediaDevices.getUserMedia`. */
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  /** Test seam — defaults to `loadHuman`. */
  loadHumanFn?: () => Promise<unknown>;
  /** Test seam — defaults to `computeEmbedding`. */
  computeEmbeddingFn?: typeof computeEmbedding;
}

/**
 * Browser face sign-in pipeline (Plan B, motion-gated by callers the same way
 * `cameraMotion.ts`'s detector is): opens the camera at its available capture size, runs `@vladmandic/human`
 * detect+embed on it every `intervalMs`, and matches each embedding against
 * `getEnrolled()` via `bestMatch`. The first match above `threshold` fires `onCandidate`
 * exactly once and then self-stops — same disposer path a caller-initiated stop would
 * run — so a session never emits a second, possibly-different candidate. A pipeline that
 * never sees a face at all self-stops after `noFaceStopMs` so an errant "start" never
 * pins the camera open indefinitely.
 *
 * Resolves `null` — never rejects — when there's no camera or permission is denied,
 * mirroring `startCameraMotion`'s "feature simply isn't available" contract. Camera
 * acquisition and model load are independent, so they run concurrently (`Promise.all`)
 * rather than sequentially: the window during which a live camera stream exists but no
 * disposer has been handed back yet is `max(getUserMedia, loadHumanFn)`, not their sum.
 * `opts.signal` covers cancelling that window — an `abort` while either is still pending
 * stops the stream's tracks the instant it fires (via an `abort` listener, not only once
 * the pending await returns), skips starting the interval, and resolves `null`; an
 * already-aborted `signal` short-circuits before `getUserMedia` is even called. `stopped`
 * separately guards the one race this covers *after* a normal start: an in-flight
 * `computeEmbeddingFn` call resolving after the disposer already ran (via `noFaceStopMs`,
 * a match, `signal` abort, or a caller's own stop) — that tick's result is dropped
 * instead of touching state or firing a second `onCandidate`.
 */
export async function startFacePipeline(
  opts: FacePipelineOptions,
): Promise<(() => void) | null> {
  const {
    matchEmbedding,
    onCandidate,
    onEmbedding,
    onTimeout,
    maxRunMs,
    preview,
    onReady,
    model = DEFAULT_FACE_MODEL,
    intervalMs = 750,
    noFaceStopMs = 30_000,
    getUserMedia = (constraints: MediaStreamConstraints) => (
      navigator.mediaDevices.getUserMedia(constraints)
    ),
    loadHumanFn = () => loadHuman(model),
    computeEmbeddingFn = computeEmbedding,
    signal,
  } = opts;

  if (signal?.aborted) return null;

  // `liveStream` is populated the instant getUserMedia resolves — independent of
  // whether loadHumanFn has finished — so an abort that fires while the model is still
  // loading stops tracks right away via the listener below, rather than waiting for
  // both awaits to settle.
  let liveStream: MediaStream | undefined;
  const stopLiveStream = () => liveStream?.getTracks().forEach((track) => track.stop());
  signal?.addEventListener('abort', stopLiveStream, { once: true });

  let capture: Promise<MediaStream>;
  try {
    capture = getUserMedia({ video: true, audio: false });
  } catch (error) {
    capture = Promise.reject(error);
  }
  let abandoned = false;
  const getUserMediaPromise = capture.then((s) => {
    liveStream = s;
    if (abandoned || signal?.aborted) s.getTracks().forEach((track) => track.stop());
    return s;
  });
  const loadHumanPromise = Promise.resolve().then(loadHumanFn).then((h) => {
    if (signal?.aborted) stopLiveStream();
    return h;
  });

  let stream: MediaStream;
  let human: unknown;
  try {
    [stream, human] = await Promise.all([getUserMediaPromise, loadHumanPromise]);
  } catch {
    abandoned = true;
    signal?.removeEventListener('abort', stopLiveStream);
    // Whichever of the two rejected, don't leave the other's eventual settlement as a
    // dangling unhandled rejection, and release any stream that did come up.
    getUserMediaPromise.catch(() => {});
    loadHumanPromise.catch(() => {});
    stopLiveStream();
    return null;
  }

  signal?.removeEventListener('abort', stopLiveStream);
  if (signal?.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    return null;
  }

  const video = preview ?? document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  // Don't await — jsdom's play() stub never resolves in a test environment (and under
  // fake timers doesn't even return a Promise), and a real rejection (e.g. a track that
  // ends immediately) just means frames stay blank, same as cameraMotion.ts's identical
  // fire-and-forget play().
  video.play()?.catch(() => {});

  let stopped = false;
  let sinceLastFaceMs = 0;

  const dispose = () => {
    stopped = true;
    clearTimeout(deadline);
    clearInterval(intervalId);
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };

  function timeout() {
    dispose();
    onTimeout?.();
  }

  let detecting = false;
  const tick = () => {
    if (stopped || detecting || document.visibilityState === 'hidden') return;
    detecting = true;
    void computeEmbeddingFn(human, video).then(async (embedding) => {
      if (stopped) return; // disposed while this detect pass was in flight
      if (!embedding) {
        sinceLastFaceMs += intervalMs;
        if (sinceLastFaceMs >= noFaceStopMs) timeout();
        return;
      }
      sinceLastFaceMs = 0;
      if (onEmbedding) {
        dispose();
        onEmbedding(embedding);
        return;
      }
      const candidate = await matchEmbedding(embedding);
      if (stopped) return; // disposed while the server match was in flight
      if (candidate) {
        dispose();
        onCandidate(candidate);
      }
    }).catch(() => {}).finally(() => { detecting = false; });
  };

  const deadline = maxRunMs === undefined ? undefined : setTimeout(timeout, maxRunMs);
  const intervalId = setInterval(tick, intervalMs);
  onReady?.();

  return dispose;
}
