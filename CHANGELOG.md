# Changelog

## [2.4.0](https://github.com/dlommm/Kegwall/compare/v2.3.0...v2.4.0) (2026-11-30)

### Features

* **kiosk:** add camera wake sensitivity and snapshot-based ignore zones ([6d663b4](https://github.com/dlommm/Kegwall/commit/6d663b4467a6e0bcb96b3ae7210ce354abda8c54))

### Bug Fixes

* **ui:** polish web layouts and isolate wall preview themes ([9d11ee3](https://github.com/dlommm/Kegwall/commit/9d11ee3e804952c44a2f22285287a290ab3b3839))

## Unreleased

### Added

- Set camera wake sensitivity per wall under **Displays & Presence → Sleep timers**. The default
  threshold is 5% of the camera frame outside any ignore zones.
- Take an on-demand camera snapshot from a connected kiosk and draw ignore zones over TVs or
  other sources of false wakeups. Zones affect motion wake only. The server keeps each snapshot
  in memory until the requesting administrator retrieves it or it expires. See the
  [native wall guide](docs/install/native-wall.md) for setup and troubleshooting.

### Fixed

- Keep admin section tabs, Wall Editor actions, notifications, accounts and supplier prices
  visible on narrow screens. The notification bell regains keyboard focus when you dismiss the
  panel with Escape.
- Keep each wall preview's theme independent of the admin shell and neighboring previews.
- Give mistyped admin URLs a recovery page that links back to Tonight.

### Changed

- Refine the guest menu, leaderboard, tablet sign-up, display pairing and face sign-in layouts.
  The menu uses a wider column on larger screens, and tablet sign-up supports keyboard submission.
- Load Analytics, Walls and Presence on demand to reduce the initial admin download.

## [2.3.0](https://github.com/dlommm/Kegwall/compare/v2.2.0...v2.3.0) (2026-11-29)

### Features

* **kiosk:** add native camera recovery, panel power and monitor enrollment ([f097721](https://github.com/dlommm/Kegwall/commit/f097721028f076163ba84f4286267ba2ab45db00))

### Bug Fixes

* **android:** publish an installable APK without a maintainer signing key ([8d39774](https://github.com/dlommm/Kegwall/commit/8d39774489a208ce968d85f3984c1b102bbd3de5))
* **ui:** make the admin ledger, pairing and leaderboard usable on phones ([a2c8dd7](https://github.com/dlommm/Kegwall/commit/a2c8dd7e30e2eb10a2e1c0af7ca73c3c6ea9931d))

### Release highlights

- Debian 13 native all-in-one kiosks now start Cage and Cog/WPE on the configured kiosk route. The private Cog build supports sandboxed, video-only camera access, and the browser validates frame delivery before reporting capture as healthy.
- Native installs provision a wall-scoped display agent automatically. On systems with a supported sysfs backlight, the agent dims, powers down, and restores the panel. Displays & Presence shows browser camera diagnostics and backlight power readback.
- Guests can scan the monitor QR, consent on their phone, and confirm at the monitor. The kiosk captures and saves three face templates while the phone reports progress and offers account access.
- The admin layout, keg ledger, Presence controls, Home Assistant setup, display pairing, phone leaderboard, and enrollment forms fit narrow screens more comfortably.
- GitHub releases include an installable Android APK without requiring a maintainer signing key. The fallback APK uses a runner-generated debug certificate. If the next APK uses a different certificate, uninstall the old APK and re-enter the kiosk URL after reinstalling.

## [2.2.0](https://github.com/dlommm/Kegwall/compare/v2.1.0...v2.2.0) (2026-11-28)

### Features

* add hands-free kiosk and selectable face models ([e6fbd0e](https://github.com/dlommm/Kegwall/commit/e6fbd0e066bff9315321e0c0e9f60335abc3c3cb))

### Documentation

* describe every 2.1.0 change in the changelog ([20bdc34](https://github.com/dlommm/Kegwall/commit/20bdc34e77c4dd945c66d2987ac8be517597579d))

### Build & CI

* accept a Docker Hub username from Actions secrets ([1f5dd2d](https://github.com/dlommm/Kegwall/commit/1f5dd2d1f3cc2aced436347bbcc707787e897c2b))
* promote only the newest stable container release ([ee8c26e](https://github.com/dlommm/Kegwall/commit/ee8c26ee2a7652140d823340fb7224f241d9b7a4))
* publish configured releases to Docker Hub ([493ab8f](https://github.com/dlommm/Kegwall/commit/493ab8f6dd00bdcfa587c524edf6658f2210fa09))

### Added

- A hands-free kiosk at `/kiosk/:slug` for non-touch all-in-one PCs such as the Dell
  OptiPlex 7770. It shows the tap wall, runs the configured clock screensaver, and
  uses the built-in webcam to wake the display. The Debian setup script runs Chromium
  in X11 and uses the presence agent to switch the panel off and on through DPMS.
  See the [all-in-one setup guide](docs/install/all-in-one.md).
- Automatic face attribution while exactly one tap on the wall is pouring. A clear
  match applies only to that live pour. An unmatched or ambiguous face follows the
  tap's usual attribution rules, and guests can claim unclaimed pours from the phone menu.
- An enrollment QR on the wall for new guests. The phone signs them up using its own
  camera over HTTPS and stores a face template without arming the taps. Display pairing
  returns the kiosk to its configured wall and preserves the phone-facing HTTPS address.
- A **Face model** setting under **Settings → Integrations and alerts → Face sign-in**.
  FaceRes is the default, MobileFaceNet is a lighter option, and FaceRes Deep is a
  heavier option for GPU-equipped kiosks. Kegwall serves the bundled models locally,
  preloads the selected model on the kiosk, and uses WebGL when available with a CPU fallback.

### Changed

- Face enrollment and matching use the selected model on the kiosk and on the phone.
  The database upgrade labels existing face templates as FaceRes. Guests need a fresh
  enrollment for each model they use, and switching back reuses previously saved
  templates. Removing face data deletes templates for every model. See
  [face sign-in and re-enrollment](docs/setup/face-sign-in.md#changing-models).
- The face scan requires one face in frame. An open kiosk refreshes its settings after
  a model change, and the server rejects uploads from a stale model to keep templates
  and probes compatible.
- The display agent sends its presence token in the authorization header and records
  a panel power state after its command succeeds.
- Repository ignore rules cover local assistant settings, credentials, planning notes,
  private reference files, and generated reports. The bundled face models and their
  license are included in the web build.
- The release workflow can publish the same amd64 and arm64 container image to GitHub
  Container Registry and Docker Hub once Docker Hub credentials are configured.

## [2.1.0](https://github.com/dlommm/Kegwall/compare/v2.0.0...v2.1.0) (2026-10-24)

Kegwall 2.1 is a polish release on top of the 2.0 redesign: the admin gets real contrast and
carries each beer's own color through every page, and the walls, kiosk, phone menu and
leaderboard put the beer on screen at full strength. No feature is removed.

**Before you upgrade:**

- The database gains a `kegs.kicked_at` column. It's added and backfilled automatically on
  start (from each kicked keg's last pour); there's nothing to run.
- Public pourers (`GET /api/public/pourers` and the kiosk's "Who's pouring") now include each
  person's last beer (name and color). Keg cost still never appears in any public response.

- **Fixed:** Insights "kegs kicked" counts kegs by the day they were kicked instead of kicked
  kegs that were poured from in the range.
- **Fixed:** a nearly empty keg with no recent pours reads "almost out" on Taps instead of a
  dash, shows under Tonight's "Next to kick", and is boarded first (not last) on the Departures
  look. The "Needs a swap" chip counts every tap that shows a Swap keg button.
- **Fixed:** Doctor names sources plainly ("Kegtron cloud", not `kegtron_cloud`), Automations
  reads "notify in the app" instead of "notify inApp", Notifications hides "Mark all read" when
  nothing is unread, and the swap wizard's steps no longer wrap.
- **Fixed:** walls with no paired screen show their address on Tonight, so identically named
  walls can be told apart.
- **Fixed:** at the end of a full pour on the Full and Tap Pull takeovers, the head now rises to
  the rim and spills over. A shorter pour no longer shows foam spilling over an empty rim.
- **Fixed:** the Dock takeover keeps the wall's header on screen: the wall shrinks toward the top
  to make room for each pour's bar instead of sliding up and off.
- **Fixed:** the phone menu's **Find yours** claim button is a full 44 px touch target again.
- **Changed:** the admin has real contrast: a dark frame, each page on a warm charcoal sheet, every
  list on its own lighter panel, and copper reserved for the one main action and for what is
  happening now. A strip of the beers on tap runs under the top bar.
- **Changed:** Tonight shows taps as glasses in the beer's true color with a foam line, a caution
  edge when low and an outline when kicked; to-dos are ranked by weight and the hours chart
  prints each hour's count.
- **Changed:** level bars are sight glasses with quarter marks, and the Classic look and every
  level bar use the beer's true color, with the words switching ink at the liquid line.
- **Changed:** Taps rows carry a tap-handle edge in the beer's color and open on click; the
  drawer opens on a band of that color and the page leads with pints left and taps needing a swap.
- **Changed:** Beers is a cellar ledger grouped **On tap**, **On deck** and **In the cellar**, with
  a dashed edge on a beer with no color set.
- **Changed:** People ranks pourers with tally marks colored by the beer they pour most, beside a
  strip of what they drink.
- **Changed:** Settings uses switches and styled selects, puts each group on its own panel and
  shows Save only once something changed. Monitors keeps Change tap in view and moves Unbind and
  Reset volume into a row menu; Automations' Delete moves into the rule's editor; Doctor lists
  down sources first.
- **Changed:** Insights charts share one style and make their point: the busiest weekday is
  labelled, keg depletion is one ranked list of kegs filled with their beer, the temperature chart
  shades the serving range, highlights read as sentences, and pours are grouped by night.
- **Changed:** Search finds taps and beers as well as pages. The notification panel opens with a
  sentence, marks severity by shape as well as color, and closes with Escape.
- **Changed:** Screens → Walls shows each wall as a small live TV of its own taps with a power
  light. The Wall Editor's preview hangs on a wall tinted by the leading beer, with a light that
  stays amber until you save. The pairing screen is readable from the couch, Presence shows each
  wall as a lamp, and Games reads as a specials board with the live game on top.
- **Changed:** the kiosk shows every tap handle in its beer's color, a flowing tap floods the
  screen with its beer, and the "Who's pouring" tabs carry each person's last beer.
- **Changed:** the leaderboard is a tally board: tally marks per pourer, a strip of their beers,
  the leader's row larger, and superlatives as sentences. It's still the one leaderboard.
- **Changed:** on the phone menu, each row's edge drains with the keg, the beer sheet opens on
  the beer's color, and there's one way to claim a pour.
- **Changed:** on the TV, a finished pour sweeps its beer across the takeover, the Dock bar fills
  as the ounces climb, Zen fills its disc with the featured beer, Tally strikes every fifth
  mark, and Chalkboard gets its own slate background.
- **Changed:** sign-in and first-run setup show the bar's taps as columns of beer at their levels.

## [2.0.0](https://github.com/dlommm/Kegwall/compare/v1.17.0...v2.0.0) (2026-10-23)

Kegwall 2.0 redraws every screen in one design language: the TV wall (14 looks, each showing
what's left as a picture and in pints), the pour takeovers, the admin, the Wall Editor, the phone
menu and the kegerator kiosk. No feature is removed and no stored data is migrated.

**Before you upgrade:**

- Every wall changes appearance: the looks are redrawn from their names. Stored wall settings are
  kept as they are, so reinstalling 1.17 brings every wall back unchanged.
- Custom CSS that targets the pre-2.0 wall class names (`.tap-card`, `.ledger-look` and the other
  per-look classes, `.wall-header`, `.ticker`, `.qr-overlay`) no longer matches. Use the
  `[data-look]`, `[data-tap-state]` and `[data-surface]` hooks; see
  [Customizing walls](docs/customization.md#selector-changes-in-20).
- Themes now change color only; every theme uses the Kegwall type (Big Shoulders Display and
  Atkinson Hyperlegible).
- The admin **Appearance** setting is gone: the admin is dark, or light when the device prefers it.

- **Changed:** the admin opens on **Tonight** instead of the dashboard: a sentence about the
  night, what needs doing, the last pour, every tap as a glass with servings left, pours by hour,
  screens, hardware, the next kegs to kick and the latest activity.
- **Changed:** the admin has a top bar instead of a sidebar: six destinations (Tonight, Taps &
  kegs, Beers, People, Screens, Insights), Search, the notification bell, Settings and an account
  menu. A destination's pages show as tabs under the bar; every existing admin address still
  works. On phones the destinations open from **Menu** as a sheet.
- **Changed:** one admin design, dark by default and light when the device prefers it.
- **Changed:** **Taps & kegs** is rebuilt. Taps is one table with what's left in servings, the
  kick forecast and the bound monitor, filter chips (needs a swap, due for cleaning) and a drawer
  per tap for cleaning, on deck and kicked history. Swapping a keg runs in a drawer that offers
  the tap's next-up keg and another keg of the same beer first. Kegs shows costs as numbers over
  one table with editing in a drawer; Suppliers lists each supplier's week at a glance beside its
  price book; Monitors says whether each device is receiving and maps each port to its tap.
- **Changed:** **Beers** is a library of cards with each beer's marker and where it is (on tap
  with its level, on deck, or in the library), with search and filters. The editor opens in a
  drawer with a live preview of the beer's marker.
- **Changed:** **Settings** lists its sections down the side (Taproom, Kegtron and sources,
  Integrations and alerts, System) with a line on what each holds; "Saved." appears as a short
  confirmation in the corner. Automations reads each rule as one sentence ("When a keg drops
  below 15%, notify in the app.") with an On, Off or Just ran state beside it and a switch to
  turn it off. Diagnostics leads with the connection doctor's verdict, and Notifications says
  how many are unread.
- **Changed:** **Insights** opens Analytics with a sentence about the range and KPIs set as
  large numbers; the range switch and tabs sit under it. Every pour says how many of tonight's
  pours have no name, and Logs counts the problems in the range.
- **Changed:** **People** names this month's leader, shows each pourer as a card with their pours
  and volume, and lists accounts with what each role can do. Adding and editing someone happens
  in a drawer that first asks whether it's an account or a pourer.
- **Changed:** pour takeovers are rebuilt. Full shows a glass filling from a stream of beer,
  Split slides a panel in the beer's color, Dock lifts the wall for a filling bar, Fill floods
  the screen, Spotlight lifts the pouring card, and Off keeps the wall still with a live
  counter on the pouring row. Every style handles several taps pouring at once, one lane each.
- **Changed:** the Chalkboard, Editorial, Neon, Terminal, Poster, Departures and Zen looks are
  redrawn from their names, each showing what's left as a picture and in pints: chalk tally
  gates, a magazine contents page with level rules, neon rings, ASCII gauges with the pour
  log, a festival line-up, a split-flap board sorted by kick time, and an orb.
- **Changed:** every part of a wall (rotation, leaderboard view, banners, game strip, pour
  takeovers, screensaver) scales with the screen the same way, so a 4K TV no longer needs
  the browser zoom workaround.
- **Changed:** the Classic, Ledger, Columns and Gallery wall looks are redrawn. Every card,
  row, column or plate is the keg itself, filled in the beer's color, with what's left stated
  in pints ("≈ 32 pints left") using the taproom's serving size. Classic picks its layout by
  tap count (large cards, two rows of cards, or board rows). **Existing walls on these looks
  change appearance on upgrade.**
- **Changed:** redrawn looks render on a fixed 1920 × 1080 layout scaled to the screen, so
  720p, 1080p and 4K TVs show the same composition with no white band at 720p and no
  overlapping names at 4K; text is never smaller than 22 px at 1080p.
- **Changed:** themes keep their colors, but secondary text and warning colors on redrawn
  looks are adjusted to meet WCAG contrast in every theme.
- **Changed:** TVs, phones and kiosks download only their own screen's code and styles. A wall
  now loads 88 KB of CSS instead of 230 KB, and 237 KB of JavaScript instead of 374 KB; the
  admin's styles load only with the admin.
- **Added:** the redrawn **phone menu**: the newest keg leads in its own color, search, style
  family chips (Light, Hoppy, Dark, Sour), one row per beer with the name on its own line, and a
  **beer sheet** with the description, rating, kick forecast and that tap's unclaimed pours.
- **Added:** the redrawn **kiosk**: bigger avatars and tiles for wet hands, and armed / pouring /
  done as one screen with a glass that fills by the measured volume.
- **Added:** sign-in and first-run setup in the admin look, with one progress bar across setup
  and the welcome wizard.
- **Added:** the **Wall Editor studio**: a rail of eight sections with a dot on each changed
  one, a live 16:9 stage of the wall's own taps (Wall / Live pour / Screensaver, Fit / 100%,
  page picker), a 14-look gallery with pictures, theme swatches, per-section Undo, Discard
  changes, and a prompt before leaving with unsaved changes.
- **Added:** **Screens** pages on the new template: Walls as cards (look, what it does, which
  paired screens show it, live view), Displays (**Pair a screen**, look and takeover overrides by
  name), Presence (zones, sleep timers, motion sources and webhook, each zone named by wall *and*
  address) and Games.
- **Added:** **Ctrl K** / **⌘K** opens Search from anywhere in the admin: type part of a page's
  name, arrow to it and press Enter. Editors and viewers never see admin-only pages there.
- **Added:** three pour takeover styles: **Tap Pull** (a handle swings, the glass fills and
  slides off), **Keg Drain** (the keg empties live, pints left count down) and **Game On**
  (the pour moves the pourer up a running game).
- **Added:** a **Cheers** finish for single full-screen pours, with the pourer's passport
  pour number.
- **Added:** opt-in **wall moments**: Just kicked, Just tapped and Pour milestones (the house's
  every-100th pour and each pourer's own hundreds).
- **Added:** two new wall looks: **Tap Handles** (each tap a handle in its beer's color with a
  sight glass; the pouring handle tips forward) and **Tally** (the night as a sentence, every
  keg's pints left as tally marks).
- **Added:** prices on the Chalkboard look when pricing is turned on.
- **Added:** the **Just Tapped** wall look, the default for new walls: the newest (or a
  pinned) keg fills half the screen in its own color, with the tap list beside it.
- **Added:** tap markers (the beer's color, initials and tap number) on every redrawn look;
  uploaded label art replaces the initials.
- **Added:** stable custom-CSS hooks: `[data-look]`, `[data-surface="wall"]`,
  `[data-tap-state]` and `[data-testid="tap-marker"]`.
- **Added:** every tap in the live wall feed now carries tonight's pours and volume (since
  4 am), pours in the last hour and a projected kick date, and the wall and menu payloads
  carry the taproom's serving size. None of it reveals keg cost.
- **Added:** current screenshots in the README and docs (every wall look, the pour takeovers,
  Tonight, Taps & kegs, Beers), generated from the app by `npm run docs:images`.
- **Removed:** the admin **Appearance** setting (Midnight Slate, Workshop, Console). A saved
  choice is ignored.
- **Fixed:** the phone menu's claim sheet was see-through on the default theme; every sheet is
  now opaque.
- **Fixed:** phone menu names squeezed into two-word lines beside the style and ABV columns.
- **Fixed:** the kiosk didn't say when it couldn't get the taps ready for a pourer.
- **Fixed:** a screen's look override accepted only 4 of the 14 looks and 6 of the 9 pour
  styles; choosing any other was rejected.
- **Fixed:** unpairing a screen happened on one click; it now asks first. Pairing codes are no
  longer shown to viewer accounts on the Displays page.
- **Fixed:** starting or ending a game failed silently; the error is now shown.
- **Fixed:** walls with the same name couldn't be told apart on the Presence page.
- **Fixed:** Analytics showed an average pour quality of **0** when no pour had a quality
  score; it now shows **—** and says there's no Kegtron quality data yet.
- **Fixed:** **Needs attention** listed one row per tap for the same problem (eleven "Tap N is
  due for a line cleaning" rows buried a source that was down). Each kind is now one row with one
  action, ranked problem, then caution, then information.
- **Fixed:** the end of a pour showed the last live reading instead of the recorded volume,
  which could be several ounces short when the last Kegtron packet lagged the final pour.
- **Fixed:** the Dock and Fill takeovers had no finish; Split's light panel broke dark themes.

For contributors:

- **Added:** `tests/e2e/touch.spec.ts` fails when any control on the phone menu, the beer sheet
  or the kiosk is smaller than 44 × 44 px.
- **Added:** `npm run lint:css` lists stylesheet rules for classes nothing renders (`--fix`
  deletes them); a test runs the same check, so CI fails on a dead selector.
- **Fixed:** the system stats test read the host's real `/var/run/reboot-required` and failed on
  any machine waiting for a reboot.
- **Added:** `npm run visual:contrast` renders every redrawn look in every theme and fails on
  any text below WCAG AA contrast.
- **Added:** a visual harness (`npm run visual:capture`, `npm run visual:diff`) that seeds a
  synthetic taproom, photographs every surface at TV, desktop, tablet and phone sizes, and
  pixel-diffs two runs. Plus `scripts/visual/wpe-probe.html` to check a display's browser engine.

## [1.17.0](https://github.com/dlommm/Kegwall/compare/v1.16.1...v1.17.0) (2026-10-22)

This release moves Kegwall to GitHub and turns the admin **Pours** page into a full pour history.
Installs from before the move need a one-time switch — see
[Moving an existing install to GitHub](docs/install/moving-to-github.md).

- **Changed:** source, releases, and the Docker image now live on GitHub —
  `https://github.com/dlommm/Kegwall`, release downloads on the Releases page, and the image at
  `ghcr.io/dlommm/kegwall` (`latest` + each version, amd64 + arm64).
- **Changed:** **Settings → System → Check for updates** reads the GitHub Releases feed and links
  each release's notes on github.com.
- **Changed:** the native installer and unattended-install ISO fetch from GitHub. Re-running the
  installer over an existing install re-points it at GitHub and refreshes release tags; the in-app
  updater now force-refreshes tags.
- **Added:** every release attaches the unattended-installer ISO (with a `.sha256`) and, once a
  signing key is configured, the tablet APK — `releases/latest/download/…` always resolves.
- **Added:** the **Pours** page lists every pour, newest first, with **Unclaimed only**,
  **Drinker**, and **From**/**To** filters applied on the server, **Load older pours** paging,
  relative times, and all-or-nothing bulk assign/unclaim. Every admin assignment is logged under
  the **Pours** source.
- **Added:** `PATCH /api/pours/drinker` for bulk assignment; `GET /api/pours` accepts
  `since`/`until`/`beforeId`.
- **Added:** the dashboard lists taps whose line-cleaning reminders are ignored, each opening that
  tap in **Taps & kegs**.
- **Changed:** admin pages show their own title and name the browser tab after the section; the
  mobile menu closes on **Escape** and on any navigation.
- **Fixed:** after a restart, the Kegtron cloud backfill no longer re-records pours already saved
  live, and a replayed older pour is never credited to whoever is signed in at the tablet.

## [1.16.1](https://github.com/dlommm/Kegwall/compare/v1.16.0...v1.16.1) (2026-09-25)

This patch makes the admin dashboard easier to scan and gives the mobile layout a quieter shell.

- **Changed:** temperature probes now share one dashboard summary card with humidity and warming
  details, while shorter summary cards stay aligned to their content.
- **Fixed:** admin screens no longer repeat the page title in both the top bar and page content.
- **Changed:** the dashboard activity card is a five-event preview; **Logs** and **Pours** remain
  the routes to full history and pour assignment.
- **Changed:** mobile admin navigation is tucked into an accessible menu that closes after a
  section is chosen. The desktop quick-nav remains available in the top bar.

## [1.16.0](https://github.com/dlommm/Kegwall/compare/v1.15.0...v1.16.0) (2026-09-25)

This release makes cleaning reminders reflect the keg on each line, brings unclaimed pours into the
admin workflow, and smooths out several admin and wall views.

- **Fixed:** empty, kicked, and archived taps no longer trigger line-cleaning reminders. A newly
  tapped keg becomes eligible again without losing the tap's cleaning history.
- **Added:** per-tap **Ignore reminders** and **Resume reminders** controls under **Taps & kegs**.
  Ignoring a reminder does not log a cleaning; dashboard cleaning actions open the relevant tap.
- **Added:** an admin **Pours** page for reviewing and assigning unclaimed pours, linked from the
  sidebar and dashboard. Its unclaimed filter is applied before the result limit and refreshes
  automatically, so older unclaimed pours remain available to admins instead of disappearing
  behind newer claimed activity. The public claim window remains 10 minutes.
- **Fixed:** guest claim prompts recover from transient load failures and explain when a pour is
  outside the public claim window; pour assignments no longer get overwritten by stale refreshes.
- **Changed:** dashboard triage links open the matching tap, leaderboard time ranges are selectable,
  and several admin views have clearer responsive layouts, chart units, and status ordering.

## [1.15.0](https://github.com/dlommm/Kegwall/compare/v1.14.3...v1.15.0) (2026-08-29)

The close-out of the 2026-08-28 full-application review: the two privacy decisions land (viewer
cost visibility becomes a setting; pairing codes expire), the queued performance batch ships, and
the remaining small fixes clear the backlog.

- **Added:** a new Pricing toggle — **"Show keg costs to viewer accounts"** (off by default).
  Viewer-role reads of the keg list, the on-deck queue, and the Analytics money KPIs
  (cost per pint, value on tap) now come back with owner cost/sourcing fields **blank** unless
  you opt viewers in. Editors and admins always see costs; public surfaces never did and still
  never do. *Behavior change:* a viewer account that could previously see keg costs no longer
  can until you flip the toggle.
- **Added:** display **pairing codes expire 15 minutes** after they're minted. A **New code**
  button on the Displays page (and `POST /api/displays/:id/regenerate-code`, editor role) mints
  a fresh one; already-paired screens keep their token and stay connected. Pairing-code values
  are also no longer written to the app log (the log is viewer-readable). *Upgrade note:* every
  unused code from before this release expires immediately — press New code before pairing an
  older display.
- **Fixed:** the Analytics page's **7d range now truly covers 7 days** — the KPI row and the
  busiest-hours heatmap were silently showing 30-day figures under the 7d switcher (the API
  didn't accept a 7-day window; now it does).
- **Fixed:** the dashboard's "today" numbers no longer **understate busy days** — the pours read
  pages past the API's 2,000-row cap instead of silently truncating.
- **Fixed:** automation **schedule rules ride out DST** — a rule set inside the spring-forward
  skipped hour fires right after the jump instead of never, and fall-back's repeated hour fires
  exactly once.
- **Fixed:** ingest hardening — a malformed or hostile Kegtron packet with an out-of-range port
  index is dropped instead of **minting phantom monitors** (Gen 1 MQTT ports 0–1, Kegtron Pro
  UDP ports 0–3), and routine per-datagram `source_status` chatter is throttled to once per 30s
  per source (state transitions still emit immediately).
- **Fixed:** a stalled WebSocket client (a wedged TV, a phone that walked out of range) can no
  longer **grow server memory unboundedly** — broadcasts skip sockets buffering over 1 MB; the
  client resyncs from the next snapshot when it recovers.
- **Changed (performance):** a batch aimed at Pi-class installs — settings are parsed once and
  cached instead of re-validated on every request and ingest packet; `getTapStates()` runs a
  fixed set of queries per snapshot instead of ~6 per tap per pour-progress packet (~200
  queries/sec during a pour, previously); pourer passports and the leaderboard use a new
  `pours(drinker_id, ts)` index instead of full table scans; login no longer blocks the event
  loop for ~100 ms of synchronous bcrypt; and wall displays skip re-rendering taps whose data
  didn't change in a snapshot, so kiosks run cooler.
- **Changed (internal):** six hand-rolled copies of the polling effect, the reconnecting
  WebSocket effect, and the `initials()` helper are now one `usePolledFetch`, one
  `useReconnectingSocket`, and one `initials()`. Test count grew to 2,815.

## [1.14.3](https://github.com/dlommm/Kegwall/compare/v1.14.2...v1.14.3) (2026-08-28)

Follow-up to v1.14.2's review wave: the settings page's last draft-eating remount, a smarter
re-login, and a large internal restructuring of the settings page, tablet page, API client, and
ingest sources (no behavior change from the restructuring — it exists so future fixes land in one
place instead of several).

- **Fixed:** saving one block on the Settings → Integrations tab (say, Home Assistant) no longer
  **discards unsaved drafts in the neighboring blocks** — a half-typed Govee API key or
  catalog.beer setting now survives a sibling's save. Relatedly, saving the Govee block no longer
  refreshed the catalog.beer block's state instead of its own.
- **Fixed:** when an expired admin session bounces you to the login page, a successful re-login
  now **returns you to the page you were on** (with the same query/filters) instead of the
  dashboard. The return-to parameter only ever accepts same-origin paths.
- **Fixed:** the settings page's *"Saved."* confirmation now clears itself after a few seconds
  instead of sitting there stale forever, and a freshly loaded page reflects the server's pricing
  settings consistently with every other group.
- **Changed (internal):** the 2,000-line settings page is now ten focused modules sharing one
  form/save hook and one masked-secret hook; the tablet page's face enrollment, face pipeline,
  and session tab are standalone units; the admin API client is split per domain behind one
  shared HTTP transport (the layer whose duplicated copy caused the same bug to need fixing
  twice, historically); and the BLE/MQTT ingest sources share their scanner-lease, connect/status,
  and device-anchor scaffolding instead of carrying three copies. Test count grew to 2,744.

## [1.14.2](https://github.com/dlommm/Kegwall/compare/v1.14.1...v1.14.2) (2026-08-28)

A hardening release from a full-application review: twenty-one fixes across pricing, ingest,
automation, notifications, the tablet, and the admin, plus one dependency security patch.

**Pricing & inventory**

- **Fixed:** the **per-beer markup override now actually applies.** The beer form's
  *Markup override %* (and the exclusive-supplier field) saved with a success message but was
  silently discarded by the API — a 0% override on a charity keg kept showing the globally
  marked-up price. Both fields now persist through create and edit; public menus and walls are
  unaffected (cost fields never leave the owner surfaces).
- **Fixed:** deleting a wall that a TV/display is still assigned to now returns a clear conflict
  naming the display(s) and saying to unassign them first, instead of a baffling
  *"Refers to a record that does not exist"*.

**Analytics**

- **Fixed:** the **daily pours chart buckets by your local calendar day**, not UTC — a 7 PM Friday
  pour no longer shows up as Saturday volume (same treatment the hour-of-day chart already had).
  The keg **kick-date projection** and **monthly spend**'s fallback month had the same
  UTC-off-by-one and are fixed with it.

**Kegtron ingest**

- **Fixed:** a UDP **bind failure no longer hangs every ingest source**. When the socket couldn't
  bind (port in use, bad bind address after a network change), startup waited forever and a
  settings save could hang with it; the source now reports itself down and everything else starts.
- **Fixed:** one failed multicast re-join no longer silences every FUTURE re-join failure — a
  transient adapter reset used to permanently disable that diagnostic.
- **Fixed:** the cloud connection's **reconnect backoff works again** when Kegtron's notify
  WebSocket persistently refuses connections: instead of hammering mdash.net with a
  request-per-second per device forever, retries back off 1s→60s as designed.
- **Fixed:** **pours no longer record twice** when a Kegtron Pro's Bluetooth advert arrives before
  cloud discovery — the BLE path kept every later pour on a shadow monitor while the cloud
  reported the same pour on the real one.
- **Fixed:** a background shadow poll that raced a live WebSocket update could roll device state
  backwards and **re-announce an already-recorded pour**; stale poll responses are now discarded.

**Motion, sensors & automation**

- **Fixed:** a GPIO motion process (`gpiomon`) that **dies after starting healthy** now flips the
  source to down with an accurate message instead of claiming *"gpiomon running"* forever while
  motion is dead.
- **Fixed:** **MQTT wildcard motion topics** (`zigbee2mqtt/+/occupancy`, `#`) now actually
  trigger — they subscribed fine and reported healthy, but every delivered message was dropped by
  an exact-match lookup.
- **Fixed:** Govee polling no longer starts a second overlapping poll when a slow network makes
  one run long — no more duplicate telemetry rows and doubled API traffic at the worst time.
- **Fixed:** a multi-port Kegtron dropping offline sends **one** "Monitor offline" notification
  (and one recovery), not one per port — up to four duplicates per event before.
- **Fixed:** notification sends **stop retrying permanently-failing webhooks** (bad URL, revoked
  token — 4xx) and back off five times harder when rate-limited (429). This also closes the one
  path that could deliver a duplicate external notification.

**Tablet & phone menu**

- **Fixed:** tapping **"tap to stay"** in the last split-second of the done-screen countdown can
  no longer lose the race against auto-sign-out and leave the tablet claiming *"You're up"* while
  the server has already signed you out (the next pour went unattributed).
- **Fixed:** double-tapping **"Join & claim"** no longer creates two identical drinker profiles.
- **Changed:** the tablet's A–Z jump rail, signup color swatches, and the claim sheet's rating
  stars and tags now meet the **44px touch-target** minimum (the rail letters widen and stretch to
  fill the rail's height); the decorative A–Z rail is also removed from the keyboard focus order
  for screen-reader correctness.

**Admin**

- **Fixed:** the wall editor's save can no longer **half-apply**: wall settings save first, and if
  the device assignment then fails the editor says exactly what saved and what didn't, keeps the
  retry available, and never claims nothing happened while TVs already re-rendered.
- **Fixed:** the Presence page's display-power and camera-motion toggles no longer **revert a
  colleague's concurrent wall edits** — they re-fetch the wall's current config immediately before
  writing and change only the fields they own.
- **Fixed:** a **password change now signs out that user's other sessions** (your own current
  session survives changing your own password) — a stolen cookie no longer works for the rest of
  its 30-day life after a reset. Expired session rows are also swept on login instead of
  accumulating forever.
- **Fixed:** simulating a test pour on a second tap no longer leaves the first tap frozen mid-pour
  on every wall until restart.

**Security**

- **Fixed:** patched the `fast-uri` host-confusion advisory (GHSA-7p8r-x3mc-p8w7) via a dependency
  refresh; `npm audit` for production dependencies is clean.

## [1.14.1](https://github.com/dlommm/Kegwall/compare/v1.14.0...v1.14.1) (2026-08-05)

- **Fixed:** **UDP silence is now reported instead of hidden.** A bound socket that heard nothing
  kept claiming `listening on 0.0.0.0:50505` forever, so a Kegtron that moved to another VLAN, a
  container recreated without host networking, or a device with UDP streaming switched off all
  looked identical to a quiet wall. A powered Kegtron Pro broadcasts ~1/sec even when idle, so
  silence is never normal: after three minutes with no packet the source now reports itself
  **down** in Analytics → Ingest sources, and says which failure it is — *"no packet has EVER
  arrived since bind"* (topology: VLAN, Docker bridge, device toggle) vs *"no packets for N
  minutes"* (a dropped membership, or a device that stopped).
- **Fixed:** the 60-second multicast **re-join failure is no longer swallowed**. A single failed
  re-add ejects the process from group `239.50.50.50` until restart; it now logs an error and
  marks the source down instead of failing silently while the UI still showed green.
- **Added:** one log line per start recording whether the multicast group was actually joined, so
  `docker logs kegwall 2>&1 | grep kegtron_udp` answers "did it bind, and did it join?" without
  any UI access.
- **Changed:** the **UDP packet coverage** panel falls back to the full 14-day retention window
  when the last 24 hours are empty (and says so), distinguishing a stream that died days ago from
  one that never worked. Its empty state also notes that counts are buffered in memory and flushed
  once a minute, so a server restarting more often than that never persists one.

## [1.14.0](https://github.com/dlommm/Kegwall/compare/v1.13.0...v1.14.0) (2026-08-04)

- **Added:** suppliers keep **opening hours per day**. The single free-text Hours field is now a
  weekly grid — tick a day to open it, set its opening and closing time, untick for *Closed* — with
  a **Copy to all** button that stamps one day's times across the week, plus a free-text note line
  for what a grid can't say ("call ahead", "closed public holidays"). Supplier cards collapse days
  that share hours into runs (`Mon–Fri 9 AM–5 PM · Sat 10 AM–2 PM · Sun Closed`) and show a live
  **OPEN NOW / CLOSED** badge. No migration: the week is stored as JSON in the existing `hours`
  column, and a pre-existing free-text value keeps rendering as the hours note until the grid is
  filled in.
- **Added:** **any monitor can be disabled**, not just Govee sensors — for hardware that reports in
  but belongs to another location. A disabled device keeps its card (greyed, `DISABLED` badge) so
  it can be turned back on, but it stops feeding the system entirely: no volume updates, no pours
  recorded, no temperature/humidity history, and no charts on Analytics. Its last-seen still
  updates, so a muted device stays distinguishable from a dead one.
- **Changed:** the Analytics **Temps** tab charts **every** temperature sensor at once — one titled
  section per device (Kegtron Pro probe and Govee sensor alike), each with its own temperature and
  humidity plot — replacing the picker that only ever showed one. A keezer and a cellar sensor can
  now be read side by side. Devices are titled with their friendly name (set with **Rename** on the
  Monitors page, which has always worked for Govee sensors too).
- **Fixed:** the analytics temperature chart's Y axis labelled bare rounded numbers (a meaningless
  "0…6" scale) regardless of the units setting. It now labels real degrees in your units — `4°C` /
  `39°F`.

## [1.13.0](https://github.com/dlommm/Kegwall/compare/v1.12.0...v1.13.0) (2026-08-04)

- **Changed:** temperature and humidity are now shown as **separate readings** everywhere they used
  to be crowded together. On the dashboard sensor card, humidity is its own labeled line instead of
  a `· 45% RH` suffix on the temperature; on the wall a Govee sensor renders a temperature chip
  **and** a separate humidity chip; and the analytics dual-Y-axis chart is split into **two stacked
  charts** (temperature in °C/°F, humidity on its own 0–100% scale).

## [1.12.0](https://github.com/dlommm/Kegwall/compare/v1.11.1...v1.12.0) (2026-08-03)

- **Added:** a **Kegs** admin page (admin-only). Lists every keg — on tap now plus all past
  (kicked/archived/on-deck) — with beer, tap, size, tapped date, cost and supplier, filterable by
  status. Each keg's **cost, supplier, deposit, and purchase date are editable after the fact**, so
  you can add a supplier to a keg that was tapped without one (the swap wizard only set those at tap
  time). `PATCH /api/kegs/:id` now accepts `supplierId`/`depositCents`/`purchasedAt`, and a new
  admin `GET /api/kegs/history` backs the page.
- **Added:** **tax-included** menu pricing. A new *Sales tax %* in Settings → Pricing folds sales
  tax into the displayed per-pint price (`cost × markup × (1 + tax)`, rounded), so the number shown
  is what the customer pays (0 = pre-tax, the default). Owner cost still never leaves the server.

## [1.11.1](https://github.com/dlommm/Kegwall/compare/v1.11.0...v1.11.1) (2026-08-03)

- **Fixed:** "Restart kiosk display" is fast again — the native wall unit gained `TimeoutStopSec=5s`
  + `KillMode=mixed`, so a restart no longer waits systemd's 90-second stop-timeout for `cage`
  (which ignores SIGTERM) before killing it. Restarts now take a few seconds.
- **Docs:** backfilled detailed bullets for v1.8.0–v1.11.0, and codified that every release's
  changelog entry must be detailed (not a bare header) — see `CONTRIBUTING.md`.

## [1.11.0](https://github.com/dlommm/Kegwall/compare/v1.10.2...v1.11.0) (2026-08-03)

- **Added:** a live **Test pour** (Settings → System → Display). It fires a simulated pour over the
  `/ws` feed so the wall's takeover animation plays on the real screen — nothing is recorded (no
  database pour, no keg drain). A one-click check that a display is live and the takeover renders;
  if it appears instantly, the socket is healthy.
- **Added:** the native installer auto-sets the system **timezone from geo-IP** so the wall clock
  and logs use local time — only when the box is still on the UTC default, and overridable anytime
  with `sudo timedatectl set-timezone <Area/City>`.

## [1.10.2](https://github.com/dlommm/Kegwall/compare/v1.10.1...v1.10.2) (2026-08-03)

- **Fixed:** `--with-ble` now reliably powers on the Bluetooth adapter — it sets BlueZ
  `AutoEnable=true` (persists across reboots; some Intel NUCs ship it off) and powers the adapter on
  immediately, so the BLE scanner no longer waits forever on `WAITING FOR BLUETOOTH ADAPTER (STATE:
  POWEREDOFF)`. Docs cover enabling BLE after an unattended install, including the `cap_net_raw`
  capability grant the scanner needs.

## [1.10.1](https://github.com/dlommm/Kegwall/compare/v1.10.0...v1.10.1) (2026-08-03)

- **Fixed:** the first-run **setup token** is now printed in your SSH session at the end of an
  unattended install (and read from `/opt/kegwall/data/setup-claim-token`) instead of leaving you
  to hunt for it.
- **Fixed:** the **mouse cursor** is hidden on the wall page via `cursor: none` on the document
  root, so no pointer shows under cog/WPE or chromium (the earlier scoped rule and `cage -d` didn't
  hide it).

## [1.10.0](https://github.com/dlommm/Kegwall/compare/v1.9.0...v1.10.0) (2026-08-03)

- **Added:** a **turnkey unattended installer ISO** (amd64). Flash a USB, boot a bare mini-PC, and
  it installs Debian + Kegwall with no interaction: guided whole-disk install that auto-targets the
  **largest fixed disk** (never a USB or the boot medium), a **WiFi** SSID/passphrase prompt only
  when there's no wired link, SSH enabled, a **forced password change** on first login, then the
  Kegwall install runs on that first SSH login. Silent branded boot (GRUB hidden, Plymouth logo +
  spinner). The app is **not** baked into the ISO — it's pulled fresh at first boot, so an old ISO
  still installs the latest Kegwall. Built and **versioned in CI**, published to the package
  registry (`latest` + a version-stamped filename). See
  [docs/install/unattended-debian.md](docs/install/unattended-debian.md).
- **Added:** a default **`main` wall** is seeded on first server start, so a fresh install's
  `/wall/main` resolves and renders immediately instead of showing a not-found page.

## [1.9.0](https://github.com/dlommm/Kegwall/compare/v1.8.0...v1.9.0) (2026-08-03)

- **Changed:** the **native wall client is now cog / WPE WebKit** (`pi-install.sh --native-wall`),
  rendering the existing web wall in a lightweight engine on the cage compositor — smaller
  footprint, faster boot, no chromium churn, and no second UI to maintain. It replaces the earlier
  flutter-pi scaffold (now shelved). A display-mode marker (`/etc/kegwall/display-mode`) plus
  `GET /api/system/urls` `displayMode` let the server/operator tell native vs chromium, and the
  native wall auto-starts after setup. See
  [docs/install/native-wall.md](docs/install/native-wall.md).
- **Fixed:** the mouse cursor is hidden on the wall page.

## [1.8.0](https://github.com/dlommm/Kegwall/compare/v1.7.2...v1.8.0) (2026-08-03)

- **Added:** the wall editor's live preview is **resizable** — Compact / Large / Max / Stacked
  presets (a per-user preference, persisted; never counts as an unsaved edit), so the preview is no
  longer stuck at a small fixed size.
- **Added:** a native display path (`--native-wall`) with a **display-mode marker** so the
  server/operator can tell which client a screen runs. (The native client itself became cog / WPE
  in v1.9.0.)
- **Docs:** backfilled the CHANGELOG with real detail for every prior version, added a docs index,
  and codified the rule that docs, changelog, and wiki move with every change.

> Entries from v1.7.2 down to v0.7.1 were backfilled from the git history on 2026-08-02
> (the automated `feat:`/`fix:` bodies hadn't been captured into the file). Every version is now
> described. Newer versions are appended automatically by semantic-release from conventional commits.

## [1.7.2](https://github.com/dlommm/Kegwall/compare/v1.7.1...v1.7.2) (2026-08-02)

- **Fixed:** the `wall-native` CI job runs `flutter analyze --no-fatal-infos` and the Dart clears
  its dangling-doc-comment and deprecated-`.alpha` lints, so info-level lints no longer fail the
  Flutter build.

## [1.7.1](https://github.com/dlommm/Kegwall/compare/v1.7.0...v1.7.1) (2026-08-02)

- **Fixed:** dropped the HSTS and `upgrade-insecure-requests` response headers — on a plain-HTTP
  LAN deployment the browser upgraded every asset request to `https://` and got
  `ERR_CONNECTION_REFUSED`, leaving a blank page (and HSTS stuck for a year). Both headers are
  HTTPS-only and were never appropriate for the default install.

## [1.7.0](https://github.com/dlommm/Kegwall/compare/v1.6.0...v1.7.0) (2026-08-02)

- **Added:** native flutter-pi wall client scaffold (`apps/wall-native`, sub-project B,
  milestone 1) — runtime config + display token, data models, a reconnecting REST + WebSocket
  data layer, the theme/token port with per-wall UI scale, the Classic look, and a CI build job.
  Source-only preview; see [docs/install/native-wall.md](docs/install/native-wall.md).

## [1.6.0](https://github.com/dlommm/Kegwall/compare/v1.5.0...v1.6.0) (2026-08-02)

The big WebUI redesign, plus amd64 / mini-PC support.

- **Added — wall editor:** toolbar with dirty state + Save-to-TVs, a live inline draft preview
  (no save round-trip), settings search, pour simulation across takeover styles, and a Display Fit
  section (screen size / resolution / UI-scale with a recommended-scale helper). Label art now
  renders on every wall look.
- **Added — dashboard:** a NEEDS ATTENTION triage card, per-stat trends (pours sparkline, on-tap
  pills + next-kick, failing sources), a dedicated SERVER HEALTH card (CPU/RAM/disk), per-sensor
  warming alerts, and inline kick forecasts with a Swap chip.
- **Added — taps & beers:** days-to-kick timeline, cleaning meter, on-deck Swap-now on critical,
  and beer lookup chips / status column with a label-art add chip.
- **Added — analytics:** a 9-tab Grafana-style hub with real-data history tables (pours, beers,
  pourers, sensors, kegs), per-dataset CSV export, and admin-only keg-cost + monthly-spend tables.
- **Added — cost & pricing:** suppliers + a derived price book, keg cost/supplier/purchase
  tracking, a per-beer markup override, and a public per-pint menu price. Owner cost is enforced
  server-side and never leaves the box on any public endpoint.
- **Added — admin & games:** People page (Users + Pourers merged), sentence-card automations,
  logs "show similar · N", a doctor Run-all verdict banner, backdated line-cleaning, a 100-game
  catalog with session lifecycle, a live wall GAME STRIP, a pre-game setup sheet, and game winners
  posting to the single house leaderboard as a week-long trophy.
- **Added — tablet & menu:** RECENT jumbo tiles + A–Z rail, big-roster name search, a FACE SIGN-IN
  chip, a sticky bottom claim bar, New / Almost-gone filters, and a medal-podium leaderboard.
- **Added — amd64 / mini-PC:** x86 CPU temperature (hwmon coretemp/k10temp) + RAPL package watts,
  an arch-agnostic native installer, and Debian 13 mini-PC docs.
- **Fixed:** new keg/beer cost fields made optional to clear web-tsconfig-only type errors; the
  `/admin/users` route stays admin-guarded after the People merge.

## [1.5.0](https://github.com/dlommm/Kegwall/compare/v1.4.0...v1.5.0) (2026-08-02)

- **Added:** an optional Home Assistant step in the first-run wizard, an `/admin/home-assistant`
  route + `HaSetupWizard`, and a `POST /api/doctor/mqtt` one-shot broker connection test
  (editor-gated) so MQTT credentials can be verified before saving.

## [1.4.0](https://github.com/dlommm/Kegwall/compare/v1.3.0...v1.4.0) (2026-08-02)

- **Added:** per-display token pairing (sub-project A). A browser pairing gate mints a per-display
  token on pair (hashed like session tokens) and attaches it to fetch/ws; wall, menu, leaderboard,
  passport and `/ws` reads can be gated behind it via an enforce flag.
- **Fixed:** logged-in staff pass the display-token gate without pairing.

## [1.3.0](https://github.com/dlommm/Kegwall/compare/v1.2.0...v1.3.0) (2026-08-02)

- **Added:** a first-run setup claim token + configurable listen host, Secure cookies over HTTPS
  with an explicit session `maxAge`, and a helmet Content-Security-Policy.
- **Fixed (security hardening pass):** SSRF outbound guard blocks CGNAT/multicast/reserved ranges
  and rejects redirects on the ntfy/Discord/Slack/Pushover senders; broker addresses redacted from
  errors; rate-limits on tablet disarm, session join/end and uploads; theme-override key/value
  validation; `mqtt_publish` topic validation (no wildcards/reserved/control chars); `labelImage`
  restricted to `/labels` paths; backup integrity-check + timestamped `.bak`; public/presence
  endpoints strip `costCents`/`hidden` and use a timing-safe bearer token with a claim window.

## [1.2.0](https://github.com/dlommm/Kegwall/compare/v1.1.0...v1.2.0) (2026-08-02)

- **Added:** a Displays & Presence hub (zones + display-power panels), a motion-source registry
  with per-source MQTT match rules, GPIO PIR (via `gpiomon`) and BLE BTHome motion transports on
  the shared scanner, and a webhook panel with per-source Home Assistant snippets.
- **Fixed:** working webhook URLs + disabled-source visibility, GPIO child-event lifecycle guards,
  and JSON match rules now reject array payloads.

## [1.1.0](https://github.com/dlommm/Kegwall/compare/v1.0.0...v1.1.0) (2026-08-01)

- **Added:** face sign-in — on-device face matching (`@vladmandic/human` with self-hosted model
  assets, cosine matching with ambiguity-silent best-match), tablet enrollment with one-tap confirm
  arming, per-drinker face-data management + delete, `faceSignIn` settings (enable gate + match
  threshold), and a `face_embeddings` table with a per-drinker cap.
- **Fixed:** face pipeline tears down on screen change / feature disable, honest enrollment
  outcomes (stale-cancel race, save verification, camera-error state), and an abortable pipeline
  start that closes the live-camera window during model load.

## [1.0.0](https://github.com/dlommm/Kegwall/compare/v0.15.1...v1.0.0) (2026-08-01)

Kegwall 1.0 — the presence & display-power framework (breaking release).

- **Added:** a per-wall display-power state machine; server-driven screensaver / screen-off stages
  on both walls and the tablet with a wake tap; camera frame-differencing motion input; a
  zero-dependency display agent (systemd unit + docs) for real DPMS/backlight power-off; MQTT and
  webhook motion sources; motion / display-power automation triggers with a `wall_scope` condition
  and a `display_power` action; and `display_power` events published to HA/MQTT and streamed over
  `/ws` with connect replay.
- **Fixed:** global-wake dedupe, stale soft-off fallback, webhook-token masking, SSE stream reaping
  on app close, and screensaver zones re-arming their off-timer across reconfigure.

## [0.15.1](https://github.com/dlommm/Kegwall/compare/v0.15.0...v0.15.1) (2026-08-01)

- **Fixed:** a periodic multicast re-join keeps Kegtron UDP pours flowing through switches that do
  IGMP snooping.

## [0.15.0](https://github.com/dlommm/Kegwall/compare/v0.14.1...v0.15.0) (2026-08-01)

- **Added:** a persistent UDP receipt timeline + a raw-packet ring buffer in the doctor, so
  Kegtron ingest can be diagnosed after the fact.

## [0.14.1](https://github.com/dlommm/Kegwall/compare/v0.14.0...v0.14.1) (2026-08-01)

- **Fixed:** the doctor's UDP listen check counts real packets only and shows the raw datagrams.

## [0.14.0](https://github.com/dlommm/Kegwall/compare/v0.13.0...v0.14.0) (2026-08-01)

- **Added:** host-health history + a wall server-stats strip, a kiosk-restart button, and
  scale-to-fit for the TV wall.

## [0.13.0](https://github.com/dlommm/Kegwall/compare/v0.12.0...v0.13.0) (2026-07-31)

- **Added:** a tabbed Settings page (General / Sources / Integrations / System).

## [0.12.0](https://github.com/dlommm/Kegwall/compare/v0.11.3...v0.12.0) (2026-07-31)

- **Added:** live update progress in the Settings banner + settings-button cleanup.
- **Fixed:** kiosk clients auto-reload when the server updates to a new release.

## [0.11.3](https://github.com/dlommm/Kegwall/compare/v0.11.2...v0.11.3) (2026-07-31)

- **Fixed:** wall config changes push to open wall clients (`walls_changed` over WS).

## [0.11.2](https://github.com/dlommm/Kegwall/compare/v0.11.1...v0.11.2) (2026-07-31)

- **Fixed:** the installer's BLE branch unblocks and enables the Bluetooth adapter.

## [0.11.1](https://github.com/dlommm/Kegwall/compare/v0.11.0...v0.11.1) (2026-07-31)

- **Fixed:** grant `cap_net_bind_service` when the installer's port is below 1024.

## [0.11.0](https://github.com/dlommm/Kegwall/compare/v0.10.0...v0.11.0) (2026-07-31)

- **Added:** an interactive Raspberry Pi installer with cage kiosk / tablet modes and
  OS-update + reboot systemd units, a first-run wizard, dashboard host monitoring, a Kegtron Pro
  BLE pour fallback (`pro_ble` source), wall auto-assign, and a menu admin link.

## [0.10.0](https://github.com/dlommm/Kegwall/compare/v0.9.0...v0.10.0) (2026-07-31)

- **Added:** Node 24 LTS across the stack.
- **Fixed:** React 19.2.8 + react-router 8; pinned `tar`/`glob`/`minimatch`/`brace-expansion` via
  npm overrides.

## [0.9.0](https://github.com/dlommm/Kegwall/compare/v0.8.2...v0.9.0) (2026-07-31)

- **Added:** Raspberry Pi deployment with one-click in-app updates.

## [0.8.2](https://github.com/dlommm/Kegwall/compare/v0.8.1...v0.8.2) (2026-07-30)

- **Fixed:** corrected the UDP wire facts in the doctor message and the Unraid compose notes.

## [0.8.1](https://github.com/dlommm/Kegwall/compare/v0.8.0...v0.8.1) (2026-07-30)

- **Fixed:** the Unraid compose file defaults to host networking so Kegtron UDP pours arrive.

## [0.8.0](https://github.com/dlommm/Kegwall/compare/v0.7.2...v0.8.0) (2026-07-30)

- **Added:** the Android tablet kiosk APK, built by CI on every release.

## [0.7.2](https://github.com/dlommm/Kegwall/compare/v0.7.1...v0.7.2) (2026-07-30)

- **Fixed:** poll for the MQTT round trip in the `mqtt_publish` action test (flake fix).

## [0.7.1](https://github.com/dlommm/Kegwall/compare/v0.7.0...v0.7.1) (2026-07-30)

- **Fixed:** trigger the registry-image pipeline for release tags explicitly (semantic-release's
  `[skip ci]` release commit was otherwise leaving tags without an image).

## [0.7.0](https://github.com/dlommm/Kegwall/compare/v0.6.0...v0.7.0) (2026-07-30)

- **Added:** Govee sensors are first-class devices now. Each discovered sensor becomes
  a real monitor row: a card on the Monitors page (rename, Enable/Disable — disabling
  stops its cloud polling entirely and drops its wall chip, while the card stays for
  re-enabling), readings persisted to the telemetry store, and a per-sensor
  temperature/humidity chart in Analytics next to the Kegtron devices. The wall-chip
  endpoint hides disabled sensors. **Removed:** the internal `govee.names` settings
  map (it never had a UI) — sensor names now live on the Monitors page.
- **Added:** hidden taps. A per-tap "Hide from wall & menu" toggle (Taps admin) drops
  the tap from the public wall, QR menu, and Home Assistant (existing entities are
  tombstoned automatically) while it stays in the admin with a HIDDEN badge — for
  multi-port Kegtrons with fewer kegs than ports.

## v0.6.0 — 2026-07-29

The last hand-cut release: from here on, releases are automated — conventional commits
on main drive semantic-release (version, changelog entry, tag, GitLab release), and the
tag pipeline publishes the registry image as the version tag + `latest`.

- **Added:** Kegtron devices are now first-class. Monitor ports group into physical
  devices everywhere: the admin Monitors page shows one card per device (editable
  device name, firmware/online, one WiFi check, one temp/humidity panel) with a port
  table where each port still binds to a tap; the Analytics temperature picker lists
  one entry per device instead of one identical option per port; Home Assistant gets
  one discovery device per physical Kegtron (anchored on the port-0 row so common-case
  topics/unique_ids don't move) instead of N null-temp clones; and the cleaning-due
  automation fires once per device, not once per port.
- **Fixed:** temperature now reads device-wide. Kegtron reports temp once per device
  (always recorded against port 0), so taps bound to ports 1-3 showed nothing — the
  wall header, dashboard keg-room card, telemetry endpoints, and HA state payloads now
  resolve the whole device's telemetry.
- **Added (breaking):** device→wall assignment (`wall_devices`, migration 011). Each
  wall is assigned specific Kegtron devices and shows only taps bound to their ports;
  a device can feed multiple walls. **Strict: a wall with no assigned devices shows NO
  taps — after upgrading, open each wall in the editor and check its devices, or your
  TVs render an empty wall.** The wall editor gains a Devices panel; hand-picked pages
  now choose within the assigned devices' tap pool.
- **Removed (breaking):** the Locations feature (migration 010 drops the `locations`
  table and every `location_id` column — stored location data is deleted). The admin
  sidebar switcher and the Locations half of the Displays page are gone; Displays and
  pairing are unchanged. Wall/device assignment replaces room scoping.
- **Changed:** Home Assistant entity topology — per-port temp/humidity entities for
  ports > 0 are no longer published. Retained discovery configs from a pre-upgrade
  process aren't auto-tombstoned; if stale HA entities linger, delete their retained
  `homeassistant/sensor/kegtron_monitor_*/config` topics on the broker once.
- **Fixed:** a fresh install with no API keys no longer boots into auto-created error
  notifications — a source that is merely *unconfigured* (Kegtron cloud / Govee key not
  set) now logs its unhealthy status as a warning; real failures of configured sources
  still error and notify.
- **Added:** the keg swap wizard's Size / Starting volume fields now prefill from what
  the bound Kegtron device itself reports (the keg size and starting volume set in
  Kegtron's own app arrive on every volume update), falling back to the beer's last keg
  as before; a note flags device prefills. Both mL inputs also show a live "≈ X.XX gal"
  readout, and `GET /api/monitors` now carries the device-reported config as `deviceKeg`.

## v0.5.0 — 2026-07-29

The Pour Wall overhaul release (Phases 1–6) plus the rename to **Kegwall**, new project
branding (banner/logo/favicon), GitLab CI with container-registry publishing
(`ghcr.io/dlommm/kegwall`, tagged `latest` + version), and an Unraid
Compose file (`deploy/docker-compose.unraid.yml`).

- **Changed:** Project renamed from **Kegtron Dashboard** to **Kegwall**. Package name,
  Docker image/container names (`kegwall`), systemd unit examples, backup filename
  (`kegwall-backup-YYYY-MM-DD.db`), web page title, HA device manufacturer, and the wall
  rotation chip label (now `KEGWALL`) all follow. **Breaking for MQTT/HA installs using
  the default topic prefix:** `appTopicPrefix` now defaults to `kegwall`, so state/event
  topics move from `kegtron-dashboard/...` to `kegwall/...` unless you had saved a custom
  prefix in Settings. Set `appTopicPrefix` back to `kegtron-dashboard` to keep old topics.
- **Added:** Pour Wall overhaul Phase 1 — the wall "look" system (design handoff
  `design_handoff_pourwall_overhaul`). New per-wall `look` axis alongside themes:
  `Classic grid` (unchanged default), `Ledger` (1a, row-per-tap data ledger), `Gallery`
  (1b, 3-across card grid) and `Tap columns` (1c, tap-handle columns with page-cycle
  dots). Four dynamic SVG data glyphs drive the looks: style-matched SRM glassware
  (pint/nonic/tulip/flute/goblet/mug auto-picked from the beer style), an IBU-filled hop
  cone, ABV mini-pint strength glasses, and a keg-type-matched keg level silhouette —
  each in a per-wall `flat`/`outline`/`duotone` glyph style. Six new themes (Midnight
  Slate — the new default for new walls — Cream, Cellar Teal, Taproom Green, Amber Glow,
  Arcade) in Barlow/Barlow Condensed, with status/border/faint-text tokens added to the
  theme system; the four pre-overhaul themes remain for existing walls. Looks carry the
  full wall chrome in their own voice: NEW ON TAP / ALMOST GONE / live POURING badges,
  % remaining everywhere, header announcement line (`header.subtitle`), KEGTRON sensor
  chip, footer marquee ticker, in-chrome menu QR, and page-cycle dots. Wall editor gains
  Look, Glyph style and Announcement fields with the live preview.
- **Added:** Pour Wall overhaul Phase 2 — pour takeover. A per-wall `takeover` setting
  (Off default / Full screen / Spotlight row / Split panel / Bottom dock / Screen fill,
  designs 2a·2b·9a·9b·9c) with a configurable trigger volume (default 60 mL ≈ 2 oz) so
  foam blips don't flash the TV. Driven by the live UDP pour counter over the existing
  `/ws` snapshot feed: enters when a pour passes the threshold, live-counts every packet,
  and exits ~2.5 s after the pour ends with a "pour complete" splash showing the final
  volume. Full shows the beer identity, giant accent counter, keg-remaining readout and a
  pour stream filling a style-matched glass; Spotlight dims the other rows/cards (works
  on classic and all looks); Split squeezes the wall left under a 640 px inverted panel
  with a progress hairline; Dock is a 110 px bottom bar; Fill floods the screen with the
  beer's real SRM liquid + foam band under a 220 px counter. All theme-token driven, all
  motion gated by prefers-reduced-motion.
- **Added:** Pour Wall overhaul Phase 3 — who's-pouring. A kegerator tablet kiosk at
  `/tablet/:slug` (wall-themed) with the passwordless 4-screen flow: avatar grid with
  pour counts → name + color signup (no email, no password) → armed ("You're up — pour
  from any tap") with automatic tap detection and the live counter → done screen
  ("Cheers — N oz of X logged · pour #N") with a 5 s auto sign-out. Arming is
  server-side (`/api/public/tablet/arm`, 10-min TTL, one pour per arming) so the pour
  attributes even if the tablet sleeps; an armed pourer beats a tap's default drinker.
  Pour quality score 0–100 from UDP flow-rate consistency, stored per pour and surfaced
  as the admin leaderboard's new Quality column. New public leaderboard endpoint + a
  standalone `/board` TV view with rank bars, gal/L volume, quality, and footer
  superlatives (most pours / smoothest pour / biggest pour). Phone QR claim flow now
  matches design 3b: 10-minute claim window (was 15), inline name-only "join & claim"
  signup, and "your phone remembers you" (localStorage) for one-tap claims.
- **Added:** Pour Wall overhaul Phase 4 — admin overhaul. New shell per design 5a: 230 px
  sidebar (brand + site name, a location-switcher slot, nav with copper active state and
  3 px left border, appearance picker, avatar user chip) and a 62 px topbar (page title,
  ⌘K quick-nav search, notification bell, "View wall ↗"). Three admin looks selectable
  like wall themes: Midnight Slate (default dark), Workshop (light) and Console
  (terminal green, IBM Plex Mono). Dashboard rebuilt to design 5a: four stat cards
  (Today's pours, On tap with almost-gone/kicked, Keg room temp, Sources healthy) over
  live tap rows with real SRM swatches + status-colored level bars, a KEGTRON sensor
  mini-card, source health, and the activity feed. Taps & kegs page becomes keg cards
  (design 5b): keg-type silhouette glyph, badges, style · ABV · keg type, remaining
  oz/pints, and a "Kicks in ~N days at current pace" forecast. New unified Logs page
  (design 5d) backed by a new `logs` table and `LogService`: one stream for
  app/kegtron/wall/tablet/sensors/automations/pours events with source + level filter
  chips (live warn/error counts), search, time ranges, a 2 s live tail, expandable error
  details, JSON/CSV export, configurable retention (default 30 days, pruned at boot) and
  errors auto-creating an in-app notification. New Pourers page (11c first cut): pourer
  card grid with pours · volume · quality and an invite QR. Sidebar gains
  Pourers/Analytics/Logs; Stats is now labeled Analytics.
- **Added:** Pour Wall overhaul Phase 5 — rotation, displays, locations. View rotation
  (design 4a/4b): a per-wall playlist (Pour wall / Leaderboard, each with its own
  seconds and on/off) cycling with the wall's transition, a playlist bar along the TV
  bottom showing position, and a live pour ALWAYS interrupting back to the wall view;
  walls with more than 6 taps auto-chunk into 6-per-page cycles on the overhaul looks.
  Displays (design 7c): paired physical screens — an admin creates one on the new
  Displays & locations page (minting a short pairing code), the TV opens `/display` and
  types the code once, and from then on renders its assigned wall with optional
  per-display look/takeover overrides; last-seen tracked per display. Locations (design
  11a): first-class places with CRUD; monitors gain a friendly name + location, taps and
  walls gain a location, and the admin sidebar's location switcher now scopes the
  Dashboard/Taps tap lists (persisted per browser).
- **Added:** Pour Wall overhaul Phase 6 (part 1) — the turn-8 look library, completing
  all 10 wall looks: Chalkboard (8a, Caveat hand-lettering, chalk-outline glassware,
  dashed dividers, dotted price leaders), Editorial (8b, Playfair Display serif,
  numbered 01–06, notes column, hairline "P% REMAINS" bar), Neon Arcade (8c, glow
  borders/text-shadows, gradient level bars, big ABV), Terminal (8d, IBM Plex Mono,
  `[██████░░░░]` ASCII bars, box-drawing frame), Poster (8e, each row's background IS
  the beer's real SRM hex with luminance-picked ink), Departures (8f, split-flap board
  with a POURING/LOW/ON TIME status column) and Zen (8g, SRM dot + hairline level).
  Every look shows % remaining, renders badges/pour-spotlight state in its own voice,
  and supports page-cycle dots; colors read through theme tokens so all 10 looks pair
  with any theme. Caveat + Playfair Display added via Fontsource.
- **Added:** Pour Wall overhaul Phase 6 (part 2) — the data & feature pack.
  **Govee sensors:** cloud API poller (~60 s) as a real ingest source with an API key in
  Settings → Integrations, named chips on the wall header strip and a >2.5 °F
  cross-sensor spread warning into Logs; a Govee freshness check in the doctor.
  **Kegtron-first beers (6g):** the shadow differ now emits `beer_seen` and unseen device
  beers auto-import into the library (name/brewery/style/ABV/IBU/SRM straight from the
  device) with a "saved to library" wall banner; toggleable in Settings. (The handoff's
  Untappd metadata pull is N/A — Untappd was removed; catalog.beer remains the manual
  enrichment path.) **Rate-after-claim + passport (6a):** 5-star + quick-tag rating on
  the claim-success sheet (10-min claim, 24 h rating window), per-beer ★ average on the
  Ledger/Gallery looks, and a passport card on the menu for a remembered phone — pours /
  gallons / styles / quality, badges (First pour, Century Club, First to try, Style
  explorer, Smooth operator) and recent pours with ratings. **Session mode (6c):** a
  group tab started on the tablet — members join by tapping their avatar, live
  per-member bars poll every 5 s, End session shows a recap. **Cost tracking + KPIs
  (6d/10a):** kegs take a cost; the Stats page is now Analytics with a KPI row (pours,
  volume, kegs kicked, cost/pint, value-on-tap, avg quality), a day×hour busiest-hours
  heatmap, and Export all (JSON). **Line cleaning + next-up (6e):** per-tap cleaning log
  (due after 15 gal or 4 weeks) with a CLEANING DUE badge + Log cleaning button on Taps
  & kegs, and a NEXT UP chip on the wall when a low tap has an on-deck keg queued.
  **Milestones + screensaver (6f):** every 100th pour and every keg kick celebrate via a
  wall banner; the screensaver gains a big dim clock. **Connection doctor (11e):**
  /admin/doctor — Kegtron cloud auth/device-count/latency test, a 10 s live-path listen
  with per-monitor event counts ("pour now to prove the live path"), Govee freshness,
  and a Docker network-mode check that explains the host-network fix for UDP; results
  land in Logs, linked from Settings.

- **Removed:** the Untappd integration (beer search/lookup and label-art import, plus its
  Settings → Integrations credentials fields) — Untappd's v4 API no longer grants new
  developer credentials, making the feature unusable for any new install. The Kegtron Pro
  device import's own label-art download (decoding a device's own configured label id,
  unrelated to the removed search API) is unaffected. Open Brewery DB brewery autocomplete
  is unaffected.
- **Added:** a keg cutaway fill style for walls — per-wall "Fill style" option (`Beer-colored
  liquid` or `Keg cutaway`) rendering photorealistic cutaway keg art matched to the keg's
  size (½/¼/sixtel/50L/corny/slim-quarter/mini, auto-matched from Kegtron's keg size with a
  manual "Keg type" override on kegs), a traffic-light level color (green → yellow → red as
  the keg empties) and a live percent readout centered in the keg.
- **Added:** an offline BJCP-2021-style autocomplete for the beers form's style field
  (`StyleAutocomplete`) — a local, no-network suggestion list (`src/web/data/beerStyles.ts`)
  that fills the gap left by the removed Untappd style autofill, working the same on day
  one for every install with no API key required.
- **Fixed:** the Kegtron Pro cloud source's notify WebSocket now sends an `Origin` header
  on the handshake (matching Kegtron's own Node.js example) — mdash.net 403s the
  connection without one, which was silently degrading every install to 5-minute polling
  instead of live push updates.
- **Added:** catalog.beer beer search (optional, own API key) — a `BeerSearchSheet` in the
  beers form (Settings → Integrations → Catalog.beer) fills name/brewery/style/ABV/IBU/
  description from a search-on-submit lookup against catalog.beer's `/beer/search`. No
  label art (catalog.beer's API has none) and a 1,000 requests/month free-tier cap, which
  is why searches fire only on Enter/button, never per keystroke.

## v0.1.0 — initial release

First shippable version of Kegtron Dashboard: a self-hosted, standalone-first tap wall
for Kegtron keg monitors with optional Home Assistant integration. Built across six
phases; this entry summarizes what shipped, not a commit log.

### Server core

- Fastify server (REST under `/api`, WebSocket at `/ws`, static SPA hosting), SQLite via
  better-sqlite3 in WAL mode with embedded, checked-at-boot migrations.
- Typed internal event bus + state manager: every ingest source emits normalized events
  (`volume_update`, `pour_started`/`pour_progress`/`pour_completed`, `telemetry`,
  `device_discovered`/`online`/`offline`, `source_status`); the state manager is the sole
  writer to the DB and broadcaster to WebSocket clients.
- Multi-user accounts with three roles (viewer/editor/admin), session-cookie auth, a
  first-run setup wizard, and a role matrix enforced on every route.
- Backup/restore: one-click consistent-snapshot download, staged (restart-to-apply)
  restore with an automatic `.bak` safety copy, and a documented manual crash-loop
  recovery procedure.

### Kegtron ingest

- Kegtron Pro cloud source (mdash.net REST + WebSocket notify channel, 5-minute polling
  fallback) plus optional local UDP multicast for sub-second pour updates.
- Kegtron Gen 1 (KT-100/KT-200) direct Bluetooth LE source — a verified, byte-exact port
  of the `kegtron-ble` Home Assistant integration's parser.
- Kegtron Gen 1 MQTT-bridge source (OpenMQTTGateway/Theengs) for devices out of direct BLE
  range — a documented best-effort payload parser (no confirmed Kegtron Theengs profile
  exists to verify against; see the Gen 1 doc for the exact accepted keys).
- Pour deduplication across sources, historical servings backfill, and automatic monitor
  discovery feeding the admin Monitors page.

### Wall + menu

- Public, unauthenticated wall (`/wall/:slug`) — configurable columns, card density,
  multi-page rotation, four built-in themes with token overrides, a raw custom-CSS escape
  hatch (trust model documented), live pour animation, optional ticker/QR code, and an
  OLED-friendly idle screensaver.
- Public mobile menu (`/menu/:slug`) with a claim-your-pour flow feeding the leaderboard.

### Admin UI

- Beers (Untappd + Open Brewery DB lookup, label upload with SRM-color preview), taps/kegs
  with a guided swap wizard, monitor binding, a live-preview wall editor, users, settings,
  and a stats page (pours/day, busiest hours, per-keg depletion + projected kick date,
  volume by beer, temperature history, leaderboard by week/month/all-time).

### Alerts, automations + Home Assistant

- Rule-based alert engine (keg-low, kicked, temperature threshold, source offline,
  scheduled...) with a notification center and one-click templates.
- Delivery channels: in-app, ntfy/Pushover, email (SMTP), Discord/Slack webhooks, MQTT.
- Automation rule builder (triggers + actions) with run-now testing.
- Optional Home Assistant MQTT discovery publisher (per-tap and per-monitor entities,
  Last-Will-based availability) plus two non-retained event topics for HA automations;
  fully opt-in and not required for the app to function.

### Packaging

- Multi-stage Dockerfile (deps → web build → runtime), non-root user, `/data` volume,
  `HEALTHCHECK` on `/api/health`; a single production image, live-verified via
  `docker build`/`docker run`/`docker compose up`.
- `deploy/docker-compose.yml` (bridge network) and
  `deploy/docker-compose.host-network.yml` (for UDP broadcast / direct BLE).
- GitHub Actions CI (typecheck, unit tests, build, Chromium E2E on every push/PR) and a
  release workflow (multi-arch GHCR image build on `v*` tags) — both written and
  YAML-validated; unexercised until this repository has a GitHub remote.
- Seven user-facing docs (Docker/NAS, Raspberry Pi, ESP32/Gen 1 MQTT, Kegtron Pro cloud
  setup, Home Assistant setup, backup/recovery, wall customization) plus this README.

### Known limitations

See the README's [Current limitations](README.md#current-limitations-read-before-you-rely-on-this)
section: Gen 1 MQTT payload shape unverified against real hardware, Untappd lookup
requires your own API credentials, session cookie has no `Secure` flag (by design for
plain-HTTP LAN use), and Raspberry Pi bare-metal/direct-BLE steps are unverified against
physical hardware. Native TV apps and two-way Kegtron cloud sync are backlogged, not
started.

### Testing

1570 unit tests (Vitest) and 6 Playwright E2E tests green at release; full local gate
(`npm test && npm run typecheck && npm run build && npm run test:e2e`) run repeatedly
throughout Phase 6 to catch packaging-introduced regressions.
