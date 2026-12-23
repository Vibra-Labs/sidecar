/**
 * Firestore security rules checks, run against the local emulator:
 *   npm run test:rules
 *
 * Each case signs in as a fake user (emulator mock token) and checks that a
 * client write is allowed or denied. Exits non-zero if any case is wrong.
 */
const { initializeApp, deleteApp } = require('firebase/app');
const {
  getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc, deleteDoc,
} = require('firebase/firestore');

const PROJECT_ID = 'your-project-id';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8081').split(':');
const apps = [];

function dbAs(uid) {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: 'fake' }, `app-${uid || 'anon'}-${apps.length}`);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, Number(PORT), uid ? { mockUserToken: { user_id: uid } } : undefined);
  return db;
}

async function outcome(promise) {
  try {
    await promise;
    return 'allowed';
  } catch (error) {
    if (error.code === 'permission-denied') return 'denied';
    throw error;
  }
}

async function main() {
  const alice = dbAs('alice');
  const anon = dbAs(null);

  // Setup: alice has a normal profile (created through the rules, so this also checks signup works)
  const setupResult = await outcome(setDoc(doc(alice, 'users/alice'), { email: 'a@example.com', visitCount: 1 }));
  if (setupResult !== 'allowed') throw new Error('Setup failed: user could not create their own profile');

  const cases = [
    ['user updates own profile fields', () => updateDoc(doc(alice, 'users/alice'), { displayName: 'Alice', introTutorialComplete: true }), 'allowed'],
    ['user saves notification preferences', () => setDoc(doc(alice, 'users/alice'), { emailNotificationsAsked: true, notificationPreferences: { emailAlerts: true } }, { merge: true }), 'allowed'],
    ['user makes themself admin', () => updateDoc(doc(alice, 'users/alice'), { isAdmin: true }), 'denied'],
    ['user grants themself a subscription', () => setDoc(doc(alice, 'users/alice'), { subscription: { status: 'active', plan: 'pro' } }, { merge: true }), 'denied'],
    ['user edits referral credits', () => updateDoc(doc(alice, 'users/alice'), { freeMonthsRemaining: 99 }), 'denied'],
    ['new profile created with admin flag', () => setDoc(doc(dbAs('mallory'), 'users/mallory'), { email: 'm@example.com', isAdmin: true }), 'denied'],
    ['user writes another user profile', () => updateDoc(doc(alice, 'users/bob'), { displayName: 'x' }), 'denied'],
    ['user deletes own profile doc', () => deleteDoc(doc(alice, 'users/alice')), 'denied'],
    ['user resets own AI usage counter', () => setDoc(doc(alice, 'users/alice/aiUsage/current'), { used: 0 }), 'denied'],
    ['anonymous visitor grants beta premium', () => setDoc(doc(anon, 'betaUsers/x@example.com'), { premiumAccess: true }), 'denied'],
    ['user grants themself beta premium', () => setDoc(doc(alice, 'betaUsers/a@example.com'), { premiumAccess: true }), 'denied'],
    ['anonymous visitor writes provisioned user', () => setDoc(doc(anon, 'provisionedUsers/x@example.com'), { isPremium: true }), 'denied'],
    ['anonymous visitor reads beta status (login flow)', () => getDoc(doc(anon, 'betaUsers/x@example.com')), 'allowed'],
  ];

  let failures = 0;
  for (const [name, run, expected] of cases) {
    const actual = await outcome(run());
    const ok = actual === expected;
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: expected ${expected}, got ${actual}`);
  }

  await Promise.all(apps.map((app) => deleteApp(app)));
  console.log(failures ? `\n${failures} rule check(s) failed` : `\nAll ${cases.length} rule checks passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error('Rules test crashed:', error);
  process.exit(1);
});
