# Accounts: where the code is

Accounts, invites, user administration and the hidden bar. A user's settings are in [the settings map](settings.md). Decisions: ADR 0002 (the
bar) and ADR 0001 (what is Throw's and Bounce's). Rules: [accounts.md](../rules/accounts.md).

## On the server

Paths are in `apps/server/src`.

| File | Has |
| --- | --- |
| `auth.ts` | Better Auth with bearer tokens, and never the browser's cookie, `REGISTRATION` and invites at signup, the first account as admin, and the hooks that make the bar |
| `lib/bars.ts` | The bar and its membership, made in the account's transaction with the zone of `X-Dial-Time-Zone` |
| `lib/requireUser.ts`, `requireAdmin.ts`, `requireBar.ts` | Who is asking. `requireBar` also gives the route its bar |
| `lib/invites.ts`, `routes/invites.ts` | Invite links: one account each, for 7 days |
| `routes/admin.ts` | Users: role, password reset, deletion |
| `routes/account.ts` | The user's own sessions and the deletion of their account, with `lib/passwordAttempts.ts` against guessing |
| `lib/deleteUser.ts` | Deleting an account with its bar, for both routes |
| `routes/bar.ts`, `routes/userSettings.ts` | The two synced rows an account has from the start |
| `lib/txid.ts` | `currentTxid`, read in the same transaction as the write |
| `db/seed.ts` | The development logins, and the gear and [cellar](cellar.md) of `db/demo.ts` |

**Every synced table takes its `updatedAt` from `syncedUpdatedAt`** (`db/schema.ts`). It moves on every update, by
at least a millisecond, so an edit that changes nothing else still reaches the devices and its `txid` arrives.
`expectEditTouchesRow` (`testing/server.ts`) checks that for a route; `startTestServer` there runs the app against a
database of its own.

The shapes of requests and rows are in `packages/shared/src`: `account.ts`, `bars.ts`, `invites.ts`, `users.ts`, `userSettings.ts` and
`sync.ts`.

## On the web

Paths are in `apps/web/src`. Start in `lib/auth.ts`: the accounts signed in on the device, which one this tab shows, and
its token. `lib/accounts.ts` builds switching and signing out on it, across tabs and offline. `lib/authRedirect.ts`
says where a signed-out visitor goes, and `lib/admin.ts` has the calls of the admin's pages.

- `routes/login.tsx` signs in, signs up, opens invite links and adds an account.
- `routes/setup.tsx` asks the Android app's user for their server, before anyone is signed in (`lib/serverUrl.ts`).
- `routes/_app.tsx` lets only a signed-in user in, and shows [the app shell](app-shell.md).
- `routes/_app/settings/admin.tsx` lets only an admin in; `admin/users.tsx` holds `UserManagement` and `UserInvites`. `lib/settings.ts` lists
  them for admins only.
- `components/AccountSettings` is the user's own account, at `/settings/account`.
- `components/AccountSwitcher` is the avatar button, its list and the sign-out question.
- `lib/signOutMark.ts` is how the tabs know that an account signs out, and counts its unsent changes again before that. It also has
  the account's locks, and `storeSession`, by which a sign-in waits for a sign-out of the same account, but not for good. "Accounts
  and sessions" in [sync.md](../sync.md) has the rules. `SignOutAccountHost` asks, for the list and for Settings.
- What the device keeps of an account's rows and unsent changes is in the [sync map](sync.md). `lib/accounts.ts` deletes it
  with the session.
- A session that has ended does not leave the page by itself: `SyncIndicator` says so and offers to sign in again. Only the admin
  pages, which have nothing to show without one, go straight to signing in.
