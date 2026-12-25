# 0001: Stack, copied from Throw, Bounce and Catch

Status: accepted (2026-12-25)

## Context

Dial is the fourth self-hosted, offline-first app of one owner. Its platform needs are those of Catch, Throw
and Bounce. Its subject, a coffee bar, is not.

## Decisions

**The stack is the family's.** A Vite and React client with TanStack Router and TanStack DB, Tailwind v4 and
shadcn/ui; a Hono server on Node with Better Auth and Drizzle on Postgres; Electric behind an auth proxy; an
outbox; Capacitor for Android. Tooling is pnpm workspaces, Biome, Vitest, Playwright and one Docker Compose
stack per worktree, with the same PR labels and `validation` check.

**Files that should be the same everywhere come from foundation** ([0006](0006-shared-files.md)). Everything else is
copied once, renamed to Dial's names and then Dial's own.

**Take the newest version of each file.** The siblings differ, and Throw is usually ahead. The sync code is the
exception: it starts from Bounce, with the fixes Catch made to it. Before copying something, look at when each sibling
last changed it. `node tools/port-check.ts` in the foundation checkout lists recent fixes that a sibling may lack.

**Copied platform code keeps its layout and file paths** (`apps/web`, `apps/server`, `packages/shared`), so a fix can
be carried between the apps as a small patch.

**Left out, because v1.0 has no use for them:** BlockNote, Shiki and ProseMirror (notes are plain text, which saves about
1 MB of the offline bundle), MCP, webhooks, the GitHub integration, tags and their colors, reminders and push.

**Charts are hand-built SVG** with CSS custom properties and a table for screen readers, as Bounce's are. A chart library
would cost bundle size and make the burr and zero annotations harder.

**Inherited behavior stands unless a decision here changes it.** Throw's ADRs 0002 (offline persistence and the outbox), 0003
(protocol gate), 0016 (several accounts on a device) and 0018 (users and invites) apply. As in Bounce, registration is `open` or
`closed` and a valid invite always works, and the last write wins per field, so Throw's 0005 (conflicts) does not apply.

**Separate server, accounts and database.** Nothing reads another app's data.

## Consequences

- A fix to copied code that is not shared is made by hand in each repository that needs it.
- Dial runs beside the others on one machine, so its names, ports, volumes and pnpm store are its own (`AGENTS.md`).
