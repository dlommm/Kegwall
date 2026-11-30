import { CAMERA_MOTION_THRESHOLD, type CameraMotionZone } from '../../../../server/core/cameraMotionConfig.js';
import { CameraMotionZones } from './CameraMotionZones';
import { getKioskCameraDiagnostics, testKioskCamera, type KioskCameraDiagnostics } from '../../../lib/admin/presence';
import { usePolledFetch } from '../../../lib/usePolledFetch';
import { useState } from 'react';
import type { PresenceSourcesResponse, Wall } from '../../../lib/adminApi';
import type { PowerStage } from '../../../lib/displayPower';
import { formatRelativeTime } from '../../../lib/useRelativeTime';
import type { MotionSource } from '../../../../server/db/settings.js';
import {
  agentsLabel, haSnippetYaml, POWER_STAGE_LABEL, SOURCE_TYPE_LABEL,
  type DpFields, type SourceRow,
} from './presenceModel';
import { Button, EmptyState, Table } from '../ui';

/**
 * The Presence page's four sections (Kegwall V2 M9, split out of PresencePage.tsx): zones and
 * their power, each wall's sleep timers, the motion sources, and the webhook token. Every
 * zone names its wall and its address, so two walls with the same name stay apart (issue 13).
 */

function Section({ title, sub, action, testId, children }: {
  title: string;
  sub?: string;
  action?: React.ReactNode;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <section className="adm-section presence-v2__section" data-testid={testId}>
      <div className="adm-section__head">
        <div>
          <h2 className="adm-h2">{title}</h2>
          {sub && <p className="adm-sub">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Fold walls on the defaults into one line once this many share them. */
const FOLD_AT = 4;

const STAGE_CLASS: Record<PowerStage, string> = {
  active: 'presence-v2__stage is-on', screensaver: 'presence-v2__stage is-rest', off: 'presence-v2__stage',
};

export function ZonesPanel({
  walls, wallsLoaded, zoneStates, agentsBySlug, native, error, onSetState,
}: {
  walls: Wall[];
  wallsLoaded: boolean;
  zoneStates: Record<string, PowerStage>;
  agentsBySlug: Record<string, number>;
  native: NonNullable<PresenceSourcesResponse['native']>;
  error: string | null;
  onSetState: (wall: string | undefined, state: PowerStage) => void;
}) {
  return (
    <Section
      title="Zones"
      sub="One zone per wall. Wake or rest its screens by hand; motion still wakes them."
      testId="presence-panel-zones"
      action={<Button data-testid="zone-wake-all" onClick={() => onSetState(undefined, 'active')}>Wake every screen</Button>}
    >
      {error && <p className="adm-danger-text" role="alert" data-testid="zone-error">{error}</p>}
      {wallsLoaded && walls.length === 0 ? (
        <div data-testid="zones-empty"><EmptyState title="No walls set up yet." /></div>
      ) : (
        <Table className="presence-v2__zones" data-testid="zones-table">
          <thead>
            <tr>
              <th scope="col">Wall</th>
              <th scope="col">Screens are</th>
              <th scope="col">Presence agent</th>
              <th scope="col" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {walls.map((wall) => {
              const state = zoneStates[wall.slug] ?? 'active';
              const attached = native.find(({ wall: slug }) => slug === wall.slug);
              return (
                <tr key={wall.slug} data-testid={`zone-row-${wall.slug}`} data-stage={state}>
                  <td>
                    <b>{wall.name}</b>
                    <div className="adm-sub adm-num-cell">{`/wall/${wall.slug}`}</div>
                  </td>
                  <td className="presence-v2__zone-state" data-testid={`zone-state-${wall.slug}`}>
                    <span className={STAGE_CLASS[state]} aria-hidden="true" />
                    {POWER_STAGE_LABEL[state]}
                  </td>
                  <td className="adm-sub presence-v2__zone-agent" data-testid={`zone-agents-${wall.slug}`}>
                    {agentsLabel(agentsBySlug[wall.slug] ?? 0)}
                    {attached && <div>
                      {attached.provider === 'sysfs' ? attached.device ?? 'Sysfs backlight' : 'Software display power'}
                      {attached.power !== undefined && ` · power ${attached.power}`}
                      {attached.brightness !== undefined && ` · brightness ${attached.brightness}/${attached.maxBrightness}`}
                      {attached.error && <div role="status">{attached.error}</div>}
                      <div>{`Native launch target /${attached.route}/${wall.slug}`}</div>
                    </div>}
                  </td>
                  <td className="adm-actions presence-v2__zone-actions">
                    <Button variant="quiet" data-testid={`zone-wake-${wall.slug}`} onClick={() => onSetState(wall.slug, 'active')}>Wake</Button>
                    <Button variant="quiet" data-testid={`zone-sleep-${wall.slug}`} onClick={() => onSetState(wall.slug, 'off')}>Sleep</Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

export function DisplayPowerPanel({
  walls, wallsLoaded, fieldsFor, errors, savingWall, savedWall, isDirty, onChange, onSave,
}: {
  walls: Wall[];
  wallsLoaded: boolean;
  fieldsFor: (wall: Wall) => DpFields;
  errors: Record<number, string[] | null>;
  savingWall: number | null;
  savedWall: number | null;
  isDirty: (wall: Wall) => boolean;
  onChange: <K extends keyof DpFields>(wall: Wall, key: K, value: DpFields[K]) => void;
  onSave: (wall: Wall) => void;
}) {
  const saving = savingWall !== null;
  const minutes = (raw: string) => (raw === '' ? null : Number(raw));
  // Walls left on "never rest, never sleep" fold into one line once there are several of them,
  // so the walls with timers set are the ones you see (Kegwall 2.1 "s-presence").
  const [showAll, setShowAll] = useState(false);
  const isDefault = (w: Wall) => {
    const f = fieldsFor(w);
    return f.screensaverAfterMinutes == null && f.offAfterMinutes == null && !f.cameraMotion && !f.kioskGuestOrigin && !f.kioskCameraDeviceId && !errors[w.id];
  };
  const defaults = walls.filter(isDefault);
  const fold = !showAll && defaults.length >= FOLD_AT;
  const shown = fold ? walls.filter((w) => !isDefault(w)) : walls;
  return (
    <Section
      title="Sleep timers"
      sub="Set idle delays in minutes. Leave a field empty to skip that power stage."
      testId="presence-panel-display-power"
    >
      {wallsLoaded && walls.length === 0 ? (
        <div data-testid="display-power-empty"><EmptyState title="No walls set up yet." /></div>
      ) : (
        <div className="presence-v2__timer-list">
          {shown.map((wall) => {
            const fields = fieldsFor(wall);
            const issues = errors[wall.id];
            return (
              <form className="presence-v2__timer" key={wall.id} data-testid={`dp-row-${wall.slug}`}
                onSubmit={(event) => { event.preventDefault(); onSave(wall); }}>
                <div className="presence-v2__timer-wall">
                  <h3>{wall.name}</h3>
                  <p className="adm-sub">{`/wall/${wall.slug}`}</p>
                </div>
                <label className="presence-v2__field">
                  <span>Screensaver after</span>
                  <input className="adm-input" type="number" inputMode="numeric" disabled={saving}
                    aria-label={`Screensaver after, minutes, ${wall.name}`}
                    data-testid={`dp-saver-${wall.slug}`} placeholder="Never"
                    value={fields.screensaverAfterMinutes ?? ''}
                    onChange={(e) => onChange(wall, 'screensaverAfterMinutes', minutes(e.target.value))} />
                </label>
                <label className="presence-v2__field">
                  <span>Screen off after</span>
                  <input className="adm-input" type="number" inputMode="numeric" disabled={saving}
                    aria-label={`Screen off after, minutes, ${wall.name}`}
                    data-testid={`dp-off-${wall.slug}`} placeholder="Never"
                    value={fields.offAfterMinutes ?? ''}
                    onChange={(e) => onChange(wall, 'offAfterMinutes', minutes(e.target.value))} />
                </label>
                <div className="presence-v2__motion-controls">
                  <label className="presence-v2__camera-toggle">
                    <input className="presence-v2__check" type="checkbox" disabled={saving}
                      aria-label={`Local camera wakes ${wall.name}`} data-testid={`dp-camera-${wall.slug}`}
                      checked={fields.cameraMotion} onChange={(e) => onChange(wall, 'cameraMotion', e.target.checked)} />
                    <span>Wake on camera motion</span>
                  </label>
                  {fields.cameraMotion && (
                    <label className="presence-v2__field">
                      <span>Minimum motion <b>{fields.cameraMotionThresholdPercent}%</b></span>
                      <input type="range" min={CAMERA_MOTION_THRESHOLD.min} max={CAMERA_MOTION_THRESHOLD.max} step={1}
                        disabled={saving} value={fields.cameraMotionThresholdPercent}
                        aria-label={`Minimum camera motion, ${wall.name}`}
                        aria-valuetext={`${fields.cameraMotionThresholdPercent}% of the frame outside ignore zones`}
                        onChange={(e) => onChange(wall, 'cameraMotionThresholdPercent', Number(e.target.value))} />
                      <small className="adm-sub">Raise to ignore smaller changes. Default {CAMERA_MOTION_THRESHOLD.default}%.</small>
                    </label>
                  )}
                </div>
                <details className="presence-v2__kiosk-settings">
                  <summary>Kiosk settings</summary>
                  <div className="presence-v2__kiosk-fields">
                    <label className="presence-v2__field">
                      <span>HTTPS guest address</span>
                      <input className="adm-input" type="url" disabled={saving} placeholder="https://kegwall.example"
                        value={fields.kioskGuestOrigin ?? ''}
                        onChange={(e) => onChange(wall, 'kioskGuestOrigin', e.target.value || null)} />
                    </label>
                    <label className="presence-v2__field">
                      <span>Preferred browser camera ID</span>
                      <input className="adm-input" disabled={saving} placeholder="Automatic"
                        value={fields.kioskCameraDeviceId ?? ''}
                        onChange={(e) => onChange(wall, 'kioskCameraDeviceId', e.target.value || null)} />
                    </label>
                    {fields.kioskGuestOrigin?.startsWith('https://') && <a
                      href={`${fields.kioskGuestOrigin}/enroll?wall=${encodeURIComponent(wall.slug)}`}
                      target="_blank" rel="noreferrer">Open guest registration</a>}
                  </div>
                </details>
                <div className="presence-v2__timer-save">
                  {savedWall === wall.id && <span className="adm-sub" role="status">Saved</span>}
                  <Button type="submit" data-testid={`dp-save-${wall.slug}`} disabled={saving || !isDirty(wall)}>
                    {savingWall === wall.id ? 'Saving…' : 'Save'}
                  </Button>
                </div>
                {issues && (
                  <ul className="adm-danger-text presence-v2__errors" role="alert" data-testid={`dp-errors-${wall.slug}`}>
                    {issues.map((issue) => <li key={issue}>{issue}</li>)}
                  </ul>
                )}
              </form>
            );
          })}
        </div>
      )}
      {fold && (
        <p className="presence-v2__folded" data-testid="dp-folded">
          {`${defaults.length} walls never rest or sleep. `}
          <button type="button" className="adm-btn adm-btn--quiet" onClick={() => setShowAll(true)}>Set timers for them</button>
        </p>
      )}
    </Section>
  );
}

export function SourcesPanel({
  rows, walls, blinking, error, hasFreshToken, webhookUrl, onAdd, onEdit, onDelete, onToggleCamera,
}: {
  rows: SourceRow[];
  walls: Wall[];
  blinking: Record<string, boolean>;
  error: string | null;
  hasFreshToken: boolean;
  webhookUrl: (sourceId?: string) => string;
  onAdd: () => void;
  onEdit: (source: MotionSource) => void;
  onDelete: (source: MotionSource) => void;
  onToggleCamera: (wallSlug: string, enabled: boolean) => void;
}) {
  const wallName = (slug: string) => walls.find((w) => w.slug === slug)?.name ?? slug;
  return (
    <Section
      title="Motion sources"
      sub="Each row lights up when it sees someone."
      testId="presence-panel-sources"
      action={<Button data-testid="source-add" onClick={onAdd}>Add a motion source</Button>}
    >
      {error && <p className="adm-danger-text" role="alert" data-testid="sources-error">{error}</p>}
      {rows.length === 0 ? (
        <div data-testid="sources-empty">
          <EmptyState title="No motion sources yet.">Without one, screens rest on their timers and wake on a pour.</EmptyState>
        </div>
      ) : (
        <ul className="presence-v2__sources" data-testid="sources-table">
          {rows.map((row) => {
            const lastTriggeredAt = row.kind === 'source' ? row.status.lastTriggeredAt : row.lastTriggeredAt;
            const healthy = row.kind === 'source' ? row.status.healthy : true;
            const where = row.kind === 'source'
              ? (row.source.wallSlug ? wallName(row.source.wallSlug) : 'Every wall')
              : wallName(row.wallSlug);
            // A switched-off source stays listed, dimmed; Edit is the way to turn it back on.
            const enabled = row.kind === 'source' ? row.source.enabled : true;
            return (
              <li
                key={row.id}
                className="presence-v2__source"
                data-testid={`source-row-${row.id}`}
                data-blink={blinking[row.id] ? 'true' : 'false'}
                data-enabled={String(enabled)}
              >
                <div className="presence-v2__source-main">
                  <span
                    className={healthy ? 'presence-v2__health is-ok' : 'presence-v2__health'}
                    data-testid={`source-health-${row.id}`}
                    data-healthy={String(healthy)}
                    role="img"
                    aria-label={healthy ? 'Working' : 'Not responding'}
                  />
                  <div>
                    <b>{row.kind === 'source' ? row.source.name : `Local camera — ${where}`}</b>
                    <div className="adm-sub">
                      {`${row.kind === 'source' ? SOURCE_TYPE_LABEL[row.source.type] : 'Camera'} · ${where}${enabled ? '' : ' · off'}${healthy ? '' : ' · not responding'}`}
                    </div>
                  </div>
                  <span className="adm-sub adm-num-cell" data-testid={`source-last-${row.id}`}>
                    {lastTriggeredAt ? `Motion ${formatRelativeTime(lastTriggeredAt)}` : 'Never'}
                  </span>
                  <div className="presence-v2__source-actions">
                    {row.kind === 'source' ? (
                      <>
                        <Button variant="quiet" data-testid={`source-edit-${row.id}`} onClick={() => onEdit(row.source)}>Edit</Button>
                        <Button variant="quiet" data-testid={`source-delete-${row.id}`} onClick={() => onDelete(row.source)}>Delete</Button>
                      </>
                    ) : (
                      <label className="studio-check">
                        <input
                          type="checkbox"
                          data-testid={`source-camera-toggle-${row.wallSlug}`}
                          checked={row.enabled}
                          onChange={(e) => onToggleCamera(row.wallSlug, e.target.checked)}
                        />
                        <span>On</span>
                      </label>
                    )}
                  </div>
                </div>
                {row.kind === 'source' && row.source.type === 'webhook' && (
                  <div className="presence-v2__webhook">
                    <code data-testid={`source-webhook-url-${row.id}`}>{webhookUrl(row.id)}</code>
                    {!hasFreshToken && (
                      <p className="adm-sub" data-testid={`source-webhook-url-hint-${row.id}`}>
                        Regenerate the token to get copy-paste-ready URLs.
                      </p>
                    )}
                    <details>
                      <summary>Home Assistant snippet</summary>
                      <pre className="presence-v2__snippet" data-testid={`ha-snippet-${row.id}`}>{haSnippetYaml(webhookUrl(row.id))}</pre>
                    </details>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

export function WebhookPanel({
  token, hasFreshToken, hasWebhookSource, submitting, error, webhookUrl, onGenerate, onRevoke,
}: {
  token: string | null;
  hasFreshToken: boolean;
  hasWebhookSource: boolean;
  submitting: boolean;
  error: string | null;
  webhookUrl: (sourceId?: string) => string;
  onGenerate: () => void;
  onRevoke: () => void;
}) {
  return (
    <Section
      title="Webhook and agent"
      sub="This token authorizes external motion webhooks and external display agents."
      testId="presence-panel-webhook"
    >
      <div className="presence-v2__token" data-testid="webhook-token-field">
        <div>
          <span className="adm-sub">Webhook token</span>
          <b className="adm-num-cell" data-testid="webhook-token-masked">{token || 'Not set'}</b>
        </div>
        <Button data-testid="webhook-token-generate" disabled={submitting} onClick={onGenerate}>
          {submitting ? 'Generating…' : token ? 'Generate a new token' : 'Generate a token'}
        </Button>
        {token && <Button variant="quiet" disabled={submitting} onClick={onRevoke}>Revoke token</Button>}
      </div>
      {error && <p className="adm-danger-text" role="alert" data-testid="webhook-token-error">{error}</p>}
      {token ? (
        <>
          <p className="presence-v2__url" data-testid="webhook-base-url"><code>{webhookUrl()}</code></p>
          {hasFreshToken && <input className="adm-input" aria-label="Webhook URL to copy" readOnly
            value={webhookUrl()} onFocus={(event) => event.currentTarget.select()} />}
          {/* A token existing only proves one was set, maybe in another tab: the URL is only
              paste-ready once THIS tab generated it and holds the real value. */}
          {!hasFreshToken && (
            <p className="adm-sub" data-testid="webhook-url-hint">Regenerate the token to get copy-paste-ready URLs.</p>
          )}
          {hasWebhookSource ? (
            <p className="adm-sub">
              Each webhook-type row in Motion sources above has its own Home Assistant snippet, so the
              row shows that sensor’s health and last motion.
            </p>
          ) : (
            <>
              <p className="adm-sub">
                No webhook source yet. This snippet works, but Home Assistant motion won’t show up as its own
                row. Add a webhook source for that.
              </p>
              <pre className="presence-v2__snippet" data-testid="ha-snippet">{haSnippetYaml(webhookUrl())}</pre>
            </>
          )}
        </>
      ) : (
        <p className="adm-sub">Generate a token to see the webhook URL and a Home Assistant snippet.</p>
      )}
    </Section>
  );
}

export function KioskDiagnosticsPanel({ walls, onSaveZones }: {
  walls: Wall[];
  onSaveZones: (wall: Wall, zones: CameraMotionZone[]) => Promise<string | null>;
}) {
  const [editingWall, setEditingWall] = useState<string>();
  const [cameras, setCameras] = useState<KioskCameraDiagnostics[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  usePolledFetch((cancelled) => {
    void getKioskCameraDiagnostics().then((result) => {
      if (!cancelled() && result.ok) setCameras(result.data);
    });
  }, { intervalMs: 5000 });
  const selectedWall = walls.find(({ slug }) => slug === editingWall);
  if (!cameras.length && !selectedWall) return null;
  return (
    <Section title="Connected kiosks" testId="presence-kiosk-diagnostics"
      sub="A camera test opens the local camera briefly. Move in front of it to verify motion.">
      {message && <p role="status">{message}</p>}
      <Table className="presence-v2__diagnostics">
        <thead><tr><th scope="col">Kiosk</th><th scope="col">Camera</th><th scope="col">Face model</th><th scope="col">Camera tools</th></tr></thead>
        <tbody>
          {cameras.map(({ wall, provider, seenAt, status, testUntil, lastMotionAt }) => {
            const testing = !!testUntil && testUntil > Date.now();
            return (
              <tr key={wall}>
                <td>{walls.find((entry) => entry.slug === wall)?.name ?? wall}<div className="adm-sub">{`/kiosk/${wall}`}</div></td>
                <td>
                  <div>{status ? `${provider} · ${status.state}` : 'Idle'}</div>
                  {status?.label && <div>{status.label}{status.width && ` · ${status.width} × ${status.height}`}
                    {status.fps && ` at ${Math.round(status.fps)} fps`}</div>}
                  {status?.lastFrameAt && <div className="adm-sub">
                    {status.frameCount} frame checks passed · Last frame {formatRelativeTime(new Date(status.lastFrameAt).toISOString())}
                  </div>}
                  {status?.deviceId && <details><summary>Browser camera ID</summary><code>{status.deviceId}</code></details>}
                  {status?.error && <div role="status">{status.error} · Attempt {status.attempts}</div>}
                  <div className="adm-sub">Last motion {lastMotionAt ? formatRelativeTime(lastMotionAt) : 'never'}</div>
                  <div className="adm-sub">Last report {formatRelativeTime(new Date(seenAt).toISOString())}</div>
                </td>
                <td><span className="presence-v2__mobile-label">Face model</span>{status?.faceState ? [status.faceModel, status.faceState, status.faceBackend].filter(Boolean).join(' · ') : 'Waiting for capture'}</td>
                <td><div className="presence-v2__camera-tools">
                <Button onClick={() => setEditingWall(wall)}>Preview & ignore zones</Button>
                <Button disabled={testing} onClick={async () => {
                  const result = await testKioskCamera(wall);
                  if (result.ok) {
                    setCameras((current) => current.map((camera) =>
                      camera.wall === wall ? { ...camera, testUntil: result.data.testUntil } : camera));
                    setMessage('Camera test requested.');
                  } else setMessage(result.message);
                }}>{testing ? 'Camera test running' : 'Test camera and motion'}</Button>
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {selectedWall && <CameraMotionZones key={selectedWall.id} wall={selectedWall}
        onClose={() => setEditingWall(undefined)} onSave={onSaveZones} />}
    </Section>
  );
}
