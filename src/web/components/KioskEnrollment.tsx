import { useEffect, useRef, useState } from 'react';
import type { FaceResult, Result } from '@vladmandic/human';
import { EMBEDDING_LENGTH, ENROLLMENT_SAMPLES, type KioskEnrollmentStatus } from '../../server/core/kioskEnrollment.js';
import { cosineSimilarity, loadHuman } from '../lib/faceRecognition';
import { updateKioskEnrollment } from '../lib/kioskEnrollment';

const CAPTURE_LIMIT = 32_000;

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

function faceQuality(face: FaceResult, context: CanvasRenderingContext2D) {
  const [x, y, width, height] = face.box;
  const rotation = face.rotation?.angle;
  if (face.score < 0.6 || width < 64 || height < 64 || x < 1 || y < 1 ||
      x + width >= context.canvas.width || y + height >= context.canvas.height ||
      (rotation && (Math.abs(rotation.yaw) > 0.6 || Math.abs(rotation.pitch) > 0.6))) {
    return 'Center your face in the frame and move a little closer.';
  }
  const pixels = context.getImageData(x + width * 0.25, y + height * 0.25, width * 0.5, height * 0.5);
  let previous = 0;
  let brightness = 0;
  let contrast = 0;
  for (let i = 0; i < pixels.data.length; i += 4) {
    const luma = 0.299 * pixels.data[i]! + 0.587 * pixels.data[i + 1]! + 0.114 * pixels.data[i + 2]!;
    brightness += luma;
    if ((i / 4) % pixels.width > 0) contrast += Math.abs(luma - previous);
    previous = luma;
  }
  const count = pixels.data.length / 4;
  if (brightness / count < 42 || brightness / count > 220) return 'Move into even light and try again.';
  if (contrast / count < 1.1) return 'Hold still until your face is in focus.';
  return null;
}

export function KioskEnrollment({ wall, session, acquire, cameraReady, cameraError, onFinished }: {
  wall: string;
  session: KioskEnrollmentStatus;
  acquire: () => Promise<MediaStream>;
  cameraReady: boolean;
  cameraError?: string;
  onFinished: (success: boolean) => void;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [instruction, setInstruction] = useState('Starting the camera and face model…');
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const { id, phase, model } = session;

  useEffect(() => {
    if (phase === 'awaiting') codeInput.current?.focus();
  }, [phase]);

  useEffect(() => {
    const video = preview.current;
    if (phase !== 'capturing' || !video || !cameraReady) return;
    const controller = new AbortController();
    const { signal } = controller;
    const deadline = Date.now() + CAPTURE_LIMIT;
    let stream: MediaStream | undefined;
    const stop = () => {
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
    const timeout = setTimeout(() => {
      controller.abort();
      stop();
      setError('Capture timed out. Cancel and request a new session from your phone.');
    }, CAPTURE_LIMIT);

    async function collect(video: HTMLVideoElement) {
      let startupError = 'The kiosk camera could not start.';
      try {
        stream = await acquire();
        if (signal.aborted) { stop(); return; }
        video.srcObject = stream;
        await video.play();
        startupError = 'The face model could not load.';
        const human = await loadHuman(model) as { detect: (input: HTMLCanvasElement) => Promise<Result> };
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Could not process local camera frames');
        const embeddings: number[][] = [];
        let lastTime = -1;
        startupError = 'Face capture failed. Cancel and try again.';
        while (embeddings.length < ENROLLMENT_SAMPLES && Date.now() < deadline) {
          await wait(700, signal);
          if (!video.videoWidth || video.currentTime === lastTime) continue;
          lastTime = video.currentTime;
          canvas.width = Math.min(video.videoWidth, 640);
          canvas.height = Math.round(video.videoHeight * canvas.width / video.videoWidth);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const result = await human.detect(canvas);
          signal.throwIfAborted();
          const face = result.face.length === 1 ? result.face[0] : undefined;
          if (!face) {
            setInstruction(result.face.length > 1 ? 'Only one person should be in the frame.' : 'Look toward the camera.');
            continue;
          }
          const quality = faceQuality(face, ctx);
          const sample = face.embedding;
          if (quality || !sample || sample.length !== EMBEDDING_LENGTH[model] || !sample.every(Number.isFinite)) {
            setInstruction(quality ?? 'Hold still and look toward the camera.');
            continue;
          }
          if (embeddings.some((saved) => cosineSimilarity(saved, sample) < 0.45)) {
            setInstruction('Keep the same person in view for every sample.');
            continue;
          }
          if (embeddings.some((saved) => cosineSimilarity(saved, sample) > 0.9999)) {
            setInstruction('Turn your head slightly for the next sample.');
            continue;
          }
          embeddings.push(sample);
          setCount(embeddings.length);
          setInstruction('Turn your head slightly, then hold still.');
        }
        if (embeddings.length !== ENROLLMENT_SAMPLES) return;
        clearTimeout(timeout);
        setInstruction('Saving face templates…');
        stop();
        let result = await updateKioskEnrollment(wall, id, 'commit', { model, embeddings });
        // A lost response can follow a successful commit. The server accepts the retry once.
        if (!result.ok && result.status === 0 && !signal.aborted) {
          result = await updateKioskEnrollment(wall, id, 'commit', { model, embeddings });
        }
        if (signal.aborted) return;
        if (result.ok && result.data.committed) onFinished(true);
        else setError(result.ok ? 'Could not save the templates' : result.message);
      } catch {
        if (!signal.aborted) setError(startupError);
      } finally {
        clearTimeout(timeout);
        stop();
      }
    }

    void collect(video);
    return () => {
      controller.abort();
      clearTimeout(timeout);
      stop();
    };
  }, [acquire, cameraReady, id, model, phase, wall, onFinished]);

  return (
    <div className="wall-enrollment">
      <section role="dialog" aria-modal="true" aria-labelledby="wall-enrollment-title">
        <h1 id="wall-enrollment-title" className="font-display">Face sign-in</h1>
        {phase === 'awaiting' ? (
          <form onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError('');
            const result = await updateKioskEnrollment(wall, id, 'confirm', { code });
            if (!result.ok) setError(result.message);
            setBusy(false);
          }}>
            <label>Enter the six-digit code shown on your phone.
              <input ref={codeInput} inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
                autoComplete="off" aria-label="Confirmation code" required value={code}
                onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))} />
            </label>
            {navigator.maxTouchPoints > 0 && <div className="wall-enrollment__keypad" aria-label="Code keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((digit) => (
                <button type="button" key={digit} disabled={busy || code.length >= 6}
                  onClick={() => setCode((current) => (current + digit).slice(0, 6))}>{digit}</button>
              ))}
              <button type="button" disabled={busy || !code} onClick={() => setCode((current) => current.slice(0, -1))}>Delete</button>
            </div>}
            <button type="submit" disabled={busy || code.length !== 6}>Start local camera</button>
          </form>
        ) : (
          <>
            <video ref={preview} autoPlay muted playsInline aria-label="Local camera preview" />
            <p role="status">{instruction}</p>
            <progress value={count} max={ENROLLMENT_SAMPLES} aria-label="Face samples captured" />
          </>
        )}
        {(error || cameraError) && <p role="alert">{error || cameraError}</p>}
        <button type="button" disabled={busy} onClick={async () => {
          setBusy(true);
          const result = await updateKioskEnrollment(wall, id, 'cancel');
          if (result.ok || result.status === 404) onFinished(false);
          else setError(result.message);
          setBusy(false);
        }}>Cancel enrollment</button>
      </section>
    </div>
  );
}
