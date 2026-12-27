# Dial branding

Dial looks like Catch, Throw and Bounce with the color turned down: the same warm backgrounds, glass, type and
motion, on neutral, instrument-like cards.

## The brand package

`dial-brand/` is the owner's source package, committed unmodified, as Bounce has `bounce-brand/`: icon geometry,
shared and channel tokens, outlined lettering, lockups, font provenance, tools and proofs. Never edit it by hand.
`package-manifest.json` lists 115 files with their SHA-256, which is every file but itself.

The mark is a ceramic mug seen from three quarters, with a crema ring, a latte-art dial and two wisps of steam. The
wordmark is "Dial" in Manrope 800. There is no tagline. Channels share the geometry and differ in the icon's paint:

| Channel | Paint |
| --- | --- |
| `stable` | Cinnamon Crema, `#C48352` → `#9A5B32` → `#6E3D1E` |
| `preview` | The family's violet, `#8C68FF` → `#6044CF` → `#3B2AA6` |
| `dev` | The family's sky blue, `#9AD6FA` → `#69B3F4` → `#3C86EC` |

Use the package for icons, the wordmark and lockups, and for nothing else. **Its UI colors are not Dial's**: the accent
`#9A5B32` / `#D69666`, the backgrounds `#FFF9F0` / `#191310` and the cards in its tokens differ from the palette the owner
approved below, and its handoff note asks for them. The palette here wins unless the owner says otherwise.

Things to know when building from it:

- `package-manifest.json` has an `entries` list, where Bounce's has a `files` map, and the token files are laid out differently.
- `wordmarks/source/Manrope-wght.ttf` is a text placeholder. The lettering is already outlined, so nothing needs the font. To
  regenerate it, use the real one in Bounce's `bounce-brand/wordmarks/source/`.
- `tools/render-validation.cjs` only checks that the PNG files exist, so it proves nothing in CI.

### What is generated

`pnpm brand:generate` (`scripts/generate-brand-assets.ts`) makes every file below from the package, for all three channels. `pnpm brand:check`,
which `check` and CI run, fails when the package differs from its manifest, or when one of these files is missing, was edited, or is left over.
Images may differ by one level in a pixel, since arm64 and x64 round differently; `generate` leaves such a file alone.

| Where | What |
| --- | --- |
| `apps/web/public`, with `preview/` and `dev/` | `favicon.ico` and `favicon-mark.svg` for the tab, `icon.svg` for the app's own pages, `pwa-*` and `maskable-*` for the install manifest, `apple-touch-icon.png` for iOS |
| `favicon.ico` | Stable's, for tools that list repositories |
| `mipmap-*` in `apps/web/android/app/src/main/res` | The launcher icons: the layers, Android 13's themed one, and flat ones for Android 7 |
| `drawable-*/splash*.png` there | The launch screen of Android 11 and earlier. Newer ones draw the launcher icon |
| `values/brand_colors.xml` there | The glow behind the icon on the launch screen |

No other artwork may be put in these places. The page colors in `values/colors.xml` are the interface's, so they are written by hand.
`BrandLockup` imports its lockups from the package itself.

A build links the icons of its own channel, and its manifest carries that channel's name. The service worker keeps what a page shows, and
leaves out what is only read while installing: `pwa-*`, `maskable-*` and `apple-touch-icon.png` (`globIgnores` in `vite.config.ts`).

### Opening from an iPhone's Home Screen

iOS takes nothing from the manifest for this. It shows an `apple-touch-startup-image` made for exactly the phone's screen, and otherwise white.
So in a Safari tab `lib/launchImage.ts` draws one in the page's own color, light and dark, or only the chosen theme's: for the phone's
screen, and for both of an iPhone Duo's. iOS keeps the image from when the app was added, so an app that was added earlier, or a theme changed
since, needs it to be removed and added again. WebKit may still show a white frame in dark mode
([bug 311569](https://bugs.webkit.org/show_bug.cgi?id=311569)).

### Choosing an icon

**Dev and preview builds can wear another icon**, chosen in Settings > Appearance: their own channel's or that of an earlier one, so a
stable build has nothing to choose (`lib/appIconChannels.ts`). The choice is the device's. On Android it switches the launcher's entry
(`AppIcons.java`), and in a browser the icons and the install manifest.

## Neutrals, type and motion

Taken from the siblings' `styles.css` unchanged: `--background`, `--foreground`, `--card`, `--popover`, `--secondary`,
`--muted-foreground`, `--accent`, `--border`, the glass tokens, the radii and the safe-area variables. Two are a little
darker in light than theirs, which fall short on a row of Settings: `--destructive`, `oklch(0.52 0.19 27)`, where theirs has
4.21:1, and `--muted-foreground`, `oklch(0.51 0.014 70)`, where theirs has 4.46:1.

| Token | Light | Dark |
| --- | --- | --- |
| `--background` | `oklch(0.965 0.008 85)`, `#F6F3ED` | `oklch(0.205 0.01 70)`, `#1A1612` |
| `--card` | `oklch(1 0 0)`, `#FFFFFF` | `oklch(0.255 0.012 70)`, `#27221D` |

Text is Figtree and titles are Bricolage Grotesque. Motion uses the shared presets in `apps/web/src/lib/motion.ts`.

## Burnished Crema

The accent, approved by the owner on 2026-12-24. All builds use it, whatever icon they wear.

| Role | Light | Dark |
| --- | --- | --- |
| `--brand`: primary buttons, switches, the dock's chosen tab, links, focus ring, chart line | `#853D1E` | `#E5A172` |
| `--brand-foreground`: lettering and icons on `--brand` | `#FFF9F0` | `#292B2D` |

| Pair | Light | Dark |
| --- | --- | --- |
| Lettering on `--brand` | 7.48:1 | 6.55:1 |
| `--brand` on the page | 7.07:1 | 8.26:1 |
| on a card | 7.83:1 | 7.27:1 |
| on a popover | 7.83:1 | 6.84:1 |
| on glass over the page | 7.42:1 | 7.23:1 |
| on glass over a card | 7.68:1 | 6.82:1 |
| on `--secondary` | 6.37:1 | 6.29:1 |
| on `--accent` | 6.37:1 | 5.85:1 |

## Status and data colors

Only these, and only for what they name. "Lowest" is the lowest contrast on any surface above, always on `--accent`; on the page
and on cards every one has at least 5.3:1 in light and 6.4:1 in dark.

### Freshness

| Token | Light | Dark | Lowest, light / dark |
| --- | --- | --- | --- |
| `--fresh-resting` | `#556270` | `#9FB0C2` | 5.07 / 5.73 |
| `--fresh-peak` | `#2E6F4E` | `#7CD0A1` | 4.88 / 6.90 |
| `--fresh-aging` | `#8C5A08` | `#E6B85C` | 4.77 / 6.89 |
| `--fresh-frozen` | `#2C6487` | `#84C0E6` | 5.21 / 6.45 |

A badge always has its word: "Peak · 12d". An undated bag's badge uses `--muted-foreground`.

### Taste

| Taste | Token | Mark | Light | Dark | Lowest, light / dark |
| --- | --- | --- | --- | --- | --- |
| Balanced | `--taste-balanced` | ● circle | `#2E6F4E` | `#7CD0A1` | 4.88 / 6.90 |
| Sour / Sharp | `--taste-sour` | ▲ triangle up | `#8C5A08` | `#E6B85C` | 4.77 / 6.89 |
| Bitter / Harsh | `--taste-bitter` | ▼ triangle down | `#96333B` | `#E88B90` | 6.03 / 5.16 |
| Both Sour & Bitter | `--taste-both` | ◆ diamond | `#6E438C` | `#C59BE0` | 6.01 / 5.53 |
| Watery | `--taste-watery` | ○ hollow circle | `#3A6289` | `#8BB8E0` | 5.20 / 6.07 |
| Syrupy | `--taste-syrupy` | ■ square | `#7A4B2A` | `#D8A47B` | 5.96 / 5.76 |
| Not tasted | `--muted-foreground` | – short dash | | | |

A brew ground from frozen keeps its taste's shape, drawn hollow in `--fresh-frozen` with a dashed outline, so a balanced one is not read as
Watery.

### Caffeine

The curve is `--brand`. Over budget and over the bedtime cutoff is `--caffeine-over`, `#B03A2E` / `#F08A7E` (lowest 4.90 / 5.23), with
the word "over".

## Rules

- **Cards are neutral**: `--card` and `--border`, never a tint. Nobody can give anything a color. Tasting notes are plain chips.
- **Tabular numerals** on timers, weights, ratios, grind settings, ages, costs and mg.
- Bar controls are at least 44 px, and the logger's steppers and timer buttons at least 56 px **(default)**.
- Text needs 4.5:1 against every surface it sits on, and controls and chart marks 3:1. A new color has to be measured in both schemes, glass
  as it is painted.
- What is chosen among many, such as a day in the calendar, is `glass-chosen`: the siblings' light circle, with a ring of 55% `--foreground`
  where theirs has 45%, for 3:1 on a light sheet.
- A tint on a tint is too dark for muted text: a chip on a row of Settings has an outline instead.
- Meaning never rests on color alone: a word or a shape goes with it.
