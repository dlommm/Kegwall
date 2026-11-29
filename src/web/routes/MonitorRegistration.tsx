import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PhoneEnrollmentStatus } from '../../server/core/kioskEnrollment.js';
import type { User } from '../../server/db/users.js';
import {
  claimEnrollmentAccount, deleteOwnFace, enrollmentAccount, phoneEnrollment, startEnrollment,
  type PhoneEnrollment,
} from '../lib/kioskEnrollment';
import { rememberPourer } from '../lib/pourerIdentity';
import { usePolledFetch } from '../lib/usePolledFetch';
import { ThemeProvider } from '../themes/ThemeProvider';

export default function MonitorRegistration({ wall }: { wall: string }) {
  const secure = window.isSecureContext && window.location.protocol === 'https:';
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [account, setAccount] = useState<User | null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const storageKey = `kegwall.monitorEnrollment.${wall}`;
  const [session, setSession] = useState<PhoneEnrollment | null>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as PhoneEnrollment | null;
      return saved && /^[a-f0-9-]{36}$/.test(saved.id) && /^[a-f0-9]{64}$/.test(saved.token) ? saved : null;
    } catch {
      return null;
    }
  });
  const [status, setStatus] = useState<PhoneEnrollmentStatus | null>(null);
  useEffect(() => {
    try {
      if (session) sessionStorage.setItem(storageKey, JSON.stringify(session));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // Enrollment can still run in browsers with storage disabled.
    }
  }, [session, storageKey]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const committed = status?.phase === 'committed';
  const active = session !== null && (!status || status.phase === 'awaiting' || status.phase === 'capturing');
  const polling = useRef(false);

  useEffect(() => {
    if (!secure) return;
    let current = true;
    void enrollmentAccount('me').then((result) => {
      if (current && result.ok) setAccount(result.data);
    });
    return () => { current = false; };
  }, [secure]);

  usePolledFetch((cancelled) => {
    if (!session || polling.current) return;
    polling.current = true;
    void phoneEnrollment(session).then((result) => {
      if (cancelled()) return;
      if (result.ok) {
        setStatus(result.data);
        setError('');
        if (result.data.phase === 'committed' && result.data.profileId && result.data.displayName) {
          rememberPourer({ id: result.data.profileId, name: result.data.displayName });
        }
      } else if (result.status === 404) {
        setStatus({ phase: 'expired' });
      } else {
        setError('Connection interrupted. Reconnecting…');
      }
    }).finally(() => { polling.current = false; });
  }, { enabled: secure && active, intervalMs: 2500, restartKey: session });

  async function begin() {
    setBusy(true);
    setError('');
    const result = await startEnrollment(wall, {
      linkAccount: account?.isDrinker === true, name: account?.isDrinker ? undefined : name.trim(),
    });
    if (result.ok) {
      setSession(result.data);
      setStatus({ phase: 'awaiting', code: result.data.code });
    } else setError(result.message);
    setBusy(false);
  }

  async function cancel() {
    if (!session) return;
    setBusy(true);
    const result = await phoneEnrollment(session, 'DELETE');
    if (result.ok || result.status === 404) {
      setSession(null);
      setStatus(null);
    } else setError(result.message);
    setBusy(false);
  }

  return (
    <ThemeProvider className="face-registration">
      <main className="face-registration__content">
        <h1 className="font-display">Register at Kegwall</h1>
        {!secure && <p role="alert">Scan the monitor’s QR code to open the HTTPS registration page.</p>}
        {secure && !session && !showLogin && (
          <form onSubmit={(event) => { event.preventDefault(); void begin(); }}>
            {account?.isDrinker ? <p>Add face sign-in to {account.displayName}.</p> : (
              <>
                <p>Create a new pourer profile. If you already have an account, sign in first.</p>
                <label>
                  Your name
                  <input name="pourer-name" value={name} onChange={(event) => setName(event.target.value)}
                    autoComplete="nickname" maxLength={40} required />
                </label>
              </>
            )}
            <p>The monitor’s camera captures three face templates for pour attribution. Kegwall stores the templates and keeps the preview on the monitor. You can remove your templates after signing in or by asking the operator.</p>
            <label className="face-registration__consent">
              <input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              I consent to capturing and storing my face templates.
            </label>
            <button type="submit" disabled={busy || !consent || (!account?.isDrinker && !name.trim())}>
              Use the Kegwall camera
            </button>
            {!account && <button type="button" onClick={() => setShowLogin(true)}>Sign in to an existing account</button>}
          </form>
        )}
        {secure && showLogin && (
          <form onSubmit={async (event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            setBusy(true);
            setError('');
            const result = await enrollmentAccount('login', {
              username: String(values.get('username')), password: String(values.get('password')),
            });
            if (result.ok) {
              setAccount(result.data);
              setShowLogin(false);
            } else setError(result.message);
            setBusy(false);
          }}>
            <label>Username<input name="username" autoComplete="username" required /></label>
            <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
            <button type="submit" disabled={busy}>Sign in</button>
            <button type="button" onClick={() => setShowLogin(false)}>Back</button>
          </form>
        )}
        {secure && active && (
          <>
            <p role="status">{!status ? 'Reconnecting to your enrollment…' : status.phase === 'awaiting' ? 'Enter this code on the Kegwall monitor.' : 'Look at the Kegwall camera and follow the instructions on the monitor.'}</p>
            {status?.code && status.phase === 'awaiting' && <strong className="face-registration__code">{status.code}</strong>}
            <button type="button" disabled={busy} onClick={() => { void cancel(); }}>Cancel enrollment</button>
          </>
        )}
        {session && status && !active && !committed && (
          <>
            <p role="status">Enrollment {status.phase}. You can request a new capture.</p>
            <button type="button" onClick={() => { setSession(null); setStatus(null); setError(''); }}>Start again</button>
          </>
        )}
        {committed && <p role="status">Face sign-in is ready. Face the Kegwall camera when you pour.</p>}
        {session && committed && status.accountAvailable && !account && (
          <form onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const values = new FormData(form);
            const username = String(values.get('username'));
            const password = String(values.get('password'));
            setBusy(true);
            setError('');
            const result = await claimEnrollmentAccount(session, username, password);
            if (result.ok) {
              setStatus({ ...status, accountAvailable: false });
              const login = await enrollmentAccount('login', { username, password });
              if (login.ok) setAccount(login.data);
              else setShowLogin(true);
            } else setError(result.message);
            setBusy(false);
          }}>
            <p>Set a password to sign in and manage your face data later.</p>
            <label>Username<input name="username" autoComplete="username" minLength={3}
              maxLength={40} pattern="[a-zA-Z0-9_.\-]+" required /></label>
            <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} required /></label>
            <button type="submit" disabled={busy}>Create account login</button>
          </form>
        )}
        {secure && account && !active && (
          <>
            {account.isDrinker && <button type="button" disabled={busy} onClick={async () => {
              if (!window.confirm('Remove your saved face templates for all models?')) return;
              setBusy(true);
              setError('');
              const result = await deleteOwnFace();
              if (result.ok) setNotice('Your saved face templates were removed.');
              else setError(result.message);
              setBusy(false);
            }}>Remove my face data</button>}
            <button type="button" disabled={busy} onClick={async () => {
              const result = await enrollmentAccount('logout');
              if (result.ok) setAccount(null);
              else setError(result.message);
            }}>Sign out</button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {secure && !active && !committed && <Link to="/enroll">Use my phone camera instead</Link>}
        <Link to="/menu">View tap menu</Link>
      </main>
    </ThemeProvider>
  );
}
