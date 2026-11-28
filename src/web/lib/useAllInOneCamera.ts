import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_FACE_MODEL } from '../../server/core/faceModels.js';
import type { TapState } from '../../server/core/state.js';
import { getFaces, matchLivePour, type FaceDirectory } from './api';
import { startCameraMotion } from './cameraMotion';
import { loadHuman, startFacePipeline } from './faceRecognition';
import { usePolledFetch } from './usePolledFetch';

export function useAllInOneCamera(
  enabled: boolean,
  cameraMotion: boolean,
  taps: TapState[],
  wake: (source?: 'touch' | 'camera') => void,
  faceVersion: number,
) {
  const [faces, setFaces] = useState<FaceDirectory>({ enabled: false });
  const faceEnabled = faces.enabled;
  const model = faces.model ?? DEFAULT_FACE_MODEL;
  const camera = useRef<Promise<MediaStream> | null>(null);
  const lastWake = useRef(0);
  usePolledFetch((cancelled) => {
    void getFaces().then((result) => {
      if (!cancelled() && result.ok) setFaces(result.data);
    });
  }, { enabled, intervalMs: 30_000, restartKey: faceVersion });

  useEffect(() => {
    if (!enabled || !cameraMotion) return undefined;
    let disposed = false;
    let stop: (() => void) | null = null;
    void startCameraMotion({
      runWhenHidden: true,
      getUserMedia: () => {
        const capture = navigator.mediaDevices.getUserMedia({
          video: { width: 320, height: 240 }, audio: false,
        });
        camera.current = capture;
        return capture;
      },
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
      camera.current = null;
      stop?.();
    };
  }, [enabled, cameraMotion, wake]);

  // Load the local model before the first pour, since brief pours can finish in seconds.
  useEffect(() => {
    if (enabled && faceEnabled) void loadHuman(model).catch(() => {});
  }, [enabled, faceEnabled, model]);

  const getUserMedia = useCallback(async (constraints: MediaStreamConstraints) => {
    const source = camera.current;
    const stream = await source?.catch(() => null);
    if (source === camera.current && stream?.getVideoTracks().some((track) => track.readyState === 'live')) {
      return stream.clone();
    }
    return navigator.mediaDevices.getUserMedia(constraints);
  }, []);

  const pouring = taps.filter((tap) => tap.pouring);
  const activePour = pouring.length === 1 ? pouring[0] : undefined;
  const tapId = activePour?.tapId;
  const livePourId = activePour?.livePourId;
  useEffect(() => {
    if (!enabled || !faceEnabled || tapId === undefined || !livePourId) return undefined;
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
  }, [enabled, faceEnabled, getUserMedia, tapId, livePourId, model]);

  return faceEnabled;
}
