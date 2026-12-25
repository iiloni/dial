# Code maps

Where each feature's code is and how its parts fit together, for whoever changes it next. What
the product should do is in [the spec](../spec.md), fields and write rules are in
[the data model](../data-model.md) and the reasons are in [the decisions](../decisions).

| Map | Covers |
| --- | --- |
| [app-shell.md](app-shell.md) | The dock, the main pages, the header, the open view, layouts and folding |
| [bar.md](bar.md) | The Bar, what the next brew starts from, and adding caffeine from it |
| [brew-logger.md](brew-logger.md) | The brew logger, its draft, Save with Undo, editing a brew, and the taste question |
| [brew-timer.md](brew-timer.md) | The brew timer, its cues and sounds, and the wake lock |
| [accounts.md](accounts.md) | Accounts, invites, user administration, the hidden bar and a user's own account |
| [settings.md](settings.md) | The Settings pages, reading and changing a setting, and the app's version |
| [cellar.md](cellar.md) | Grinders, the Burr & Zero Log, brewers, coffees, bags and frozen portions |
| [brews.md](brews.md) | Brew logs, what they take from the cellar, and the caffeine timeline |
| [caffeine.md](caffeine.md) | The Caffeine tab, the quick-add, the curve and the parts for charts |
| [drift.md](drift.md) | The Drift tab, its chart and its filters |
| [backups.md](backups.md) | Server backups, restoring them and the backup before an update |
| [engine.md](engine.md) | The calculations in `packages/shared/src/engine` |
| [sync.md](sync.md) | Synced rows, offline writes, the protocol gate and the installable app |
| [../android.md](../android.md) | The Android app, and what differs in it |
| [../ci.md](../ci.md) | The CI jobs, the merge gate and the scripts behind them |
| [../releases.md](../releases.md) | The release workflows, version codes and how clients update |
| [../branding.md](../branding.md) | Artwork, colors and type |

A feature's first change adds its map here and to the table in [AGENTS.md](../../AGENTS.md), and a
later one updates it in the same pull request. Say what the code cannot: which file to start in, and
what depends on what. Leave out what the spec or a decision already says, and put a rule for whoever
edits the code in the matching [rules file](../rules).
