import {
  type EventBus, type PowerState, type WakeSource,
} from './events.js';

const MOTION_EVENT_MIN_INTERVAL_MS = 5_000;

export interface PresenceZoneConfig {
  wallId: number;
  slug: string;
  screensaverAfterMinutes: number | null;
  offAfterMinutes: number | null;
}

interface Zone {
  cfg: PresenceZoneConfig;
  state: PowerState;
  timer: ReturnType<typeof setTimeout> | null;
  lastMotionEventAt: number; // motion_detected debounce, monotonic-ish via Date.now deltas
}

/** Per-wall display power state machine (presence spec Part A/A1). In-memory only —
 * a server restart resets every zone to 'active' (screens on is the safe default).
 * Pure timers + bus emission; reading walls from the DB and subscribing wake sources
 * is presenceAttach.ts's job so this stays unit-testable with fake timers. */
export class PresenceRegistry {
  private zones = new Map<string, Zone>();
  private holds = new Map<string, { id: string; timeout: ReturnType<typeof setTimeout> }>();

  // motion_detected debounce for GLOBAL wakes (slug === null) -- tracked separately from
  // each zone's own `lastMotionEventAt` so a single global wake (e.g. a pour on any tap,
  // presenceAttach.ts's `motion(null, 'pour')`) emits exactly ONE bus event, not one per
  // zone. Per-zone `lastMotionEventAt` is untouched by this and still debounces targeted
  // (non-null slug) wakes independently.
  private lastGlobalMotionEventAt = 0;

  constructor(private bus: EventBus) {}

  configure(zones: PresenceZoneConfig[]): void {
    const next = new Map<string, Zone>();
    for (const cfg of zones) {
      const prev = this.zones.get(cfg.slug);
      if (prev) { if (prev.timer) clearTimeout(prev.timer); prev.timer = null; }
      const zone: Zone = {
        cfg,
        state: prev?.state ?? 'active',
        timer: null,
        lastMotionEventAt: prev?.lastMotionEventAt ?? 0,
      };
      next.set(cfg.slug, zone);
    }
    for (const [slug, zone] of this.zones) {
      if (!next.has(slug) && zone.timer) clearTimeout(zone.timer);
    }
    this.zones = next;
    for (const [slug, hold] of this.holds) {
      if (!next.has(slug)) this.releaseHold(slug, hold.id);
    }
    for (const zone of this.zones.values()) {
      if (zone.state === 'active') {
        this.schedule(zone);
      } else if (zone.state === 'screensaver' && zone.cfg.offAfterMinutes !== null) {
        // Re-arm the pending off-timer for screensaver zones across reconfigure
        const { screensaverAfterMinutes: saver, offAfterMinutes: off } = zone.cfg;
        zone.timer = setTimeout(() => this.transition(zone, 'off'), (off - (saver ?? 0)) * 60_000);
      }
      // off zones stay put with no timer until next motion
    }
  }

  /** `sourceId` (Task 1): the motion-source registry entry that triggered this wake, if
   * any — threaded straight into the emitted `motion_detected` event so a consumer can
   * tell WHICH configured sensor fired without re-resolving it. Optional third param;
   * every pre-existing caller (pour/touch/webhook wakes) omits it and behaves exactly as
   * before. */
  motion(slug: string | null, source: WakeSource, sourceId?: string): void {
    const targets = slug === null
      ? [...this.zones.values()]
      : [this.zones.get(slug)].filter((z): z is Zone => z !== undefined);
    const now = Date.now();
    if (slug === null) {
      // A global wake still transitions every zone, but the bus event fires at most
      // once per debounce window -- one `motion(null, ...)` call used to loop zones and
      // emit an identical `{wallSlug: null}` event per zone (debounce windows clearing
      // in lockstep meant the loop below alone couldn't dedupe it).
      if (now - this.lastGlobalMotionEventAt >= MOTION_EVENT_MIN_INTERVAL_MS) {
        this.lastGlobalMotionEventAt = now;
        this.bus.emit('motion_detected', {
          wallSlug: null, source, sourceId, ts: new Date().toISOString(),
        });
      }
    }
    for (const zone of targets) {
      if (slug !== null && now - zone.lastMotionEventAt >= MOTION_EVENT_MIN_INTERVAL_MS) {
        zone.lastMotionEventAt = now;
        this.bus.emit('motion_detected', {
          wallSlug: slug, source, sourceId, ts: new Date().toISOString(),
        });
      }
      this.transition(zone, 'active');
      this.schedule(zone);
    }
  }

  setState(slug: string | null, state: PowerState): void {
    const targets = slug === null
      ? [...this.zones.values()]
      : [this.zones.get(slug)].filter((z): z is Zone => z !== undefined);
    for (const zone of targets) {
      if (zone.timer) { clearTimeout(zone.timer); zone.timer = null; }
      if (!this.holds.has(zone.cfg.slug)) this.transition(zone, state);
      // Deliberately no schedule(): an explicit state holds until the next motion.
    }
  }

  holdActive(slug: string, id: string, maxMs: number): boolean {
    const zone = this.zones.get(slug);
    if (!zone || this.holds.has(slug)) return false;
    const timeout = setTimeout(() => this.releaseHold(slug, id), maxMs);
    this.holds.set(slug, { id, timeout });
    this.transition(zone, 'active');
    this.schedule(zone);
    return true;
  }

  releaseHold(slug: string, id: string): void {
    const hold = this.holds.get(slug);
    if (hold?.id !== id) return;
    clearTimeout(hold.timeout);
    this.holds.delete(slug);
    const zone = this.zones.get(slug);
    if (zone) this.schedule(zone);
  }

  stateOf(slug: string): PowerState | undefined { return this.zones.get(slug)?.state; }

  snapshot(): Array<{ wallId: number; slug: string; state: PowerState }> {
    return [...this.zones.values()].map((z) => ({
      wallId: z.cfg.wallId, slug: z.cfg.slug, state: z.state,
    }));
  }

  stop(): void {
    for (const hold of this.holds.values()) clearTimeout(hold.timeout);
    this.holds.clear();
    for (const zone of this.zones.values()) {
      if (zone.timer) clearTimeout(zone.timer);
      zone.timer = null;
    }
  }

  /** (Re)arms the idle chain from "activity just happened". Only called for 'active'. */
  private schedule(zone: Zone): void {
    if (zone.timer) { clearTimeout(zone.timer); zone.timer = null; }
    if (this.holds.has(zone.cfg.slug)) return;
    const { screensaverAfterMinutes: saver, offAfterMinutes: off } = zone.cfg;
    if (saver !== null) {
      zone.timer = setTimeout(() => {
        this.transition(zone, 'screensaver');
        if (off !== null) {
          zone.timer = setTimeout(() => this.transition(zone, 'off'), (off - saver) * 60_000);
        }
      }, saver * 60_000);
    } else if (off !== null) {
      zone.timer = setTimeout(() => this.transition(zone, 'off'), off * 60_000);
    }
  }

  private transition(zone: Zone, state: PowerState): void {
    if (zone.state === state) return; // no-op ⇒ no event ⇒ no automation-action loops
    zone.state = state;
    this.bus.emit('display_power_changed', {
      wallId: zone.cfg.wallId, wallSlug: zone.cfg.slug, state, ts: new Date().toISOString(),
    });
  }
}
