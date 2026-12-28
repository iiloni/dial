---
paths:
  - "apps/server/src/{auth,context}.ts"
  - "apps/server/src/lib/{bars,invites,deleteUser,passwordAttempts,requireAdmin,requireBar,requireUser,clientIp}.ts"
  - "apps/server/src/routes/{account,admin,invites}.ts"
  - "apps/web/src/lib/{account,auth,accounts,authRedirect,admin}.ts"
  - "apps/web/src/components/{AccountSettings,AccountSwitcher,UserInvites,UserManagement}/**"
---

# Accounts and the hidden bar

- A route gets a bar only from `requireBar` (`apps/server/src/lib/requireBar.ts`), which reads it from the
  signed-in user's membership. Requests never carry a bar id; do not add one to a schema. The user
  never hears of the bar either: no screen or message names it.
- Signup hooks run inside Better Auth's transaction (`currentTransaction` in `auth.ts`). A write that
  uses `db` there is not rolled back with the account.
- A test for a new route shows that a second account can neither read nor change its rows.
- An account belongs to a tab, not to the device: `/u/<n>` in the address says which. Read the token and the
  signed-in user through `lib/auth.ts`, never from storage directly.
- The server goes by the bearer token alone and ignores the session cookie that Better Auth still sets (`hooks.before` in
  `auth.ts`): it can be another account's. An older server answers for it, so a request also leaves cookies out
  (`credentials: 'omit'`). A backup's upload cannot (`XMLHttpRequest`), and its download carries a ticket instead.
- Only the server's own 401 ends a session (`docs/sync.md`, "Whose 401 it is"). `compatibleFetch` and `sendChange` see to that,
  and reject over a proxy's as `fetch` does without a connection. A request made in another way calls `observeSignedOut`.
- The server always keeps an admin: what deletes or demotes one runs after `lockAdminMutation` and asks `isOnlyAdmin`.
- Never answer a session's token, and ask for the password again before what cannot be undone.
- What the device keeps of an account goes when its session does. The comment at the top of `accounts.ts`
  lists the places.
- Development stacks run with `REGISTRATION: open`, because seeding and the E2E tests make accounts.
  Production is `closed`, which `production-smoke` covers.
- No secret has a default in `docker-compose.yml`: an empty one stops Compose.
