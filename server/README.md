# NetConnect self-hosted backend

Replaces Firebase for a **test web link only**. Production (the live site and the mobile apps) stays on Firebase.

| Firebase piece | Here |
|---|---|
| Realtime Database + `database.rules.json` | `store.js` (in-memory JSON tree + journal on disk), `rules.js` (same rules file, same REST API, live updates over SSE) |
| Auth (phone OTP, admin email/password) | `auth.js`: OTP sent with Fast2SMS, 30-day signed tokens, imported Firebase password hashes still work |
| Cloud Functions | `functions-runtime.js` runs `functions/index.js` unchanged (callables at `/fn/<name>`, DB triggers, schedules) |
| Storage | `/files/<path>` on disk. Old image URLs keep pointing at Firebase Storage. |
| Hosting | Firebase preview channel `vps-test`, built with `EXPO_PUBLIC_BACKEND_URL` so `metro.config.js` swaps the Firebase web SDK for `src/vps/*` |

Public URL: `https://200-97-180-57.sslip.io` (sslip.io resolves to the IP, so Caddy can get a real HTTPS certificate without a domain).

## Test locally

```
node server/test/rules.test.js
```

## Deploy

1. Export from Firebase (PowerShell, in the repo):
   ```
   npx firebase database:get / --project bbcn-networking --output backups/rtdb-export.json
   npx firebase auth:export backups/auth-export.json --format=json --project bbcn-networking
   node server/scripts/import-firebase.js backups/rtdb-export.json backups/auth-export.json server/data-import
   tar -czf netconnect-server.tgz server functions/index.js functions/lib functions/engine database.rules.json
   scp netconnect-server.tgz root@200.97.180.57:/tmp/
   scp -r server/data-import root@200.97.180.57:/tmp/
   ```
2. On the VPS (`ssh root@200.97.180.57`):
   ```
   mkdir -p /opt/netconnect && tar -xzf /tmp/netconnect-server.tgz -C /opt/netconnect
   bash /opt/netconnect/server/deploy/setup.sh
   nano /etc/netconnect.env        # FAST2SMS_API_KEY, FIREBASE_HASH_SIGNER_KEY
   systemctl stop netconnect && cp /tmp/data-import/* /var/lib/netconnect/ && chown -R netconnect: /var/lib/netconnect && systemctl start netconnect
   journalctl -u netconnect -f
   ```
3. Publish the test link (PowerShell, in the repo): `npm run deploy:vps-test`, which prints the `bbcn-networking--vps-test-….web.app` URL (valid 30 days; re-run to extend).

4. Android test app (optional): `node scripts/build-vps-test-apk.js` builds `backups/BrahminConnect-vpstest.apk`, "Brahmin Connect VPS Test" (`com.netconnect.app.vpstest`). It installs next to the real app, has OTA updates off and is arm64 only. It builds in the sibling folder `../nc-vpstest`, so this repo's `android/` is untouched. The first build can take well over an hour.

Updating code later: repeat the `tar`/`scp`, extract over `/opt/netconnect`, `systemctl restart netconnect`.

## Not done / limits

- **Push notifications are off** (`DISABLED_FUNCTIONS=sendPushNotification` in `/etc/netconnect.env`): this test copy holds real members' push tokens, so leaving it on would send them duplicates. Remove the line only when this becomes the real backend.
- **Email** (email OTP, president welcome mail) is queued in `data/firestore.json` but not sent. No SMTP yet.
- **Storage files** are not copied; existing Firebase Storage URLs keep working while that bucket exists.
- One process, data in RAM (~4 MB today). Daily backups go to `/var/backups/netconnect` (14 kept).
- Tokens last 30 days and can't be revoked one by one; disabling or deleting the account revokes them.
- Fast2SMS's `otp` route needs the website verification on your Fast2SMS account done first.
