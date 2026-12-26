# 0003: Offline writes and the protocol gate

Status: accepted (2026-12-25)

## Context

A brew is logged standing at the machine, often on a phone with a poor connection, and must never be lost. Dial takes the
siblings' design: rows in SQLite on the device, writes through an outbox, and Electric streaming changes back. It differs from Bounce in one
way that matters: one tap on Save changes rows in three or four collections.

## Decisions

**The design is inherited.** Synced rows are kept per account in SQLite, on OPFS in a browser and natively on Android. `write()` changes the
collections at once and queues the request in IndexedDB. One tab sends the queue in order until the server has it. A write is dropped only when the
server refuses it, and the user is told.

**The last write wins per field**, in the order writes reach the server. Fields that only make sense together travel as one.

**The server works out the consequences, and the device predicts them with the same code.** Logging a brew sends one request. The server
stores the brew, takes the dose from the bag or portion, and makes the caffeine entry in one transaction. The device runs the same helpers from
`packages/shared` to show all of it at once, and sends nothing for the rows it only predicted
([data model](../data-model.md#answers)). The alternative, a request per row, could leave a brew without its weight when one is refused.

**Weights are changed by difference, on the server's own numbers.** Two devices that log a brew offline both take their dose. Only Adjust Weight sets an
absolute value, since it states what the scale says. Each brew records what it really took (`deductedGrams`), so undoing one from a nearly empty bag gives
back 10 g and not 18.

**An edit always changes a synced column and answers its real `txid`.** `{ txid: null }` is only for a create that adds nothing and a delete that
finds nothing. Bounce also allows it for an unchanged edit. Dial does not: if the first answer was lost, the device would keep nothing, show old text
after an offline restart, and could then save over the newer text ([data model](../data-model.md#answers)). The rows a write changes besides its own are part of this: they are touched
even when their values come out the same, because the device waits for the transaction in each collection it changed.

**Creates and deletes are safe to replay.** Ids come from the device, and a caffeine entry made for a brew has the brew's id. The answer to a
repeat names a transaction by which the server had the change (`appliedTxid`), so that the device keeps it until it streams ([sync](../sync.md#lost-answers)).
The field is optional and older apps ignore it, so the protocol stays 1. Touching the row again and answering a new `txid`, as for an edit, was the alternative:
a late repeat would then write to rows that others have changed since, and what the device predicted could cover those.

**Every data request carries `X-Dial-Protocol`**, starting at 1. The server states the range it supports at `GET /api/compatibility` and answers 426
outside it. An incompatible client waits, with its queue and its rows intact, until one side is updated. Health, compatibility, version and sign-in requests are
never gated. The version rises only for a contract that older clients or servers can't use.

## Consequences

- An offline device can overwrite a newer edit of the same field. It can't remove another device's brew.
- A weight that was adjusted by hand and brews that arrive later combine in the order they arrive, which can be off by a dose. Adjust Weight puts it
  right.
- The shared helpers for weights, `status`, portions and snapshots are part of the contract. Changing what they compute changes what devices show until
  the server answers, but not what is stored.
