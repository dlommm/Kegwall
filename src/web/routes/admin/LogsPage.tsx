import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  getLogs, logsQueryString, type LogEntry, type LogsResponse,
} from '../../lib/adminApi';
import { LOG_SOURCES, LOG_LEVELS, type LogLevel, type LogSource } from '../../../server/db/logs.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { usePolledFetch } from '../../lib/usePolledFetch';
import { PageTemplate } from './PageTemplate';
import { capitalize, countWord } from '../../lib/tonightAttention';

const LIVE_TAIL_INTERVAL_MS = 2000;

const RANGES: { hours: number; label: string }[] = [
  { hours: 1, label: 'Last hour' },
  { hours: 24, label: 'Last 24 hours' },
  { hours: 168, label: 'Last 7 days' },
  { hours: 720, label: 'Last 30 days' },
];

const SOURCE_LABELS: Record<LogSource, string> = {
  app: 'App', kegtron: 'Kegtron', wall: 'Wall', tablet: 'Tablet', sensors: 'Sensors', automations: 'Automations', pours: 'Pours', faces: 'Faces',
};
const LEVEL_LABELS: Record<LogLevel, string> = { info: 'Info', warn: 'Warn', error: 'Error' };

/** Collapse a log message to a signature (digit-runs → '#') so near-identical errors that
 *  differ only by ids/counts group together for the "show similar · N" chip (redesign 4b). */
function messageSignature(message: string): string {
  return message.replace(/\d+/g, '#');
}

function formatTs(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  const month = d.toLocaleString('en-US', { month: 'short' });
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${month} ${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/**
 * `/admin/logs` — the unified log stream (design 5d): one clean stream for
 * everything, with source chips, level chips (warn/error carry live counts),
 * substring search, a time range, a live-tail toggle (2s incremental poll —
 * deliberately polled over the authenticated API rather than pushed over the
 * public `/ws` feed, which anyone on the LAN can open), and JSON/CSV export of
 * the current filter window. Error rows are tinted and expand to their detail.
 */
export function LogsPage() {
  const [source, setSource] = useState<LogSource | 'all'>('all');
  const [level, setLevel] = useState<LogLevel | 'all'>('all');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput, 300);
  const [hours, setHours] = useState(24);
  const [liveTail, setLiveTail] = useState(true);
  const [data, setData] = useState<LogsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // How many loaded entries share each error's message signature — powers "show similar · N".
  const signatureCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of data?.entries ?? []) {
      if (e.level !== 'error') continue;
      const sig = messageSignature(e.message);
      counts.set(sig, (counts.get(sig) ?? 0) + 1);
    }
    return counts;
  }, [data]);
  // Newest row id we've seen — the live tail asks only for rows past it.
  const newestIdRef = useRef<number>(0);

  const filters = useCallback(() => ({
    sources: source === 'all' ? undefined : [source],
    levels: level === 'all' ? undefined : [level],
    q: search || undefined,
    hours,
  }), [source, level, search, hours]);

  // Full (re)load whenever a filter changes.
  useEffect(() => {
    let cancelled = false;
    getLogs(filters()).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setData(result.data);
        setError(null);
        newestIdRef.current = result.data.entries[0]?.id ?? 0;
      } else {
        setError(result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [filters]);

  // Live tail: incremental fetch of rows newer than what's on screen. `immediate:
  // false` — the filter-driven full (re)load above owns the initial fetch; the tail
  // only tops it up. A filter change restarts the tail clock (restartKey), same as the
  // hand-rolled effect's `[liveTail, filters]` deps did.
  usePolledFetch(() => {
    getLogs({ ...filters(), afterId: newestIdRef.current }).then((result) => {
      if (!result.ok || result.data.entries.length === 0) return;
      newestIdRef.current = result.data.entries[0]!.id;
      setData((prev) => (prev
        ? {
          ...result.data,
          entries: [...result.data.entries, ...prev.entries].slice(0, 500),
        }
        : result.data));
    });
  }, {
    intervalMs: LIVE_TAIL_INTERVAL_MS, immediate: false, enabled: liveTail, restartKey: filters,
  });

  const exportHref = (format: 'json' | 'csv') => `/api/logs?${logsQueryString({ ...filters(), limit: 2000 })}&format=${format}`;

  const rangeLabel = `the ${RANGES.find((r) => r.hours === hours)?.label.toLowerCase() ?? `last ${hours} hours`}`;
  const problems = data ? data.counts.error + data.counts.warn : null;

  return (
    <PageTemplate
      testId="logs-page"
      title={problems === null ? 'Logs'
        : problems === 0 ? `Nothing went wrong in ${rangeLabel}.`
          : `${problems === 1 ? 'One problem' : `${capitalize(countWord(problems))} problems`} in ${rangeLabel}.`}
      sub="Everything Kegwall did: pours, sources, walls, the kiosk and your changes. Errors also create a notification."
      actions={(
        <>
          <a className="adm-btn adm-btn--secondary" data-testid="logs-export-json" href={exportHref('json')} download>
            Export JSON
          </a>
          <a className="adm-btn adm-btn--secondary" data-testid="logs-export-csv" href={exportHref('csv')} download>
            Export CSV
          </a>
        </>
      )}
    >
      <div className="logs-toolbar">
        <input
          type="search"
          className="adm-input logs-toolbar__search"
          data-testid="logs-search"
          aria-label="Search logs"
          placeholder="Search logs…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
        <select
          data-testid="logs-range"
          className="adm-select logs-toolbar__range"
          aria-label="Log time range"
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
        >
          {RANGES.map((r) => (
            <option key={r.hours} value={r.hours}>{r.label}</option>
          ))}
        </select>
        <button
          type="button"
          className={liveTail ? 'logs-toolbar__tail logs-toolbar__tail--on' : 'logs-toolbar__tail'}
          data-testid="logs-live-tail"
          aria-pressed={liveTail}
          onClick={() => setLiveTail((v) => !v)}
        >
          <span className="logs-toolbar__dot" aria-hidden="true" />
          {liveTail ? 'Following' : 'Follow live'}
        </button>
      </div>

      <div className="logs-filters" data-testid="logs-filters">
        <span className="logs-filters__label">Source</span>
        <button
          type="button"
          className="adm-chip"
          aria-pressed={source === 'all'}
          onClick={() => setSource('all')}
        >
          All
        </button>
        {LOG_SOURCES.map((s) => (
          <button
            key={s}
            type="button"
            data-testid={`logs-source-${s}`}
            className="adm-chip"
            aria-pressed={source === s}
            onClick={() => setSource(s)}
          >
            {SOURCE_LABELS[s]}
          </button>
        ))}
        <span className="logs-filters__divider" />
        <span className="logs-filters__label">Level</span>
        <button
          type="button"
          className="adm-chip"
          aria-pressed={level === 'all'}
          onClick={() => setLevel('all')}
        >
          All
        </button>
        {LOG_LEVELS.map((l) => (
          <button
            key={l}
            type="button"
            data-testid={`logs-level-${l}`}
            className={`adm-chip logs-chip--${l}`}
            aria-pressed={level === l}
            onClick={() => setLevel(l)}
          >
            {LEVEL_LABELS[l]}
            {l !== 'info' && data ? ` · ${data.counts[l]}` : ''}
          </button>
        ))}
      </div>

      {error && <p className="adm-danger-text" role="alert" data-testid="logs-error">{error}</p>}

      <div className="logs-stream" data-testid="logs-stream">
        {data && data.entries.length === 0 && (
          <p className="adm-sub" data-testid="logs-empty">Nothing logged in this window.</p>
        )}
        {data?.entries.map((entry: LogEntry) => (
          <div
            key={entry.id}
            className={`logs-row logs-row--${entry.level}`}
            data-testid="logs-row"
            data-level={entry.level}
          >
            <span className="logs-row__ts">{formatTs(entry.ts)}</span>
            <span className={`logs-row__level logs-row__level--${entry.level}`}>{entry.level.toUpperCase()}</span>
            <span className="logs-row__source">{entry.source}</span>
            <span className="logs-row__message">
              {entry.message}
              {entry.level === 'error' && (signatureCounts.get(messageSignature(entry.message)) ?? 0) > 1 && (
                <button
                  type="button"
                  className="logs-row__similar"
                  data-testid="logs-row-similar"
                  onClick={() => setSearchInput(entry.message.split(/\d/)[0]!.trim() || entry.message)}
                >
                  {`show similar · ${signatureCounts.get(messageSignature(entry.message))}`}
                </button>
              )}
              {entry.detail && (
                <button
                  type="button"
                  className="logs-row__expand"
                  data-testid="logs-row-expand"
                  onClick={() => setExpandedId((cur) => (cur === entry.id ? null : entry.id))}
                >
                  {expandedId === entry.id ? '▾ hide details' : '▸ details'}
                </button>
              )}
              {entry.detail && expandedId === entry.id && (
                <span className="logs-row__detail" data-testid="logs-row-detail">{entry.detail}</span>
              )}
            </span>
          </div>
        ))}
      </div>

      {data && (
        <footer className="logs-footer" data-testid="logs-footer">
          <span>{`${data.total.toLocaleString()} events in this window`}</span>
          <span>·</span>
          <span>{`Retention: ${data.retentionDays} days (configurable)`}</span>
          <span>·</span>
          <span>Errors auto-create a notification</span>
        </footer>
      )}
    </PageTemplate>
  );
}
