# 0002: Rows belong to a hidden bar

Status: accepted (2026-12-24, owner decision)

## Context

The first version has isolated accounts on one server. Sharing bags or recipes is out of scope for v1.0 but likely later. Rows
keyed by user would make it a rewrite of every table and filter. Bounce met the same question with its hidden home.

## Decisions

**Product rows hang off a bar.** Every account gets one `bars` row and one `bar_members` row at signup, in the account's
transaction. Gear, coffees, bags, portions, brews and caffeine entries carry a `bar_id`.

**The server checks membership on every query**, through `requireBar`. An id in a request is never trusted on its own; a row in another
bar answers as if it did not exist.

**Shapes filter by membership**: `bar_id IN (SELECT bar_id FROM bar_members WHERE user_id = $1)`, with an explicit column list.

**The bar holds the time zone.** Roast dates, days since opening and the caffeine day are read in it, so all devices agree.

**Settings and caffeine stay per user.** What someone drank is theirs, also in a bar that is shared one day. Their shapes filter on
`user_id` as well. A brew records who logged it.

**The bar is invisible.** There is no name, switcher, member list, invitation or role. "Bar" in the app is the home page.

## Consequences

- Sharing can be added by inserting membership rows. Roles, a choice of bar and account deletion would need decisions then.
- Invites create accounts on the server. They never add a member to a bar.
