---
paths:
  - "dial-brand/**"
  - "apps/web/public/**"
  - "apps/web/android/app/src/*/res/**"
  - "scripts/generate-brand-assets*.ts"
  - "scripts/check-brand*.ts"
  - "apps/web/src/lib/launchImage.ts"
---

# Artwork and accent colors

**Read [docs/branding.md](../branding.md) before changing artwork or accent colors.**

- `dial-brand/` is the owner's source package. Never edit it by hand, and never format it: every file has to match its hash in
  `package-manifest.json`.
- Everything in `apps/web/public`, and Android's launcher icons, launch images and `brand_colors.xml`, is generated: change
  `scripts/generate-brand-assets.ts` and run `pnpm brand:generate`. `pnpm brand:check` refuses an edited, missing or left-over file.
- Look at a changed icon at its real size, in light and dark: the tab, an installed web app, and the launcher with round, square and
  themed masks.
- An icon that a page shows has to be in the service worker's list, and one that only an installation reads must not be.
- Take icons, the wordmark and lockups from it. Never take its UI colors: the interface uses Burnished Crema and the family's
  neutrals, which the owner approved.
- A new accent, status or chart color needs its contrast measured on every surface in both schemes, and a word or shape beside it.
