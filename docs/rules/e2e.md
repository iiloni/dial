---
paths:
  - "e2e/**"
  - "playwright.config.ts"
---

# End-to-end tests

- Run the affected specs or cases with `./scripts/dev.sh e2e <file> [--grep <pattern>]` and the
  host-scaled worker count. Reserve `--workers=1` for low-memory hosts or isolating a flaky test.
  When to run Firefox or the full suite is in `docs/ci.md`.
- Long runs, above all repeats of a flaky test, go to GitHub: `node scripts/start-e2e.ts` (`docs/ci.md`, "Chosen E2E tests").
- Import `test`, `expect` and Playwright types from `./fixtures` in E2E specs. Its browser
  fixture restarts app loads that Chromium drops with `net::ERR_NETWORK_CHANGED` when
  another stack changes the host's networks. The app retries its own data requests.
- An E2E test that only uses `request` is tagged `@api` and runs once in the `api` project
  instead of once per layout. The `android` project is Chromium with a phone viewport.
- A test that changes the whole server, such as restoring a backup, is tagged `@alone`. It runs only with
  `E2E_ALONE=1`, which gives one worker. CI has a step for these tests on the last desktop shard, after its others,
  and a chosen run on GitHub takes them only by themselves. Leave the seeded admin as it was.
- **CI runs the tests against a production build**, and `./scripts/dev.sh e2e` against the dev server, so a test has to pass on both.
  When one fails only in CI, run it with `./scripts/dev.sh e2e-production <file>` (`docs/ci.md`, "The production build").
- A test can `import('/src/lib/brews.ts')` inside `page.evaluate`. The dev server has every module at its source path, and the
  build gets one for each path that a file in `e2e` names (`scripts/e2e-source.ts`). Write it as a whole, in single quotes.
- To block, delay or look for a request for the app's code, match it with `codeOf` in `e2e/builds.ts`: a build has other file names, and joins
  small modules into the file that uses them. Check that the request came, or the test can pass without testing anything.
- Tag a test `@development` only when a build can't run it, and write the reason above it. CI runs those on a dev stack of their own,
  where `sql` in `e2e/helpers.ts` would reach the other stack's database.
- A build holds one request per table open for up to 20 seconds, where the dev server's client asks again every second. So a test that waits
  for an answer has to change something first, and `networkidle` may never come (`modulesLoaded` in `e2e/server-connection.ts`). `page.route` and `setOffline` leave an open request alone, which still brings the next
  change: cut the server off with `disconnect` (`e2e/helpers.ts`), and call `endOpenRequests` (`e2e/server-connection.ts`) after a route of your own.
- Traces slow every E2E test, so only the rerun of a failed test records one
  (`playwright.config.ts`). A test that passes on its rerun is reported as flaky, which fails CI.
- `shard` in `ci.yml` splits each browser project over runners. Add one when a project takes
  much over ten minutes.
- A runner in CI runs three tests at once, so a page can take a second to follow a new size. Before measuring once after a
  resize, call `resizeTo` (`e2e/sizes.ts`), which waits until the layout has followed and stands still, and never a fixed time.
- To check that a page is in reach at every size, use `testEverySize` (`e2e/sizes.ts`). It splits
  the sizes over tests that run side by side, so that none comes near its time limit.
- **A new page, view or sheet gets a line in `PAGES` of `e2e/pages.ts`**, with words that only it says once its
  rows are there (`shows`), so that a page that stays blank fails. `text-size.spec.ts` checks that
  its text fits at Android's larger font sizes, and `audit.spec.ts` checks it in light and dark at each foldable
  size: whether every text and icon has the contrast the spec asks for, and whether any frame flashes as it opens and folds.
  Both read what was painted (`paint.ts`), since glass and opacity decide what is behind a text. Fix what it finds, or the
  measurement; don't leave a page out. Only `/setup` is not there: it is a page of the Android app.
- `text-size.spec.ts` looks at every page at one fixed time (`CLOCK`), so it finds the same at any hour. What moves with the
  clock needs a test that goes through the times, as `caffeine.spec.ts` does for the curve. Set a page's time with `setDate`
  (`e2e/clock.ts`), not with Playwright's `clock`, which also holds up the animations of a second tab.
- The audit's tests that see the usual account share one per worker (`prepare` in `e2e/pages.ts`), storage included. Mark a page
  whose opening changes something with `changes`, which gives it an account of its own, and undo what a test itself stores.
- The recorded opening looks on for a second and the folds take fixed times, since what flashes is found only by looking. Any other wait is for something: a
  page's words, its rows, or that it stands still (`standsStill` in `e2e/sizes.ts`).
- Which recorded frames count as a flash is decided in `e2e/frames.ts`, without a browser. Chromium can hand frames over in the
  wrong order and stamp them late, so change that rule only with a sequence of frames in `scripts/frames.test.ts`.
- `createAccount` gives an account that has chosen Streamlined. Pass `null` for one that is still to be asked, and use
  `chooseMode` after signing up by the form.
