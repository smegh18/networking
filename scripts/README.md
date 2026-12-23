# Scripts

Run everything from the project root.

| Script | What it does |
| --- | --- |
| `npm run build:engine` | Compile `src/services/firebase/scoringEngine.ts` for Cloud Functions (`functions/engine/`). Run after changing scoring rules. |
| `npm run build:rules` | Generate `database.rules.json` from `scripts/build-rules.js`. |
| `node scripts/scoring-engine.test.js` | Scoring engine checks (needs `build:engine` first). |
| `node scripts/wallet.test.js` | Wallet money rules: top-ups, event fees, lock and unlock. |
| `node server/test/wallet.test.js` | Same flow end to end through the real functions, on a temporary local server. |
| `node scripts/repair-duplicates.test.js` | Duplicate-profile and reversed-referral repair checks. |
| `npx firebase emulators:exec --only database --project demo-test "node scripts/database-rules.test.js"` | Database rules checks in the local emulator (no real data touched). |
| `seed-rtdb.js`, `setupAdmin.js`, `print-android-sha.js` | Setup helpers. |
| `maintenance/` | One-off admin/debug scripts (push status, logged-in users, seed + recalculate). Read before running: they talk to the live project. |
| `legacy-tests/` | Older standalone checks that copy the scoring rules instead of importing them; kept for reference. Prefer `scoring-engine.test.js`. |
