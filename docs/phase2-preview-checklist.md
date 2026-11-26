# Phase 2 preview checklist

Run these on the preview build (Android device and the web preview) before releasing to production.
None of them could be run automatically: they need a signed-in member, and login is by SMS.
Compare against the current production app for the same member wherever it says "equals production".

## Launch and sign-in (Android device)

- [ ] Cold start while signed in: the dashboard loads. In the Cloud Functions logs that launch shows no `syncMyAccount`, and no `getJsAuthToken` from the second launch on (the first launch after updating makes one).
- [ ] The Android log shows no warning "falling back to in-memory auth" (if it does, the saved-session change is not active; the app still works as before).
- [ ] Cold start in airplane mode: a "Could not load your profile" screen with Retry and Log out appears, not the login screen. Turn the network on and tap Retry: the dashboard loads.
- [ ] Log out, then log in as a different member: only the second member's data shows.
- [ ] Fresh install: login by SMS works end to end.
- [ ] Full test registration on a test number: sponsor picker, area list, the "email already used" path, and another test member receives the "New Member Registered" notification.

## Figures and lists (two members in different chapters or cities)

- [ ] Dashboard: all seven business figures, the meetings badge, the referrals badge and the More badge equal production.
- [ ] Profile: every count, the points total, the activity list and the inductions list equal production.
- [ ] Business given / received / pending lists, Interactions (meetings) and Referral status lists equal production, in the same order.
- [ ] Network list: same members and order; chapter, city and tag filters and search give the same results.
- [ ] Game: leaderboard, my team, my twist entries and misc points equal production.

## Actions

- [ ] Mark a meeting as viewed; change a referral status; approve and reject a pending business entry (including one linked to a referral).
- [ ] Mark a referral "completed" with and without an approved business entry for it.
- [ ] Open three member profiles from the Network list: a short loading spinner, then phone, WhatsApp, photos and services show.
- [ ] Schedule a meeting with a picked member, and from a member's profile ("Schedule meeting" preselects that member). Give a direct referral to a picked member.
- [ ] WhatsApp share from the Business given / received screen: the Send button is briefly busy, then opens WhatsApp with the right contact.
- [ ] Submit a twist entry.

## Web preview

- [ ] WhatsApp share from the Business screen opens a new tab and is not blocked as a pop-up.
- [ ] Reload twice while signed in: the second reload does not download `directory` again (Network tab, WebSocket frames, or the database profiler).

## Data download (database profiler, one cold start, then Dashboard, Network, Profile, Game)

- [ ] No listener or read on the roots `users`, `business`, `meetings`, `referrals`, `gameTwistEntries`, `gameMiscPoints`.
- [ ] Second cold start: `directory` is read zero times and the total is under 150 KB (was about 1 MB).

## Old builds

- [ ] A phone still on the current production build keeps working normally next to the preview build.
- [ ] After a day, `users/*/client` in the database is filling in with version, update id and platform.
