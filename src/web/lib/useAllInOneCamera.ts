import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_FACE_MODEL } from '../../server/core/faceModels.js';
import type { WallConfig } from '../../server/core/wallConfig.js';
import type { TapState } from '../../server/core/state.js';
import { getFaces, matchLivePour, type FaceDirectory } from './api';
import { startCameraMotion } from './cameraMotion';
import { loadHuman, startFacePipeline } from './faceRecognition';
import { KioskCamera, type CameraStatus } from './kioskCamera';
import { usePolledFetch } from './usePolledFetch';

export function useAllInOneCamera(
  enabled: boolean,
  displayPower: WallConfig['displayPower'] | undefined,
  taps: TapState[],
  wake: (source?: 'touch' | 'camera') => void,
  faceVersion: number,
  enrollment?: 'awaiting' | 'capturing',
  preferredDevice?: string,
  testing = false,
  previewing = false,
) {
  const cameraMotion = displayPower?.cameraMotion;
  const thresholdPercent = displayPower?.cameraMotionThresholdPercent;
  const ignoreZones = displayPower?.cameraMotionIgnoreZones;
  const [faceStatus, setFaceStatus] = useState<{
    state: 'disabled' | 'loading' | 'ready' | 'error'; backend?: string
  }>({ state: 'disabled' });
  const [faces, setFaces] = useState<FaceDirectory>({ enabled: false });
  const faceEnabled = faces.enabled;
  const model = faces.model ?? DEFAULT_FACE_MODEL;
  const camera = useRef<KioskCamera | null>(null);
  const [status, setStatus] = useState<CameraStatus | null>(null);
  const pouring = taps.filter((tap) => tap.pouring);
  const activePour = pouring.length === 1 ? pouring[0] : undefined;
  const tapId = activePour?.tapId;
  const livePourId = activePour?.livePourId;
  const needsCamera = enabled && (previewing || testing || cameraMotion || (faceEnabled && !!livePourId) || enrollment === 'capturing');
  useEffect(() => {
    if (!needsCamera) {
      setStatus(null);
      return;
    }
    const current = new KioskCamera(setStatus, preferredDevice);
    camera.current = current;
    current.start();
    return () => {
      camera.current = null;
      current.close();
    };
  }, [needsCamera, preferredDevice]);

  const getUserMedia = useCallback(() => {
    return camera.current?.clone() ?? Promise.reject(new Error('Camera is not enabled'));
  }, []);
  const streaming = status?.state === 'streaming';
  const lastWake = useRef(0);
  usePolledFetch((cancelled) => {
    void getFaces().then((result) => {
      if (!cancelled() && result.ok) setFaces(result.data);
    });
  }, { enabled, intervalMs: 30_000, restartKey: faceVersion });

  useEffect(() => {
    if (!enabled || (!cameraMotion && !testing) || !streaming) return undefined;
    let disposed = false;
    let stop: (() => void) | null = null;
    void startCameraMotion({
      runWhenHidden: true,
      thresholdPercent,
      ignoreZones,
      getUserMedia,
      onMotion: () => {
        if (disposed || Date.now() - lastWake.current < 5000) return;
        lastWake.current = Date.now();
        wake('camera');
      },
    }).then((cleanup) => {
      if (disposed) cleanup?.();
      else stop = cleanup;
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [enabled, cameraMotion, testing, wake, streaming, getUserMedia, thresholdPercent, ignoreZones]);

  // Load the local model before the first pour, since brief pours can finish in seconds.
  useEffect(() => {
    let current = true;
    if (!enabled || !faceEnabled) setFaceStatus({ state: 'disabled' });
    else {
      setFaceStatus({ state: 'loading' });
      void loadHuman(model).then((human) => {
        if (current) setFaceStatus({ state: 'ready', backend: human.backend });
      }, () => {
        if (current) setFaceStatus({ state: 'error' });
      });
    }
    return () => { current = false; };
  }, [enabled, faceEnabled, model]);

  useEffect(() => {
    if (!enabled || !faceEnabled || enrollment || !streaming || tapId === undefined || !livePourId) return undefined;
    const controller = new AbortController();
    let stop: (() => void) | null = null;
    void startFacePipeline({
      getUserMedia,
      model,
      intervalMs: 300,
      maxRunMs: 6_000,
      signal: controller.signal,
      matchEmbedding: async (embedding) => {
        const result = await matchLivePour(tapId, livePourId, embedding, model);
        return result.ok ? result.data.match : null;
      },
      onCandidate: () => {},
    }).then((dispose) => {
      if (controller.signal.aborted) dispose?.();
      else stop = dispose;
    });
    return () => {
      controller.abort();
      stop?.();
    };
  }, [enabled, faceEnabled, enrollment, streaming, getUserMedia, tapId, livePourId, model]);

  const takeCameraSnapshot = useCallback(() => camera.current?.snapshot() ?? null, []);

  return { takeCameraSnapshot, faceEnabled, model, faceStatus, status, getUserMedia };
}
