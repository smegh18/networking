# Phase 2: Slim Client Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the member app and web from downloading whole `users`, `business`, `meetings` and `referrals` nodes, without changing what any screen shows and without breaking any installed build.

**Architecture:** Three new hooks replace `useRealtimeCollection` on member screens: `useMyRecords` (server-side queries on the participant fields, merged by id), `useDirectory` (the server-maintained `directory` node, cached on the device and refreshed only when its version stamp changes) and `useBusinessTotals` (the server-maintained `stats/business` node). Screens swap one hook call each; their filtering code stays. Database rules and record shapes are not touched, so old builds keep working unchanged.

**Tech Stack:** Expo 57 / React Native 0.86, Firebase JS SDK 12 (Realtime Database), `@react-native-async-storage/async-storage`, zustand. Tests are plain `node` scripts with `assert` (pattern: `scripts/*.test.js`); TypeScript helpers are transpiled in the test with `typescript.transpileModule` the way `scripts/build-engine.js` does.

**Spec:** No separate spec file. This plan implements "Phase 2" of the backend audit done on 2026-11-27. The server side it depends on (Phase 1) is already live: `directory/{uid}`, `stats/business`, `meta/versions/directory`, and indexes on every field named below. Builders: `functions/lib/derived.js`.

## Global Constraints

- Do not change `database.rules.json` access rules, any record shape, or any write path. Old builds read whole nodes and must keep working.
- Do not edit anything under `src/admin/`. Admin screens keep whole-node reads.
- The member id for every query is the auth store's `user.uid` (`useAuthStore((s) => s.user)`), never the Firebase Auth uid directly.
- Owner fields, exactly: meetings `requesterId`, `requesteeId`; referrals `giverId`, `receiverId`; business `givenById`, `givenToId`, `referredById`; visitorInvites `inviterUid`; gameTwistEntries `memberUid`; gameMiscPoints `memberUid`.
- `asks`, `events`, `ads`, `chapters`, `gameTeams`, `gameTwists`, `appConfig` stay as whole-node listeners (small, and the Ask Board needs every open ask).
- `viewedBy` arrays stay exactly as they are (old and new builds share them).
- City keys in `stats/business/byCity` are encoded with `cityKey` (`encodeURIComponent`, then `.` → `%2E`). The client must use the identical function.
- OTA updates reach only builds whose app version is `0.16` (`runtimeVersion.policy = appVersion`). Do not bump `expo.version` in this phase.
- Every task ends with `npx tsc --noEmit -p .` showing no new errors versus the Task 1 baseline.

## Review Focus

1. **A member with no directory on the server or an empty cache** (first launch offline, backfill missing): member lists must still fill. `subscribeDirectory` falls back to a whole-`users` listener when `directory` is empty. Test in Task 3.
2. **A record where the member appears in two owner fields** (e.g. business where `givenById` and `referredById` are both me): must appear once. `mergeById` test in Task 2.
3. **A member whose city or chapter has no entry in the totals** (no approved business there): dashboard shows 0, not `undefined`/`NaN`. `pickBusinessTotals` test in Task 2.
4. **Counts that used to include other members' records by accident**: every screen filter must return the same rows from the per-member queries as from the whole node. Snapshot parity test in Task 2 runs every screen filter for every member.
5. **Profile read fails at launch (slow network, function cold start)**: the member must stay signed in and see a retry, not the login screen (which costs an SMS). Task 9.

---

### Task 1: Baseline

**Files:** none changed.

- [ ] **Step 1: Commit the Phase 0 and Phase 1 work** if `git status --short` still shows it, on a branch `phase2-slim-client-data` cut from it.
- [ ] **Step 2: Record the typecheck baseline.** Run `npx tsc --noEmit -p . > tsc-baseline.txt` (allow up to 10 minutes). Do not commit the file; later tasks diff against it.
- [ ] **Step 3: Record the "before" download.** In the Firebase console, Realtime Database → Usage → Profiler (or `firebase database:profile --project bbcn-networking -d 60 -o before.jsonl` from PowerShell), start it, cold-start the current app once, open Dashboard, Network, Profile, Game. Keep the total `listener-listen` + `realtime-read` bytes. Expected: about 1 MB, with listens on `users`, `business`, `meetings`, `referrals`.

### Task 2: Pure helpers and parity test

**Files:**
- Create: `src/utils/memberData.ts`
- Create: `scripts/member-data.test.js`

**Interfaces:**
- Produces:
  - `OWNER_FIELDS: Record<'meetings'|'referrals'|'business'|'visitorInvites'|'gameTwistEntries'|'gameMiscPoints', string[]>` (values from Global Constraints)
  - `mergeById<T extends { id: string }>(lists: T[][]): T[]` — union, first occurrence wins
  - `cityKey(city: string): string`
  - `interface BusinessTotals { bbcTotal: number; byChapter?: Record<string, number>; byCity?: Record<string, number> }`
  - `pickBusinessTotals(totals: BusinessTotals | null, chapterId?: string, city?: string): { bbcTotal: number; chapterBusiness: number; cityBusiness: number }`
- The file must have no runtime imports (type-only imports allowed), so the test can transpile it alone.

- [ ] **Step 1: Write the failing test** `scripts/member-data.test.js`. Load the helper with `ts.transpileModule` + `new Function('module','exports', js)`.

```js
assert.deepStrictEqual(m.mergeById([[{ id: 'a', v: 1 }, { id: 'b' }], [{ id: 'a', v: 2 }], []]), [{ id: 'a', v: 1 }, { id: 'b' }]);
assert.strictEqual(m.cityKey('St. Louis/X'), require('../functions/lib/derived').cityKey('St. Louis/X'));
assert.deepStrictEqual(m.pickBusinessTotals(null, 'c1', 'Pune'), { bbcTotal: 0, chapterBusiness: 0, cityBusiness: 0 });
assert.deepStrictEqual(m.pickBusinessTotals({ bbcTotal: 9, byChapter: { c1: 4 } }, 'c1', 'Pune'), { bbcTotal: 9, chapterBusiness: 4, cityBusiness: 0 });
assert.deepStrictEqual(m.pickBusinessTotals({ bbcTotal: 9, byCity: { [m.cityKey('Pune')]: 7 } }, undefined, 'Pune'), { bbcTotal: 9, chapterBusiness: 0, cityBusiness: 7 });
```

When `process.argv[2]` is a database snapshot, also run parity for **every** member `uid` in `db.users`: build `mine[path] = mergeById(OWNER_FIELDS[path].map(f => records where r[f] === uid))` and assert it contains every record matched by each screen filter applied to the whole node:
  - meetings: `requesterId===uid || requesteeId===uid`
  - referrals: `giverId===uid || receiverId===uid`
  - business: `givenById===uid || givenToId===uid || (type==='referral' && referredById===uid)`
  - visitorInvites: `inviterUid===uid`
  - gameTwistEntries, gameMiscPoints: `memberUid===uid`
  
  and that `mine[path]` contains no record where `uid` is in none of the owner fields.

- [ ] **Step 2: Run** `node scripts/member-data.test.js` → FAIL (file missing).
- [ ] **Step 3: Implement `src/utils/memberData.ts`** to the signatures above.
- [ ] **Step 4: Run** `node scripts/member-data.test.js` and `node scripts/member-data.test.js backups/<latest>.json` → both PASS, the second printing the member count.
- [ ] **Step 5: Commit** `feat: pure helpers for per-member queries and totals`.

### Task 3: Directory cache service

**Files:**
- Create: `src/services/firebase/directoryCache.ts`
- Modify: `scripts/member-data.test.js` (add the decision test)

**Interfaces:**
- Consumes: `subscribeToPath`, `fetchRecord`, `mapSnapshotToArray` from `src/services/firebase/realtimeDb.ts`; `AsyncStorage`.
- Produces:
  - `subscribeDirectory(onData: (users: User[]) => void): () => void`
  - `refreshDirectory(): Promise<void>` (forces a version check; used by pull-to-refresh and app foreground)
  - pure, in `src/utils/memberData.ts`: `needsDirectoryFetch(cachedVersion: number | null, serverVersion: number | null): boolean` — `true` when there is no cache, or the server version is `null`, or they differ.

Behaviour, all decided here:
- One module-level store shared by all subscribers (a `Set` of callbacks, last value replayed to new subscribers).
- AsyncStorage key `netconnect_directory_v1`, value `{ version: number, data: Record<string, object> }`.
- On first subscriber: emit the cached value immediately if present; then `fetchRecord('meta/versions/directory')`; if `needsDirectoryFetch`, `fetchRecord('directory')`, store with the server version, emit.
- Version is re-checked on first subscribe and whenever `AppState` changes to `active`, **not** with a live listener: a live listener would make every online device re-download 115 KB on each profile edit anywhere.
- If `directory` comes back empty or the read throws and there is no cache: fall back to `subscribeToCollection<User>('users', onData, 'uid')` (today's behaviour) and `console.warn` once.
- Items are `mapSnapshotToArray<User>(data, 'uid')`.

- [ ] **Step 1: Write the failing test** for `needsDirectoryFetch`: `(null, 5) → true`, `(5, 5) → false`, `(5, 6) → true`, `(5, null) → true`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** helper and service. **Step 4: Run** → PASS.
- [ ] **Step 5: Manual check on web** (`npm run web`, signed in): add a temporary `console.log` in `subscribeDirectory`; reload twice. Expected: first load one read of `directory`, second load zero reads of `directory` and one read of `meta/versions/directory` (confirm in the browser Network → WS frames or the profiler). Remove the log. Then clear site storage and temporarily change the path constant to a node that does not exist (`directory_missing`): the network list must still fill from `users` with one console warning. Restore the constant.
- [ ] **Step 6: Commit** `feat: device-cached member directory`.

### Task 4: Hooks

**Files:**
- Create: `src/hooks/useMemberData.ts`
- Modify: `src/hooks/useRealtimeData.ts:112-156` (`useBusinessConfig`)

**Interfaces:**
- Consumes: Task 2 helpers, Task 3 service, `subscribeToQueryByChild`, `subscribeToPath`.
- Produces:
  - `useMyRecords<T extends { id: string }>(path: keyof typeof OWNER_FIELDS): { items: T[]; loading: boolean }` — one `subscribeToQueryByChild(path, field, uid, cb)` per owner field, merged with `mergeById`; `loading` until every field has delivered once; `[]` and not loading when there is no signed-in user.
  - `useDirectory(): { items: User[]; loading: boolean }`
  - `useBusinessTotals(): BusinessTotals | null` — `subscribeToPath('stats/business', cb, null)`
  - `useUserProfile(uid: string | undefined): { user: User | null; loading: boolean }` — `subscribeToPath('users/' + uid)`, `uid` field set from the key.
- `useBusinessConfig` keeps its return type; it replaces `useRealtimeCollection<User>('users','uid')` with `useDirectory()`. The fallback's `services` list becomes empty (cards carry no `services`); live `appConfig/business` has 20 categories with services, so the fallback is not in use.

- [ ] **Step 1: Implement** the four hooks and the `useBusinessConfig` change.
- [ ] **Step 2: Typecheck** against the baseline.
- [ ] **Step 3: Commit** `feat: per-member data hooks`.

### Task 5: Dashboard, More, Ask Board

**Files:**
- Modify: `src/screens/dashboard/DashboardScreen.tsx:48-125,246`
- Modify: `src/screens/more/MoreScreen.tsx:28`
- Modify: `src/components/dashboard/AskBoard.tsx:46`

Changes:
- Dashboard: `users` → `useDirectory()`; `business`, `meetings`, `referrals` → `useMyRecords(...)`. In `stats`, keep the `approvedBusiness` filter (it now runs over my records, using directory + chapters for the "safe" sets) for the four "given/received" numbers; take `bbcTotal`, `chapterBusiness`, `cityBusiness` from `pickBusinessTotals(useBusinessTotals(), currentUser?.chapterId, currentUser?.location?.city)`.
- More: `business` → `useMyRecords('business')`.
- AskBoard: `users` → `useDirectory()` (only `uid`, `chapterId` are read).

- [ ] **Step 1: Make the changes.**
- [ ] **Step 2: Parity check, written into `scripts/member-data.test.js`:** for every member in the snapshot, the four given/received numbers computed from that member's merged records equal the same numbers computed from the whole `business` node (port the filter from `DashboardScreen.tsx:73-119`). Run with the backup → PASS.
- [ ] **Step 3: Manual check** (web, two test members in different chapters/cities): all seven dashboard figures, the meeting and referral badges and the More badge equal the values shown by the current production build for the same members.
- [ ] **Step 4: Commit** `feat: dashboard reads own records and server totals`.

### Task 6: Profile, business, meetings and referrals screens

**Files:**
- Modify: `src/screens/profile/ProfileScreen.tsx:20-24`
- Modify: `src/components/profile/MemberProfileContent.tsx:104`
- Modify: `src/screens/dashboard/BusinessGivenScreen.tsx:107-108,321`
- Modify: `src/screens/dashboard/InteractionsScreen.tsx:144`
- Modify: `src/screens/dashboard/ReferralStatusScreen.tsx:34,36,146`
- Modify: `src/screens/dashboard/AddBusinessScreen.tsx:52,54`

Changes:
- ProfileScreen: `meetings`, `referrals`, `business`, `visitorInvites` → `useMyRecords`. `asks`, `events`, `chapters` unchanged.
- MemberProfileContent: `users` → `useDirectory()` (inductions read `sponsoredByUid`, `sponsoredByName`, `sponsoredBy`, `createdAt`, `name`, all on the card).
- BusinessGivenScreen: `business` → `useMyRecords('business')`; delete the `users` subscription; at `:321` load the other party with `getUser(targetUid)` (from `services/firebase/userProfile.ts`) when the WhatsApp button is pressed.
- InteractionsScreen: `meetings` → `useMyRecords('meetings')`.
- ReferralStatusScreen: `referrals` → `useMyRecords('referrals')`; delete the `business` subscription; at `:146` check with `fetchQueryByChild<Business>('business', 'referralId', referral.id)` at the moment the member tries to mark it completed.
- AddBusinessScreen: `users` → `useDirectory()`; `referrals` → `useMyRecords('referrals')`.

- [ ] **Step 1: Before editing, open `src/utils/memberPoints.ts`** and list every field it reads from `users`. If any is not in `CARD_FIELDS` (`functions/lib/derived.js`), stop: add the field there, redeploy functions, re-run the backfill, then continue. Record the result in the commit message.
- [ ] **Step 2: Make the changes.**
- [ ] **Step 3: Manual check** with a member that has meetings, referrals (given and received, with and without an ask) and business (given, received, pending, via referral): each list, each count on the profile, the points total and the inductions list equal production. Mark a meeting viewed, change a referral status, approve a pending business: all still work.
- [ ] **Step 4: Commit** `feat: member activity screens use per-member queries`.

### Task 7: Network, search, pickers, registration, login lookup

**Files:**
- Modify: `src/screens/network/NetworkScreen.tsx:27`, `FilterScreen.tsx:21`, `RequestScreen.tsx:29`, `BusinessProfileScreen.tsx:29`
- Modify: `src/screens/dashboard/SearchResultsScreen.tsx:21`, `ScheduleMeetingScreen.tsx:200`, `GiveDirectReferralScreen.tsx:98`
- Modify: `src/screens/auth/RegisterScreen.tsx:158,528`
- Modify: `src/services/firebase/userProfile.ts:44-54`

Changes:
- Network, Filter, Request, SearchResults: `users` → `useDirectory()`. Add pull-to-refresh on NetworkScreen calling `refreshDirectory()`.
- BusinessProfileScreen: `users.find(...)` → `useUserProfile(userId)` (needs phone, social links, photos, services: not on the card).
- ScheduleMeetingScreen, GiveDirectReferralScreen: replace `get(ref(rtdb,'users'))` with the directory. ScheduleMeeting reads `phone` from the picked member: load it with `getUser(uid)` when a member is selected.
- RegisterScreen `:158` → `useDirectory()` (sponsor picker, area list, new-member notification fan-out all read card fields). `:528`: replace the whole-`users` email scan with `checkIdentifiersAvailability({ email: finalEmail, excludeUid: uid })`; when `emailInUse`, take the same branch as before (store the email, `setNewUser(false)`, reset to `LanguageSelect`). Known difference: the server check also counts an email held by a login account with no profile; the old scan looked at profiles only.
- `findUserProfileByPhone`: first `fetchQueryByChild<User>('users', 'phone', phoneTail, 'uid')`; only if that returns nothing, run the existing full scan (it also matches WhatsApp fields).

- [ ] **Step 1: Make the changes.**
- [ ] **Step 2: Manual check:** network list count and order equal production; chapter, city and tag filters; search; open three member profiles (phone, WhatsApp, photos, services show); schedule a meeting and give a direct referral to a picked member; run a full test registration on a test number (sponsor picker, area list, email-already-used path, the new-member notification reaches another test member).
- [ ] **Step 3: Commit** `feat: member lists read the cached directory`.

### Task 8: Game and Events screens

**Files:**
- Modify: `src/screens/game/GameScreen.tsx:70-73,84-93,374`
- Modify: `src/screens/dashboard/EventsScreen.tsx:15,38`

Changes:
- GameScreen: delete both `recalculateTournamentScores()` calls and the 30-second interval (the result was discarded; the server writes scores). `gameTwistEntries`, `gameMiscPoints` → `useMyRecords`. `users` → `useDirectory()` (commissioner name).
- EventsScreen: delete the `checkAndDispatchEventReminders()` call and its import (the `checkEventReminders` function sends them). Leave `src/utils/eventReminders.ts` in place if anything else imports it; delete the file if nothing does.

- [ ] **Step 1: Make the changes.** Confirm with `grep -rn "recalculateTournamentScores\|checkAndDispatchEventReminders" src --include=*.tsx` that only admin screens still call the first and nothing calls the second.
- [ ] **Step 2: Manual check:** leaderboard, my team, my twist entries and misc points equal production; submit a twist entry.
- [ ] **Step 3: Commit** `perf: drop client score recompute and client reminder scan`.

### Task 9: Launch path

**Files:**
- Modify: `src/hooks/useAuthInit.ts`
- Modify: `src/services/firebase/messaging.ts:98-106`
- Modify: `firebase.config.ts:24-28`
- Modify: `src/navigation/AppNavigator.tsx` (retry state)
- Modify: `src/stores/authStore.ts` (one flag)

Changes:
- `useAuthInit`: ignore a repeated callback for the same uid while the first is still running or already succeeded (the native listener fires twice at start).
- `syncMyAccount()` is called only when no profile was found (delete the "best-effort repair" call on every launch).
- On a thrown error while a Firebase user exists: do **not** `clearAuth()`. Set `authStore.profileLoadFailed = true`, keep `isLoading` false; `AppNavigator` shows a full-screen "Could not load your profile. Retry" with a Retry button that re-runs the load. `clearAuth()` only when there is no Firebase user, or the profile is confirmed missing after `syncMyAccount()`.
- `savePushToken(userId, token)`: skip the write when `token === user.pushToken` already in the store.
- `firebase.config.ts`: native JS auth uses `getReactNativePersistence(AsyncStorage)` instead of `inMemoryPersistence`, so the database connection is signed in at start without calling `getJsAuthToken`. `syncJsAuthWithNative` already signs the JS side out or re-syncs when it does not match the native user. If `getReactNativePersistence` is missing from the `firebase/auth` typings in SDK 12, check the SDK's React Native docs for the current import before working around it; if it cannot be made to work, leave `inMemoryPersistence` and ship the rest of this task.
- Report the running build once: in `useAuthInit` after the profile loads, if `user.client?.v !== Constants.expoConfig?.version || user.client?.u !== Updates.updateId`, `updateRecord('users/' + uid, { client: { v, u, p: Platform.OS } })`. Phase 3 needs this to know when old builds are gone.

- [ ] **Step 1: Make the changes.**
- [ ] **Step 2: Manual check on a real Android device (Artemis MCP or by hand):**
  - cold start signed in → dashboard loads; function logs show no `syncMyAccount` and no `getJsAuthToken` for that launch, and at most one `onRtdbUserWrite`.
  - cold start in airplane mode → the Retry screen, not the login screen; turn network on, Retry → dashboard.
  - log out, log in as another member → the second member's data, not the first's.
  - fresh install → login by SMS works end to end.
- [ ] **Step 3: Commit** `fix: stable launch without re-login or duplicate server calls`.

### Task 10: Measure and release

**Files:** none.

- [ ] **Step 1: Run all tests:** `node scripts/member-data.test.js backups/<latest>.json`, `node scripts/derived.test.js`, `node scripts/repair-duplicates.test.js`, `node scripts/scoring-engine.test.js`, typecheck versus baseline.
- [ ] **Step 2: Profile the new build** exactly as in Task 1 Step 3 on a development build or `npm run web`. Pass criteria: no `listener-listen` or `realtime-read` on the roots `users`, `business`, `meetings`, `referrals`, `gameTwistEntries`, `gameMiscPoints`; second cold start reads `directory` zero times; total bytes under 150 KB on the second cold start.
- [ ] **Step 3: Release to the `preview` channel** (`eas update --channel preview`) and to a Firebase Hosting preview channel (`firebase hosting:channel:deploy phase2`). Repeat the manual checks of Tasks 5-9 there. **Get the owner's go-ahead before the next step.**
- [ ] **Step 4: Release:** `eas update --channel production` and `npm run deploy:web`.
- [ ] **Step 5: Watch for 24 hours:** function logs for errors; `users/*/client` filling in; database download in the Usage tab.
- [ ] **Rollback, if needed:** `eas update:republish` the previous production update and redeploy the previous `dist`. No data or rule change needs undoing.

---

## Not in this phase

- Tightening read rules (Phase 4, after `users/*/client` shows old builds are gone).
- Moving `viewedBy` out of shared records; splitting attendance out of `events`.
- Admin screens, including the 2 MB `notifications` read in admin and pruning old notifications.
- Moving the new-member notification fan-out to the server.
