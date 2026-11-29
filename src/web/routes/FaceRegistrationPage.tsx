import { DEFAULT_FACE_MODEL } from '../../server/core/faceModels.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getFaces, registerFace, type FaceDirectory } from '../lib/api';
import { startFacePipeline } from '../lib/faceRecognition';
import { rememberPourer } from '../lib/pourerIdentity';
import { ThemeProvider } from '../themes/ThemeProvider';
import './face-registration.css';
import MonitorRegistration from './MonitorRegistration';

export default function FaceRegistrationPage() {
  const [params] = useSearchParams();
  const wall = params.get('wall');
  return wall && /^[a-zA-Z0-9_-]{1,100}$/.test(wall)
    ? <MonitorRegistration wall={wall} key={wall} />
    : <PhoneCameraRegistration />;
}

function PhoneCameraRegistration() {
  const [availability, setAvailability] = useState<'loading' | 'disabled' | 'ready' | 'error'>('loading');
  const [faces, setFaces] = useState<FaceDirectory>({ enabled: false });
  const model = faces.model ?? DEFAULT_FACE_MODEL;
  const [step, setStep] = useState<'name' | 'camera' | 'saving' | 'done'>('name');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [error, setError] = useState('');
  const preview = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let cancelled = false;
    void getFaces().then((result) => {
      if (cancelled) return;
      if (result.ok) setFaces(result.data);
      setAvailability(result.ok ? (result.data.enabled ? 'ready' : 'disabled') : 'error');
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (step !== 'camera' || !preview.current) return undefined;
    const controller = new AbortController();
    let stop: (() => void) | null = null;
    void startFacePipeline({
      preview: preview.current,
      model,
      onReady: () => setCameraReady(true),
      signal: controller.signal,
      maxRunMs: 15_000,
      onEmbedding: (embedding) => {
        setStep('saving');
        void registerFace(name.trim(), embedding, model).then((result) => {
          if (result.ok) {
            rememberPourer({ id: result.data.id, name: result.data.displayName });
            setStep('done');
          } else {
            setError(result.message);
            setStep('name');
          }
        });
      },
      onTimeout: () => {
        setError('We couldn’t capture one clear face. Face the camera in good lighting and try again.');
        setStep('name');
      },
    }).then((dispose) => {
      if (controller.signal.aborted) dispose?.();
      else if (dispose) stop = dispose;
      else {
        setError('Camera unavailable. Check camera permissions and try again.');
        setStep('name');
      }
    });
    return () => {
      controller.abort();
      stop?.();
    };
  }, [step, name, model]);

  const cameraAvailable = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  return (
    <ThemeProvider className="face-registration">
      <main className="face-registration__content">
        <h1 className="font-display">Face sign-in</h1>
        {availability === 'loading' && <p role="status">Checking availability…</p>}
        {availability === 'error' && <p role="alert">Couldn’t reach Kegwall. Reload to try again.</p>}
        {availability === 'disabled' && <p>Face sign-in is currently turned off.</p>}
        {availability === 'ready' && !cameraAvailable && <p>Open this page over HTTPS to use your phone’s camera.</p>}
        {availability === 'ready' && cameraAvailable && step === 'name' && (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || !consent) return;
            setError('');
            setCameraReady(false);
            setStep('camera');
          }}>
            <p>Create a new pourer profile so Kegwall can recognize you at the tap. Kegwall saves a numeric face template for matching.</p>
            <label>
              Your name
              <input name="pourer-name" value={name} onChange={(event) => setName(event.target.value)}
                autoComplete="nickname" enterKeyHint="go" maxLength={40} required />
            </label>
            <label className="face-registration__consent">
              <input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              I consent to capturing and storing my face template.
            </label>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={!name.trim() || !consent}>Use my camera</button>
          </form>
        )}
        {step === 'camera' && (
          <>
            <video ref={preview} autoPlay muted playsInline />
            <p role="status">{cameraReady ? 'Look straight at the camera.' : 'Starting the camera…'}</p>
            <button type="button" onClick={() => setStep('name')}>Cancel</button>
          </>
        )}
        {step === 'saving' && <p role="status">Saving your profile…</p>}
        {step === 'done' && <p role="status">You’re registered, {name.trim()}. Face the Kegwall camera while you pour.</p>}
        {step !== 'saving' && <Link to="/menu">View tap menu</Link>}
      </main>
    </ThemeProvider>
  );
}
