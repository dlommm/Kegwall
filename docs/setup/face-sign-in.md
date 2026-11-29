# Set up face sign-in

For a non-touch screen with a built-in camera, see the
[hands-free all-in-one kiosk](../install/all-in-one.md). New guests enroll
from a phone QR and returning guests can be recognized while pouring.


Face sign-in lets the pourer tablet recognize a returning drinker's face and offer to
sign them in — one tap instead of hunting for your avatar in the grid. It's a
**convenience feature, not a security feature**: it saves a search through the avatar
grid, it does not gate who can pour. Anyone can still sign in the normal way (tap your
avatar), and a wrong-face match just gets rejected with one tap ("Not me").

## How it works

Everything runs **in the tablet's browser**, on-device, using
[Human](https://github.com/vladmandic/human) (self-hosted model files, no CDN, no
cloud). The tablet's camera feed is analyzed locally for a face, and only when one is
present is a numeric descriptor (an "embedding" — roughly 1024 floating-point numbers
that describe the face's geometry, not a photo) computed and matched against enrolled
drinkers. Camera frames never leave the tablet; the server only ever sees the
embedding.

## Privacy model

- **Opt-in.** Nothing is captured or matched until a drinker taps "Add my face" on the
  tablet themselves. Face sign-in is also off system-wide by default (below).
- **Embeddings only, not photos.** The server stores a numeric embedding per sample —
  never the camera frame or any image. Up to five samples per drinker per model are kept.
  The sixth sample for a model replaces its oldest sample.
- **Deletable, self-serve or by an admin.** A drinker can remove their own face data
  from the tablet's armed screen at any time; an admin can also delete a drinker's face
  data from the Users page. Deleting removes every stored sample immediately.
- **Matching stays on the Kegwall server.** The browser computes and sends a probe
  embedding. The enrolled templates stay on the server, and the public face status
  endpoint reports the enabled state and selected model.

## Enable it

**Settings → Integrations and alerts → Face sign-in**:

- **Enable face sign-in** — off by default; nothing runs on any tablet until this is
  checked.
- **Face model** — choose **FaceRes (default)**, **MobileFaceNet (lightweight)**,
  or **FaceRes Deep (heavier)**. Start with FaceRes on existing installations.
  MobileFaceNet uses a smaller model for phones and lower-powered kiosks.
  FaceRes Deep has larger weights and is an option to try on a GPU-equipped
  kiosk. Once saved, the choice applies to every kiosk and enrollment device.
  [Upstream model details](https://github.com/vladmandic/human/wiki/Models).
  Kegwall bundles the optional model files from
  [Human Models 3.0.4](https://www.npmjs.com/package/@vladmandic/human-models/v/3.0.4).
- **Match threshold** — a number from `0.3` to `0.95` (default `0.6`). This is a cosine
  similarity cutoff: higher means a candidate face has to look *more* like a stored
  sample before the tablet offers a match; lower means it takes less similarity to
  offer one.
  - **Raise it** if the tablet is offering the wrong person (false matches).
  - **Lower it** if it's failing to recognize people who really are enrolled (missed
    matches).
  - An ambiguous read (more than one drinker scoring close together) is treated as no
    match and stays silent rather than guessing — so tightening the threshold mostly
    trades "offers a match" for "asks you to just tap your avatar instead," not for
    wrong answers.

## Changing models

Each model generates its own face template. Guests who have never enrolled with
the newly selected model need a fresh camera capture. Changing models keeps the
old templates, and switching back makes them usable again. Deleting face data
removes the templates for every model.

To add a new template to an existing pourer profile, select that profile in the
pourer kiosk and choose **Add my face**. At a non-touch wall, the same
`/tablet/<wall-slug>` page can be opened on a phone with access to Kegwall over
HTTPS. This flow temporarily arms the selected profile, so do it between pours
and choose **Sign out** when finished. The wall enrollment QR creates new pourer
profiles. Existing guests should use their existing profile to keep their pour
history together.

## Enroll a face

Enrollment happens on the **tablet's armed screen** — the screen you land on after
tapping your avatar to arm a pour, not the wall or the admin UI:

- **Not yet enrolled**: an **"Add my face"** button starts a short capture loop.
- **Already enrolled**: the screen instead shows **"Face sign-in: enrolled"** with a
  **"Remove my face data"** action, so you can back out at any time.

Once enrolled, later visits to the armed/pourer screen quietly watch for motion; when a
face is detected and matches you above the threshold, a confirm sheet pops up —
**"You pouring, NAME?"** — with **"Yes, that's me"** / **"Not me"**. Confirming runs the
same arm-and-pour flow as tapping your avatar normally would have.

If no camera is available, or the OS/browser never grants camera access, face sign-in
just doesn't activate — the tablet falls back to the normal avatar grid with no error
banner. If enrollment's camera never comes up at all, the tablet says so plainly
("Camera unavailable — check the tablet's camera permission") rather than pretending no
face was found; a mid-capture save that fails shows "Couldn't save — try again" with a
retry, distinct from an honest "no face found."

## Platform notes

- **Android tablet app**: the camera permission is requested on first launch (a normal
  Android runtime permission prompt) — see
  [docs/install/android-tablet.md](../install/android-tablet.md#camera-permission-face-sign-in).
- **Raspberry Pi touchscreen tablet (Chromium kiosk)**: kiosk Chromium usually still
  shows its own one-time "use your camera?" prompt — see
  [docs/install/raspberry-pi.md](../install/raspberry-pi.md#tablet-mode-dedicated-touchscreen-pi)
  for why that grant sticks across reboots, and a fallback flag if your kiosk build
  never surfaces the prompt at all.

## Troubleshooting

- **No "Add my face" button appears.** Face sign-in is disabled in Settings →
  Integrations, or the tablet has no camera / camera access was denied — check the
  platform notes above.
- **Enrolled, but the confirm sheet never appears.** Lower the match threshold a
  little; also make sure lighting is reasonable — the pipeline needs a clear, mostly
  front-on view before it computes a descriptor at all.
- **Wrong person keeps getting offered.** Raise the match threshold; if it doesn't
  settle down, remove and re-enroll (stale samples from bad lighting can drag the
  average down).
- **Model files fail to load / face sign-in silently never activates.** Models are
  self-hosted at `/models/` (BlazeFace, FaceMesh and the selected recognition model). If
  those 404, the web build didn't ship them; rebuild (`npm run build`) and confirm
  `dist/web/models/` exists.
- **A drinker wants their face data gone.** They can do it themselves from the tablet's
  armed screen ("Remove my face data"), or an admin can delete it for them from the
  Users page ("Delete face data" next to their sample count). Either way it's
  immediate and removes every stored sample.

## Register from a phone using the monitor camera

For a native all-in-one display, set the wall's reachable HTTPS guest address
under **Displays & Presence → Sleep timers → Kiosk settings**. Enable face sign-in
in Settings. Scan the monitor QR, enter a name or sign in to an existing pourer
account, and consent. Enter the six digits shown on the phone at the monitor.
Keep one person in the frame and follow the prompts until three samples are saved.

The monitor processes its preview locally. The phone gets status updates and can
cancel. A successful enrollment stores three numeric templates for the active
model in one transaction. A failed or expired session stores no partial samples.
The kiosk keeps the display awake for the bounded request and returns it to the
normal idle schedule afterward.

New pourers can claim a drinker-only username and password after enrollment.
Existing users sign in with their normal login before linking. Phone account
sign-in uses the password flow independently of face templates. A signed-in
pourer can remove their samples for every model from the registration page, or
the operator can remove them in admin. Operator-managed backups may retain older
copies under the installation's backup retention policy.

Face matching is for pour attribution. The current models do not require a
liveness check. A guest can always claim a pour manually. The registration page
also offers the existing phone-camera enrollment as a separate, explicit
choice.
