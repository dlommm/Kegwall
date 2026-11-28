import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { monitorRefKey, type EventBus, type MonitorRef } from './events.js';
import { listTaps, getTap } from '../db/taps.js';
import { getBeer, listBeers, type Beer } from '../db/beers.js';
import {
  getActiveKegForTap, getActiveKegsByTap, getLatestKickedKegsByTap,
  applyDispense, recordPourTx,
  computeLevelPct, computeRemainingMl, type Keg,
} from '../db/kegs.js';
import {
  upsertMonitor, getMonitorByRef, resolveTapForRef, listMonitors,
} from '../db/monitors.js';
import { recordTelemetrySampled, latestTelemetryForDevice } from '../db/telemetry.js';
import { latestPourByKeg, countPoursForDrinker, findRecordedTwin } from '../db/pours.js';
import { getUser } from '../db/users.js';
import { PourDeduper } from './pourDedupe.js';
import { PourSampleTracker, computePourQuality } from './pourQuality.js';
import type { TabletArmRegistry } from './tabletArm.js';
import { ValidationError } from './errors.js';
import { serviceDayStart } from './serviceDay.js';
import { projectKick } from '../db/stats.js';

export interface TapState {
  tapId: number;
  tapNumber: number;
  tapName: string | null;
  beer: Beer | null;
  keg: (Keg & { levelPct: number; remainingMl: number }) | null;
  lastPour: { ts: string; volumeMl: number } | null;
  pouring: boolean;
  curServMl: number | null;
  /** Identifies a single live monitor pour for hands-free face attribution. */
  livePourId?: string;
  monitorOnline: boolean;
  /** Hidden taps stay in this (admin-consumed) snapshot but are filtered off every
   * public surface: the wall payload's allowedTapIds excludes them server-side, the
   * wall/menu clients re-filter live snapshots, and the HA publisher skips them. */
  hidden: boolean;
  /** The bound monitor's most recent telemetry temperature reading (Celsius), or `null`
   * when the tap has no bound monitor or that monitor hasn't reported telemetry yet.
   * Feeds WallHeader's max-temp readout (see WallPage.tsx). */
  temp: number | null;
  /** Mean rate-after-claim star rating (design 6a) across every rated pour of
   * this beer (all kegs), 1 decimal; null when unrated. */
  avgRating: number | null;
  /** The next on-deck keg's beer name for this tap (design 6e "Next up: X"),
   * or null when nothing is queued. */
  nextUpBeerName: string | null;
  /** Kegwall V2: pours on this tap's current keg since the service day began (04:00 local,
   * see core/serviceDay.ts). Zero when the tap has no keg. */
  tonight: { pours: number; volumeMl: number };
  /** Kegwall V2: pours on this tap's current keg in the last 60 minutes. */
  lastHourPours: number;
  /** Kegwall V2: projected kick date (local `YYYY-MM-DD`) from the trailing-7-day burn rate
   * (db/stats.ts `projectKick`), or null when there's nothing to project from. */
  kickDate: string | null;
}

/** Strips operator-only fields from a TapState before it reaches an unauthenticated or
 * display client. Those are the keg's OWNER-COST fields — `costCents` (what the operator
 * paid), plus (redesign 4k/4l) `depositCents`, `supplierId`, and `purchasedAt`. No wall/menu/
 * board/tablet consumer reads any of them; the hard requirement is that owner cost never
 * appears on a public surface. Hidden-tap filtering is the CALLER's job: the admin snapshot
 * keeps hidden taps, public callers drop them first. Fields are nulled rather than deleted so
 * the `TapState` shape stays intact for typed consumers. */
export function toPublicTapState(t: TapState): TapState {
  // Also strip the beer's operator-only pricing/sourcing config (markup override, exclusive
  // supplier) — the computed DISPLAY price is attached separately by the public route when
  // pricing is enabled; the raw markup/supplier config never ships.
  const beer = t.beer
    ? { ...t.beer, markupOverridePct: null, exclusiveSupplierId: null }
    : t.beer;
  return t.keg
    ? {
      ...t,
      beer,
      keg: {
        ...t.keg, costCents: null, depositCents: null, supplierId: null, purchasedAt: null,
      },
    }
    : { ...t, beer };
}

/** The keg configuration a Kegtron device itself reports for one port — the operator
 * sets size/starting volume in Kegtron's own app when tapping a keg, and both the UDP
 * and cloud-shadow sources relay them on every `volume_update`. Held in memory only:
 * the cloud poll (and any UDP packet) repopulates it within a cycle of a restart, and
 * its sole consumer is a prefill hint, not a system of record. */
export interface DeviceKegInfo {
  sizeMl: number | null;
  volStartMl: number;
  ts: string;
}

interface LivePour {
  pouring: true;
  curServMl: number;
  livePourId: string;
  startedAtMs: number;
  kegId: number | undefined;
  faceDrinkerId?: number;
}

export class StateManager {
  private live = new Map<string, LivePour>();
  // Test-pour overlay, keyed by tapId (independent of any bound monitor), so `simulatePour`
  // works even before Kegtron devices are wired. Read in getTapStates alongside `live`.
  private simLive = new Map<number, { pouring: boolean; curServMl: number }>();
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private simHold: ReturnType<typeof setTimeout> | null = null;
  private online = new Map<string, boolean>();
  private deviceKeg = new Map<string, DeviceKegInfo>();
  private deduper = new PourDeduper();
  private samples = new PourSampleTracker();

  /** `tabletArm` (optional — the kiosk feature can be absent in tests): the tablet's
   * armed-pourer slot. An armed pourer is consumed by (and attributed to) the next
   * recorded pour, beating the tap's default drinker — see core/tabletArm.ts. */
  constructor(
    private db: Database.Database,
    private bus: EventBus,
    private tabletArm?: TabletArmRegistry,
  ) {}

  assignFaceToLivePour(tapId: number, livePourId: string, drinkerId: number): boolean {
    const tap = getTap(this.db, tapId);
    if (!tap || tap.hidden) return false;
    const keg = getActiveKegForTap(this.db, tapId);
    if (!keg) return false;
    for (const pour of this.live.values()) {
      if (pour.livePourId !== livePourId || pour.kegId !== keg.id) continue;
      if (pour.faceDrinkerId !== undefined) return false;
      pour.faceDrinkerId = drinkerId;
      return true;
    }
    return false;
  }

  start(): void {
    const changed = (ts: string) => this.bus.emit('state_changed', { scope: 'taps', ts });

    this.bus.on('device_discovered', (e) => {
      upsertMonitor(this.db, e.monitor, { serial: e.serial, meta: e.meta });
      changed(new Date().toISOString());
    });

    this.bus.on('volume_update', (e) => {
      // A disabled device (hardware at another location) still upserts — last-seen stays
      // honest and the row stays re-enable-able — but nothing downstream reacts to it.
      if (!upsertMonitor(this.db, e.monitor).enabled) return;
      // Remember the device's own keg config even for unbound monitors — the swap
      // wizard prefills its Size/Starting volume fields from this.
      this.deviceKeg.set(monitorRefKey(e.monitor), {
        sizeMl: e.sizeMl, volStartMl: e.volStartMl, ts: e.ts,
      });
      const tapId = resolveTapForRef(this.db, e.monitor);
      if (tapId === null) return;
      const keg = getActiveKegForTap(this.db, tapId);
      if (!keg) return;
      applyDispense(this.db, keg.id, e.volDispensedMl);
      changed(e.ts);
    });

    // A pour from a disabled device never reaches the live wall state (an unknown,
    // not-yet-discovered device counts as enabled — discovery upserts it soon after).
    const refEnabled = (ref: MonitorRef) => getMonitorByRef(this.db, ref)?.enabled !== false;

    const startLivePour = (monitor: MonitorRef, ts: string, curServMl: number): LivePour => {
      const tapId = resolveTapForRef(this.db, monitor);
      return {
        pouring: true, curServMl, livePourId: randomUUID(), startedAtMs: Date.parse(ts),
        kegId: tapId === null ? undefined : getActiveKegForTap(this.db, tapId)?.id,
      };
    };

    this.bus.on('pour_started', (e) => {
      if (!refEnabled(e.monitor)) return;
      this.live.set(monitorRefKey(e.monitor), startLivePour(e.monitor, e.ts, 0));
      this.samples.begin(e.monitor, Date.parse(e.ts));
      changed(e.ts);
    });

    this.bus.on('pour_progress', (e) => {
      if (!refEnabled(e.monitor)) return;
      const key = monitorRefKey(e.monitor);
      const active = this.live.get(key);
      if (active) active.curServMl = e.curServMl;
      else this.live.set(key, startLivePour(e.monitor, e.ts, e.curServMl));
      this.samples.progress(e.monitor, Date.parse(e.ts), e.curServMl);
      changed(e.ts);
    });

    this.bus.on('pour_completed', (e) => {
      // Clear the matching live pour even for a duplicate completion. An older
      // backfilled completion must leave the current pour and its face match intact.
      const monitorKey = monitorRefKey(e.monitor);
      const live = this.live.get(monitorKey);
      const matchingLive = live && Date.parse(e.ts) >= live.startedAtMs ? live : undefined;
      if (!live || matchingLive) this.live.delete(monitorKey);
      // A duplicate can clear its own samples, but never those of a newer live pour.
      const samples = !live || matchingLive ? this.samples.take(e.monitor) : [];
      if (refEnabled(e.monitor) && this.deduper.shouldRecord(e.monitor, e.volumeMl, e.ts)) {
        const tapId = resolveTapForRef(this.db, e.monitor);
        // The persisted twin check backs up the in-memory deduper, which is empty after a
        // restart while the cloud backfill replays already-recorded pours.
        if (tapId !== null && !findRecordedTwin(this.db, tapId, e.ts, e.volumeMl)) {
          const keg = getActiveKegForTap(this.db, tapId);
          if (keg) {
            // Attribution precedence (Pour Wall overhaul Phase 3): the tablet's ARMED
            // pourer wins (an explicit "I'm pouring now" at the kiosk, consumed one
            // pour per arming — see core/tabletArm.ts), then the tap's configured
            // default drinker (Phase 5 Task 0, admin pours management), else the pour
            // is born unclaimed for the public claim flow / admin reassignment.
            // Only a pour that finished AFTER arming is theirs — a late cloud backfill of
            // an older pour must not be credited to whoever is standing at the tablet.
            const armedDrinkerId = this.tabletArm?.consume(Date.now(), Date.parse(e.ts)) ?? null;
            const faceDrinkerId = matchingLive?.kegId === keg.id ? matchingLive?.faceDrinkerId : undefined;
            const tap = getTap(this.db, tapId);
            const { pour } = recordPourTx(this.db, {
              kegId: keg.id, ts: e.ts, volumeMl: e.volumeMl,
              durationMs: e.durationMs, source: e.source,
              drinkerId: armedDrinkerId ?? faceDrinkerId ?? tap?.defaultDrinkerId ?? null,
              quality: computePourQuality(samples),
            });
            const drinker = pour.drinkerId != null ? getUser(this.db, pour.drinkerId) : null;
            this.bus.emit('pour_recorded', {
              pourId: pour.id,
              tapId,
              tapNumber: tap?.number ?? 0,
              volumeMl: e.volumeMl,
              durationMs: e.durationMs ?? null,
              pourerName: drinker?.displayName ?? null,
              pourerPourCount: pour.drinkerId != null ? countPoursForDrinker(this.db, pour.drinkerId) : null,
              ts: e.ts,
            });
            if (armedDrinkerId !== null) {
              const beer = getBeer(this.db, keg.beerId);
              this.bus.emit('pour_attributed', {
                drinkerId: armedDrinkerId,
                pourId: pour.id,
                tapId,
                tapNumber: tap?.number ?? 0,
                beerName: beer?.name ?? null,
                volumeMl: e.volumeMl,
                pourCount: countPoursForDrinker(this.db, armedDrinkerId),
                ts: e.ts,
              });
            }
          }
        }
      }
      changed(e.ts);
    });

    this.bus.on('telemetry', (e) => {
      // Unconditional upsert (not get-or-create): Govee discovery emits are cached to
      // one per device, so this is what keeps a sensor row's last_seen fresh. Disabled
      // devices keep their last_seen but record no telemetry history.
      const mon = upsertMonitor(this.db, e.monitor);
      if (!mon.enabled) return;
      recordTelemetrySampled(this.db, mon.id, e.temp, e.humidity, e.ts);
    });

    this.bus.on('device_online', (e) => {
      this.online.set(monitorRefKey(e.monitor), true); changed(e.ts);
    });
    this.bus.on('device_offline', (e) => {
      this.online.set(monitorRefKey(e.monitor), false); changed(e.ts);
    });
  }

  /** The keg config this monitor's own device last reported (null until a
   * `volume_update` has arrived since boot). */
  deviceKegInfo(ref: MonitorRef): DeviceKegInfo | null {
    return this.deviceKeg.get(monitorRefKey(ref)) ?? null;
  }

  getTapStates(now: Date = new Date()): TapState[] {
    // Every consumer of `state_changed` re-derives this snapshot, and `pour_progress`
    // fires it many times a second during an active pour — so everything per-tap here is
    // batched into a fixed handful of all-taps queries instead of ~6 queries PER tap
    // (the observed ~200 queries/sec storm). Each batch query returns the exact rows the
    // old per-tap query did (see the helpers' doc comments); the derived numbers — and
    // the formulas in db/stats.ts / db/kegs.ts they're deliberately kept in sync with —
    // are untouched.
    const monitors = listMonitors(this.db);
    const taps = listTaps(this.db);
    const activeByTap = getActiveKegsByTap(this.db);
    const kickedByTap = getLatestKickedKegsByTap(this.db);
    const beersById = new Map(listBeers(this.db).map((b): [number, Beer] => [b.id, b]));
    // A tap with no on_tap keg still needs a KICKED presentation when its last keg was
    // kicked without a replacement — otherwise it reads as a generic empty tap on the
    // wall even though there's a specific "just kicked" beer to show drained/stamped.
    const kegByTap = new Map<number, Keg>();
    for (const tap of taps) {
      const keg = activeByTap.get(tap.id) ?? kickedByTap.get(tap.id);
      if (keg) kegByTap.set(tap.id, keg);
    }
    const lastPourByKeg = latestPourByKeg(this.db, [...kegByTap.values()].map((k) => k.id));
    // Rate-after-claim average (6a): over every rated pour of a BEER, any keg — one
    // grouped query for all beers (rated pours are a small subset of `pours`).
    const avgRatingByBeer = new Map(
      (this.db.prepare(`
        SELECT k.beer_id beer_id, AVG(p.rating) avg FROM pours p
        JOIN kegs k ON k.id = p.keg_id
        WHERE p.rating IS NOT NULL GROUP BY k.beer_id
      `).all() as { beer_id: number; avg: number | null }[])
        .map((r): [number, number | null] => [r.beer_id, r.avg]),
    );
    // "Next up" (6e): first queued (lowest-id, same row as ORDER BY k.id LIMIT 1)
    // on-deck keg's beer per tap, one grouped query.
    const nextUpByTap = new Map(
      (this.db.prepare(`
        SELECT k.tap_id tap_id, b.name name, MIN(k.id) FROM kegs k
        JOIN beers b ON b.id = k.beer_id
        WHERE k.status = 'on_deck' AND k.tap_id IS NOT NULL GROUP BY k.tap_id
      `).all() as { tap_id: number; name: string }[])
        .map((r): [number, string] => [r.tap_id, r.name]),
    );
    // Kegwall V2 wall numbers (tonight, last hour, 7-day burn), one grouped query over the
    // trailing week. `ts` is stored as ISO-8601 UTC, so string comparison orders correctly.
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const tonightSince = serviceDayStart(now).toISOString();
    const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
    const recentByKeg = new Map(
      (this.db.prepare(`
        SELECT keg_id,
               SUM(volume_ml) AS week_ml,
               SUM(CASE WHEN ts >= @tonight THEN volume_ml ELSE 0 END) AS tonight_ml,
               SUM(CASE WHEN ts >= @tonight THEN 1 ELSE 0 END) AS tonight_n,
               SUM(CASE WHEN ts >= @hour THEN 1 ELSE 0 END) AS hour_n
        FROM pours WHERE ts >= @week GROUP BY keg_id
      `).all({ week: weekAgo, tonight: tonightSince, hour: hourAgo }) as {
        keg_id: number; week_ml: number; tonight_ml: number; tonight_n: number; hour_n: number;
      }[]).map((r): [number, typeof r] => [r.keg_id, r]),
    );
    // Device-level: temp arrives once per physical Kegtron (recorded on port 0), so a
    // tap bound to port 2 reads its DEVICE's telemetry, not its port row's — queried
    // once per distinct physical device instead of once per tap.
    const tempByDevice = new Map<string, number | null>();
    const deviceTemp = (type: string, identifier: string): number | null => {
      const deviceKey = `${type} ${identifier}`;
      if (!tempByDevice.has(deviceKey)) {
        tempByDevice.set(
          deviceKey, latestTelemetryForDevice(this.db, type, identifier)?.temp ?? null,
        );
      }
      return tempByDevice.get(deviceKey)!;
    };
    return taps.map((tap) => {
      const keg = kegByTap.get(tap.id) ?? null;
      const beer = keg ? beersById.get(keg.beerId) ?? null : null;
      const mon = monitors.find((m) => m.tapId === tap.id);
      const key = mon ? monitorRefKey({ type: mon.type, identifier: mon.identifier, portIndex: mon.portIndex }) : null;
      const monitorPour = key ? this.live.get(key) : undefined;
      const live = monitorPour ?? this.simLive.get(tap.id);
      const lastPourRow = keg ? lastPourByKeg.get(keg.id) : undefined;
      const temp = mon ? deviceTemp(mon.type, mon.identifier) : null;
      const avgRating = beer ? avgRatingByBeer.get(beer.id) ?? null : null;
      const recent = keg ? recentByKeg.get(keg.id) : undefined;
      const remainingMl = keg ? computeRemainingMl(keg.volStartMl, keg.volDispensedMl) : 0;
      const kickDate = keg && keg.status === 'on_tap'
        ? projectKick({
          remainingMl, burnLast7DaysMl: recent?.week_ml ?? 0, dateTapped: keg.dateTapped, now,
        }).projectedKickDate
        : null;
      return {
        tapId: tap.id,
        tapNumber: tap.number,
        tapName: tap.name,
        beer,
        keg: keg
          ? {
              ...keg,
              levelPct: computeLevelPct(keg.volStartMl, keg.volDispensedMl),
              remainingMl,
            }
          : null,
        lastPour: lastPourRow ? { ts: lastPourRow.ts, volumeMl: lastPourRow.volumeMl } : null,
        pouring: live?.pouring ?? false,
        curServMl: live?.curServMl ?? null,
        ...(monitorPour ? { livePourId: monitorPour.livePourId } : {}),
        monitorOnline: key ? this.online.get(key) ?? true : false,
        hidden: tap.hidden,
        temp,
        avgRating: avgRating != null ? Math.round(avgRating * 10) / 10 : null,
        nextUpBeerName: nextUpByTap.get(tap.id) ?? null,
        tonight: { pours: recent?.tonight_n ?? 0, volumeMl: recent?.tonight_ml ?? 0 },
        lastHourPours: recent?.hour_n ?? 0,
        kickDate,
      };
    });
  }

  /**
   * Fire a SIMULATED pour on a tap over the live `/ws` feed — the wall's takeover reacts exactly as
   * it does to a real Kegtron pour, but NOTHING is recorded (no fake pour in the DB, no keg drain).
   * Used to validate takeover rendering + push latency on a real display: if the takeover appears
   * on the wall the instant this runs, the socket is healthy. Ramps `curServMl` 0 → 473 mL over a
   * few seconds, holds briefly, then clears. Overlays `simLive` (keyed by tapId) so it works even
   * before any device is bound. Returns the tap it ran on.
   */
  simulatePour(tapId?: number): { tapId: number } {
    const taps = listTaps(this.db);
    const target = tapId != null
      ? taps.find((t) => t.id === tapId)
      : (taps.find((t) => getActiveKegForTap(this.db, t.id) != null) ?? taps[0]);
    if (!target) throw new ValidationError('No tap available to test-pour');
    const id = target.id;
    // ONE test pour at a time, by design (this is a manual "is the socket healthy?" probe,
    // not a multi-tap simulator) — but the ramp/hold timers are shared, and only a ramp's
    // OWN completion path deletes its tap's `simLive` entry. Starting a new test pour must
    // therefore drop every previous overlay too, not just kill the timers: an interrupted
    // tap's `{pouring: true}` entry would otherwise linger until server restart, freezing a
    // phantom live pour on every wall. (The hold timeout is tracked and cleared for the
    // same reason, mirrored: a still-pending hold for THIS tap would fire mid-new-ramp and
    // briefly wipe the fresh overlay.)
    if (this.simTimer) { clearInterval(this.simTimer); this.simTimer = null; }
    if (this.simHold) { clearTimeout(this.simHold); this.simHold = null; }
    this.simLive.clear();
    const changed = () => this.bus.emit('state_changed', { scope: 'taps', ts: new Date().toISOString() });
    const TOTAL = 473; const STEP = 20;
    let ml = 0;
    this.simLive.set(id, { pouring: true, curServMl: 0 });
    changed();
    this.simTimer = setInterval(() => {
      ml = Math.min(TOTAL, ml + STEP);
      this.simLive.set(id, { pouring: true, curServMl: ml });
      changed();
      if (ml >= TOTAL) {
        if (this.simTimer) { clearInterval(this.simTimer); this.simTimer = null; }
        this.simHold = setTimeout(() => { this.simLive.delete(id); changed(); }, 1500);
        this.simHold.unref?.(); // don't keep the process/test event loop alive for the hold
      }
    }, 120);
    this.simTimer.unref?.(); // ditto for the ramp
    return { tapId: id };
  }
}
