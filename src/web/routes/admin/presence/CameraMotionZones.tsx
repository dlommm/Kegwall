import { useRef, useState, type PointerEvent } from 'react';
import { MAX_CAMERA_MOTION_ZONES, type CameraMotionZone } from '../../../../server/core/cameraMotionConfig.js';
import type { Wall } from '../../../lib/adminApi';
import { getCameraPreview, requestCameraPreview } from '../../../lib/admin/presence';
import { usePolledFetch } from '../../../lib/usePolledFetch';
import { safeParseWallConfig } from '../../../lib/wallEditorConfig';
import { Button, Drawer } from '../ui';

interface Point { x: number; y: number }

function relativePoint(event: PointerEvent<HTMLDivElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  const percent = (value: number, start: number, size: number) => Math.round(Math.min(1, Math.max(0, (value - start) / size)) * 100);
  return { x: percent(event.clientX, bounds.left, bounds.width), y: percent(event.clientY, bounds.top, bounds.height) };
}

function rectangle(start: Point, end: Point): CameraMotionZone {
  return {
    x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
  };
}

function zoneStyle(zone: CameraMotionZone) {
  return { left: `${zone.x}%`, top: `${zone.y}%`, width: `${zone.width}%`, height: `${zone.height}%` };
}

const controls = [
  { key: 'x', label: 'Left' }, { key: 'y', label: 'Top' },
  { key: 'width', label: 'Width' }, { key: 'height', label: 'Height' },
] as const;

export function CameraMotionZones({ wall, onClose, onSave }: {
  wall: Wall;
  onClose: () => void;
  onSave: (wall: Wall, zones: CameraMotionZone[]) => Promise<string | null>;
}) {
  const [zones, setZones] = useState(() => safeParseWallConfig(wall.config).displayPower.cameraMotionIgnoreZones ?? []);
  const [frame, setFrame] = useState<string>();
  const [requestId, setRequestId] = useState<string>();
  const [requesting, setRequesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<CameraMotionZone>();
  const start = useRef<Point | null>(null);
  const inFlight = useRef(false);
  const atLimit = zones.length >= MAX_CAMERA_MOTION_ZONES;

  usePolledFetch((cancelled) => {
    if (!requestId || inFlight.current) return;
    inFlight.current = true;
    void getCameraPreview(wall.slug, requestId).then((result) => {
      if (cancelled()) return;
      if (!result.ok) {
        setError(result.message);
        setRequestId(undefined);
      } else if (result.data.frame) {
        setFrame(result.data.frame);
        setRequestId(undefined);
      }
    }).finally(() => { inFlight.current = false; });
  }, { enabled: !!requestId, intervalMs: 1000, restartKey: requestId });

  async function requestSnapshot() {
    setRequesting(true);
    setError(undefined);
    const result = await requestCameraPreview(wall.slug);
    if (result.ok) setRequestId(result.data.id);
    else setError(result.message);
    setRequesting(false);
  }

  return (
    <Drawer open onOpenChange={(open) => { if (!open && !saving) onClose(); }} size="wide"
      title="Camera preview & ignore zones"
      description={wall.name}
      footer={<Button variant="primary" disabled={saving} onClick={async () => {
        setSaving(true);
        setError(undefined);
        const issue = await onSave(wall, zones);
        setSaving(false);
        if (issue) setError(issue);
        else onClose();
      }}>{saving ? 'Saving…' : 'Save zones'}</Button>}>
      <div className="presence-v2__zone-editor">
        <p className="adm-sub">Drag over the TV or another area to ignore that motion. Zones affect camera wake only.</p>
        <Button onClick={() => { void requestSnapshot(); }} disabled={requesting || !!requestId}>
          {requesting || requestId ? 'Waiting for the kiosk…' : frame ? 'Refresh snapshot' : 'Take snapshot'}
        </Button>
        {error && <p className="adm-danger-text" role="alert">{error}</p>}
        {frame && (
          <div className="presence-v2__preview" onPointerDown={(event) => {
            if (atLimit || saving || event.button !== 0 || !event.isPrimary) return;
            start.current = relativePoint(event);
            event.currentTarget.setPointerCapture(event.pointerId);
          }} onPointerMove={(event) => {
            if (start.current && event.isPrimary) setDraft(rectangle(start.current, relativePoint(event)));
          }} onPointerUp={(event) => {
            if (!start.current || !event.isPrimary) return;
            const bounds = rectangle(start.current, relativePoint(event));
            start.current = null;
            setDraft(undefined);
            if (bounds.width && bounds.height) setZones((old) => [...old, bounds].slice(0, MAX_CAMERA_MOTION_ZONES));
          }} onPointerCancel={() => {
            start.current = null;
            setDraft(undefined);
          }}>
            <img src={frame} alt="Snapshot from the kiosk camera" draggable={false} />
            {[...zones, ...(draft ? [draft] : [])].map((zone, index) => (
              <span className="presence-v2__preview-zone" key={index} style={zoneStyle(zone)} aria-hidden="true">{index + 1}</span>
            ))}
          </div>
        )}
        {zones.map((zone, index) => (
          <fieldset className="presence-v2__zone-fields" key={index} disabled={saving}>
            <legend>Ignore zone {index + 1}</legend>
            {controls.map(({ key, label }) => (
              <label className="presence-v2__field" key={key}>
                <span>{label} (%)</span>
                <input className="adm-input" type="number" inputMode="numeric" min={key === 'x' || key === 'y' ? 0 : 1}
                  max={100} value={zone[key]} onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    if (!Number.isFinite(value)) return;
                    setZones((old) => old.map((item, i) => i === index ? { ...item, [key]: value } : item));
                  }} />
              </label>
            ))}
            <Button variant="quiet" onClick={() => setZones((old) => old.filter((_, i) => i !== index))}>Remove zone {index + 1}</Button>
          </fieldset>
        ))}
        <Button disabled={atLimit || saving} onClick={() => setZones((old) =>
          [...old, { x: 25, y: 25, width: 50, height: 50 }])}>Add zone</Button>
      </div>
    </Drawer>
  );
}
