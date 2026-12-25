---
paths:
  - "dial-brand/**"
  - "apps/web/public/**"
  - "apps/web/android/app/src/main/res/**"
  - "scripts/generate-brand-assets*.ts"
---

# Artwork and accent colors

**Read [docs/branding.md](../branding.md) before changing artwork or accent colors.**

- `dial-brand/` is the owner's source package. Never edit it by hand, and never format it: every file has to match its hash in
  `package-manifest.json`.
- Icons in `apps/web/public`, and the PNGs in Android's `res`, are generated: change `scripts/generate-brand-assets.ts` and run `pnpm brand:generate`.
- Take icons, the wordmark and lockups from it. Never take its UI colors: the interface uses Burnished Crema and the family's
  neutrals, which the owner approved.
- A new accent, status or chart color needs its contrast measured on every surface in both schemes, and a word or shape beside it.
