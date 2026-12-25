---
paths:
  - "apps/web/src/**"
---

# The web app's interface

- Style with Tailwind utilities and the tokens in `apps/web/src/styles.css`. Tokens already handle dark
  mode via `light-dark()`, so avoid `dark:` variants. `docs/branding.md` lists every color and what it is
  for; add its status colors to `styles.css` with the first screen that needs them.
- Design for touch first: no hover-only controls on mobile widths, and targets at least 44 px tall. The
  app draws edge to edge, so pad fixed UI with the `--safe-*` tokens.
- Controls appear only when they are usable. Do not add UI that advertises capability.
- Feature components go in `apps/web/src/components/<Name>/<Name>.tsx` with a `<Name>.test.tsx` next to
  them.
- Motion uses the presets in `apps/web/src/lib/motion.ts` and respects reduced motion.
- The production server's content security policy (`apps/server/src/lib/securityHeaders.ts`) blocks
  scripts, frames and requests to other origins that work on the dev server.
- Also run the affected E2E cases in Firefox when changing navigation, scrolling, fixed or sticky layers,
  focus, keyboard handling or browser APIs with different engine support (`docs/ci.md`, "Targeted Firefox
  testing").
- For visual rendering bugs, verify painted frames rather than computed CSS alone.
