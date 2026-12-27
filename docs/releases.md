# Releases

Dial publishes a server image, `ghcr.io/iiloni/dial`, for linux/amd64 and linux/arm64, and a signed Android APK with its SHA-256
file on [GitHub Releases](https://github.com/iiloni/dial/releases). The image holds the web app, the server and its migrations.
Publishing never deploys: whoever runs a server pulls the image ([deployment.md](deployment.md)). Why it works this way is in
[ADR 0008](decisions/0008-releases-and-deployment.md).

**Publishing is off** until the owner has gone through the checklist below. Until then every workflow here stops before it builds,
tags or publishes anything.

## The owner's checklist

Work through it from top to bottom. Every step is the owner's own: an agent needs specific approval for each. Never put a password
or a key in a chat, an issue or a pull request.

**Decide first**

1. [ ] **A licence.** The repository is public and has none, so nobody else may use or change the code. Add a `LICENSE` file, or leave
   it so on purpose. A release does not need one.

**The signing key**

2. [ ] **Make a key for Dial alone**, outside every checkout, with JDK 21. It asks for a password and for a name, which anyone can read
   in the APK:

   ```bash
   umask 077
   mkdir -p ~/.local/share/dial-signing
   keytool -genkeypair -storetype PKCS12 \
     -keystore ~/.local/share/dial-signing/release.keystore \
     -alias dial -keyalg RSA -keysize 3072 -validity 10000
   ```

3. [ ] **Back up that file and its password**, off this machine. Without them no installed app can be updated again: everyone would have to
   uninstall Dial, and lose what had not synced.

**GitHub**

4. [ ] **Enter four Actions secrets.** Either under **Settings > Secrets and variables > Actions > Secrets**, or in a terminal. The last
   three commands ask for the value and do not show it:

   ```bash
   base64 -w 0 ~/.local/share/dial-signing/release.keystore | gh secret set ANDROID_KEYSTORE_BASE64 -R iiloni/dial
   gh secret set ANDROID_KEYSTORE_PASSWORD -R iiloni/dial
   gh secret set ANDROID_KEY_ALIAS -R iiloni/dial      # dial
   gh secret set ANDROID_KEY_PASSWORD -R iiloni/dial   # the same password: PKCS12 has only one
   ```

5. [ ] **Protect the tags** (recommended). Under **Settings > Rules > Rulesets**, add a tag ruleset for `v*` that restricts updates and
   deletions, but not creations, which the workflows do.
6. [ ] **Turn publishing on.** Under **Settings > Secrets and variables > Actions > Variables**, add `RELEASES_ENABLED` with the value
   `true`. Any other value, `TRUE` too, keeps it off.

**The first release**

7. [ ] **Run the production test**, which CI does not: `E2E_FIREFOX=1 ./scripts/dev.sh production-smoke` on the commit you release. It builds the
   image and tries a first start, offline use, a backup and a restore. Repeat it before a release that changes any of these.
8. [ ] **Look at what it will be**, which changes nothing: `git fetch origin --tags`, then `./scripts/release.sh preview minor --dry-run`
   and `./scripts/release.sh changelog`. With no tag yet the version is `0.1.0-preview`, and the notes cover everything so far.
9. [ ] **Start it.** Under **Actions > Tag release > Run workflow**, on `main`, choose `preview` and `minor`. It tags `main` and starts
   **Release**, which waits for CI if it has to.
10. [ ] **Make the image public.** GitHub makes a new package private, even in a public repository. Open **Packages > dial > Package
   settings > Change visibility**. Until then a server has to sign in to pull it. Under **Manage Actions access** on the same page, the
   repository should be listed with the role Write.
11. [ ] **Try it.** Set up a server with the image ([deployment.md](deployment.md)), and install the APK on a phone. The Update page of both
    says `0.1.0-preview`. On an iPhone, add Dial to the Home Screen, close it fully and open it, in light and in dark: it should open on
    the page's color, with no white flash.
12. [ ] **Try an update** with the second preview: update the server, open the app, and let it update itself.
13. [ ] **Go stable** when it is good: **Actions > Promote release** with the preview's tag, such as `v0.1.0-preview`. The app of the
    stable channel installs beside the preview one, with its own data.

## Channels and versions

| Channel | Git tag | Image tags | Android app |
| --- | --- | --- | --- |
| Stable | `v0.1.0` | `0.1.0`, `stable`, `latest` | `org.iloni.dial` |
| Preview | `v0.1.0-preview` | `0.1.0-preview`, `preview` | `org.iloni.dial.preview` |
| Dev | none | none | `org.iloni.dial.dev`, never published |

A version is `MAJOR.MINOR.PATCH`, with `-preview` and nothing more on the preview channel. A preview becomes stable by tagging the same
commit without the suffix, which builds it again. Never move or reuse a published tag. A release that is older than its channel's newest
does not move `stable`, `preview` or `latest`.

A server's `DIAL_CHANNEL` and `DIAL_VERSION` are build arguments of the `Dockerfile`. The web build and Gradle read variables of the same
names, and `release.yml` sets them for all three. Without a version the Update page says "Development build".

**Android version codes** are 1,300,000,000 plus the number of the Release run, so 1,300,000,001 to 1,399,999,999 (`scripts/release.ts`,
and `build.gradle` refuses any other). Catch uses its bare run numbers, Throw starts at 1,000,000,000, Bounce at 1,100,000,000, and
1,200,000,000 belongs to another app. Android takes no update with a lower code, so:

- Keep `release.yml` under its name. A new workflow counts from 1 again and would need a higher base.
- Finish or retry a release before starting the next. A run that is run again keeps its code.
- A patch to an older version gets a higher code than the newest release has. Whoever installs it needs a later release to get on.

## The workflows

| Workflow | Starts | Does |
| --- | --- | --- |
| **Tag release** | By hand, with a channel and `patch`, `minor` or `major` | Tags the chosen commit and starts Release |
| **Promote release** | By hand, with a preview's tag | Tags the same commit as stable and starts Release |
| **Release** | A pushed `v*` tag, or by hand on such a tag | Builds, signs and publishes |

None starts with a pull request or a push to `main`. Tags made by a workflow start nothing by themselves, which is why the first two start
Release.

Release checks the version, the notes and the secrets before it builds. It then needs CI to have passed: a full pass on the tagged commit,
or on [the approved pull request](ci.md#what-gets-merged) that brought the same files to `main`. A pull request that ran only the tests
its change needed, or went without the [Android build](ci.md#native-android-build), is not enough. Finding neither, it starts CI on the
tag and waits up to 2 hours. CI that failed there has to be run again by hand.

While the last [full run on `main`](ci.md#full-runs-on-main) is red, nothing older than its commit can be released, and that includes
promoting a preview. The commit itself or a later one can, once it passes a full run of its own.

The APK and the image are built side by side. When both are done, and the tag still points at the commit they came from, Release uploads
the APK to a draft, moves the channel's image tags and publishes the draft. A preview is never GitHub's latest release.

### When something fails

| What happened | Do |
| --- | --- |
| Release says that the last full run on `main` failed | [Look at that run](ci.md#full-runs-on-main), then release its commit or a later one. |
| Release failed otherwise | Open that run and choose **Re-run failed jobs**. It picks up its draft and keeps its version. |
| Tag or Promote release made the tag, but Release did not start | `gh workflow run release.yml -R iiloni/dial --ref v0.1.0-preview` |
| `Resource not accessible by integration` | See below. No tag was made. |
| The release is published, but wrong | Make a new version. Nothing overwrites a published one. |

Running Tag release again makes another version. GitHub refuses to let a workflow tag a commit whose files in `.github/workflows` differ from
those on `main`, as when a workflow changed after the preview. GitHub does not say so; it is the likely reason. The run's summary then has
the commands to make and push the tag yourself, which starts Release.

### From a terminal

`./scripts/release.sh` needs Node 24 and `pnpm install`. It never fetches or pushes. Without `--dry-run` it makes a local tag; pushing that
publishes.

```bash
git fetch origin --tags
./scripts/release.sh preview minor --dry-run
./scripts/release.sh stable promote v0.1.0-preview --dry-run
./scripts/release.sh changelog                  # what is not released yet
./scripts/release.sh changelog v0.1.0-preview   # one release
```

The notes come from tags and Conventional Commits. No changelog is committed.

To build a signed APK locally, set `DIAL_VERSION`, `DIAL_CHANNEL`, `DIAL_VERSION_CODE` (in the range above), `ANDROID_KEYSTORE_PATH`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Then run `pnpm --filter @dial/web android:sync` and, in
`apps/web/android`, `./gradlew assemblePreviewRelease`.

## How clients update

A server's version is what its apps update to. Settings > Update shows both.

- **Browsers** get the new web app from the server, and offer to reload into it.
- **The Android app** asks its server when it opens, when it is returned to and every five minutes. It offers a newer release of its own
  channel once, and Settings > Update installs it. `AppUpdatesPlugin` downloads that exact release from this repository's GitHub releases,
  follows redirects only to GitHub's own hosts, and checks the SHA-256, the application ID, the version, a higher version code and the
  signing certificate. Android then asks the user to confirm, and the first time to allow Dial to install apps. Accounts, rows and unsent
  changes stay.
- A server without a release, such as one built from a checkout, offers its apps nothing.

A release's version is not the protocol's. An app too old for its server's protocol is told so, keeps its changes and goes on working offline
([ADR 0003](decisions/0003-offline-and-protocol.md)).

An APK signed with another key, such as a debug build, cannot be updated. Sync before uninstalling it: its unsent changes go with it.
