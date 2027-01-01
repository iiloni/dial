# Sync and offline writes

How a row gets from Postgres to a device and an edit gets back, and how to add a synced collection. What a write
must answer is in [the data model](data-model.md#answers), and why it works this way in [ADR
0003](decisions/0003-offline-and-protocol.md). The design is Throw's (its ADRs 0002, 0003 and 0016), as Bounce
and Catch changed it.

- [How it works](#how-it-works): [down](#down), [up](#up), [taken changes](#taken-changes), [blocked
  changes](#blocked-changes), [predicted rows](#predicted-rows), [tabs](#tabs), [accounts and sessions](#accounts-and-sessions), [the
  protocol](#the-protocol-and-updates), [the Android app](#in-the-android-app)
- [Add a collection](#add-a-collection) and [change one](#change-a-collection)
- [Known limits](#known-limits)
- [Test it](#test-it)

## How it works

### Down

The server's shape proxy (`apps/server/src/routes/shapes.ts`) chooses the table, the columns and the filter; a
request chooses only where in the log to go on. Every answer it gives, an error too, says `Cache-Control:
no-store`: a snapshot from the HTTP cache counts as caught up and would show old rows as current.

Each tab streams every shape and saves it to the account's SQLite database on OPFS (`lib/localStore.ts`).
Without OPFS the rows are kept in memory. Electric's client ends a stream for good over an answer that is not
Electric's, such as a proxy's or one cut off halfway. `compatibleShapeFetch` (`lib/compatibility.ts`) makes
those errors, and `retryingShape` (`lib/shapeRetry.ts`) tries again after them.

Electric's client would have each stream wait by itself, for up to 32 seconds, so one collection could stay
behind while the others were syncing again. Here a stream waits 10 seconds at most, and all that wait try again:

- when one of them gets through
- when the server answers the compatibility check after it had not. After a failure that check comes before the
  next request, as it is answered at once and a held shape request is not
- when the device has a connection, or the app is returned to (`onConnection` in `lib/localStore.ts`)

A try brought forward comes no sooner than a second after the stream's last one. A 429, or an error with a
`Retry-After`, is left to Electric's client, which waits at least as long as the server asks.

The outbox waits by itself: see [when the server is back](#when-the-server-is-back).

**A start asks only for what has changed.** A page goes on from the place saved with the device's rows. Electric's own
collection would not: it takes all rows again on every start of a shape whose filter has a subquery, as all but
`userSettings` and `caffeineEntries` have. Electric gives each such row "tags", which say what let it in, and names those when rows move out, as
when a user no longer belongs to a bar. The collection does not save them. So `Stream` (`lib/shapeLog.ts`) tells it that
none are needed, and takes all rows from the server only when the log

- says that rows have moved out. The rows of a bar that the user has left go at the next start, or at once on an open page.
- changes a row that the device does not have.
- is read from its start again without a 409. Electric's client does that when its answers bring it no further, as from a
  proxy that keeps one, and does not tell its collection. The device's rows would stay beside the new ones, also those that
  are gone.

After a 409 the collection hears that the log is another one, and drops the device's rows by itself. What came before the 409
can still make it start over, as it is looked at only once the device has given its rows.

`fetchFor` tells the two apart by the `cache-buster` that Electric's client adds to the request it makes after a 409. A 409 that
passed through does not tell: the client also asks for the next part ahead of time, and can go back to the start without having
used that answer.

The device's rows stay on screen until the server's are in. The saved place goes on saying that the rows had tags, so an
older build on the same device, which does not look for rows that move out, still takes all of them.

### Up

`write()` (`lib/collections.ts`) changes the collections at once and stores the change in the account's outbox,
an IndexedDB database, before it is on screen. One tab sends what is in it, one request at a time, in the order
the changes were made.

| What happens | What the outbox does |
| --- | --- |
| No connection, a server error, a proxy's answer, a timeout | Tries again, for as long as it takes |
| A proxy's refusal, while the server itself is there | The same, and says [what is blocked](#blocked-changes) |
| The server's own 401, or a protocol it does not speak (426) | Waits for a sign-in or an update |
| The server refuses the change (another 4xx of its own) | Drops that change, undoes it, says so and sends the rest |
| The answer was lost | Sends the change again, which every route must allow |

**In the tab that keeps the outbox, a change is safe once it is on screen**, also if the page reloads or closes right
then. The browser stores it behind every earlier transaction on the outbox, and ends one that was left open only when the
page has heard its answer, which a busy page does late. That goes for the transactions of other tabs too. So reads are
committed as they are asked as well, and none writes what depends on its own read. The few exceptions are in [Known
limits](#known-limits).

An answer is the server's own only with the `X-Dial-Protocol` header, which it puts on all of them. A gateway
in front of it can refuse a request too, and that must not drop the change by itself.

#### Whose 401 it is

**Only the server's own 401 ends the session** (`observeSignedOut` in `lib/compatibility.ts`). A proxy or a network that
wants a sign-in can answer 401 too, and the device then behaves as when the server cannot be reached: it keeps the session
and what waits, and tries again. A change that such a 401 refuses can be [blocked](#blocked-changes).

A 401 without the server's header may still be the server's, under a page that the proxy put in its place. So the device asks
`/api/auth/get-session`, which answers 200 for an ended session too, with `null`, and only that `null` ends the session. All
requests that are refused at once share one question, which gets 10 seconds, and none waits longer than its own limit.

- Better Auth's client forgets the user over any 401, so one without the header reaches it as a 503 (`lib/auth.ts`), and the
  admin's pages stay open. A sign-in is left out: a wrong password behind such a proxy must still say so.
- While a proxy's 401 keeps the shapes from the app, the server gives no rows, so a page goes on waiting for a slow device's
  own (`serverGivesRows`, under [Known limits](#known-limits)). A page that has asked for no shape yet hears of the refusal from
  that question. It notes that, and any other failure of the shape, as the shape's own request would, so it says "Offline"
  too. Rows in answer to it end nothing and are no return of the server: the shape's own request follows, and tells. A failure
  of the compatibility check before it is not noted. A page that is offline stops waiting (`useAwaitingSync`), and would show
  that it has no rows while the device's are still to come.
- The app then stays offline until a shape is answered, which for a `live` request takes the server 20 seconds while nothing
  changes. So a request that is held for two, or for twice as long as the proxy last took to refuse it, counts as let
  through (`noteLetThrough`). Mostly the first request without `live` is answered sooner ([when the server is
  back](#when-the-server-is-back)), so this is for one that is refused again within 30 seconds. It ends "Offline" once no
  shape is refused any more, unless one fails for another reason, a change waits or the device has no connection. It is no
  [return](#when-the-server-is-back) of the server.

A change leaves the outbox when the server has it. Its row stays as the device changed it until Electric streams
the transaction the server named (`txid`), and the next change waits for that, for up to 30 seconds. A row that
takes longer stays on screen all the same.

**So an edit always changes a synced column and answers the real `txid`**, also when every value is what it was.
`{ txid: null }` is only for a create that is repeated or adds nothing, and for a delete that finds nothing. With an
`appliedTxid` beside it, the server had the change from [an earlier try](#lost-answers).
Setting or clearing `deletedAt` is an edit. An edit that answers null after a lost answer would keep nothing on
the device, and one whose `txid` never streams would hold up everything behind it. A device never sends a
request that would change nothing by design: leave the change out instead.

#### When the server is back

After each failed try the outbox waits twice as long, up to 78 seconds. The connection returning or the app coming
back ends that wait. So does the server, which can be away while the device keeps its connection (`onServerBack` in
`lib/compatibility.ts`). It is back when:

- it answers the compatibility check after it had not. In production the server can hold a shape request for 20
  seconds, so waiting for a shape's answer could take that much longer
- a shape that had itself failed gets through, as after a restore or while the database was away: the check is answered
  all along then

**The first request after a shape's failure asks without `live`** (`lib/shapeFetch.ts`), so a server that is back answers at
once with what there is now. A shape that is up to date otherwise asks with `live`, which the server holds for some 20 seconds
while nothing changes, and nothing would tell the outbox before that. It asks so until it gets through, and the next request
is held as usual. Then not again for 30 seconds, or until the outbox gets to another change (`canTellOfReturn`): each answer
counts as a return, so a shape whose `live` requests alone fail would be asked without end. Only an answer counts, never a
request that is held: with its database away, the server too can take many seconds to say so.

The outbox is woken once for a return, and adds no request to a server that is still away.

- **A shape that synced all along does not wake it**, or a change that a proxy refuses would be sent over and over while
  another shape keeps failing. While a proxy refuses the change or answers it itself, only the check wakes it, since
  shapes can also fail now and then.
- **The shapes wake it at most every 30 seconds, and so does the check**, for a server that comes and goes. Otherwise a
  change that cannot get through would be sent far more often than its own waits allow. A return too soon after the last
  counts once that time is over, if it still stands: the check's while the server is there, and a shape's while no shape is
  away again either and no proxy refuses the change. When one is told of, so are all that were held back. Only a return
  while changes wait starts the time, and the first try of the next change ends it, with any return still held back
  (`noteFirstTry`). Otherwise an earlier return could delay what is sent after an outage.
- **It does not make shapes try again**, for the same reason. The check does that itself, once.
- It does not say that the device is online: a change that gets through does, or a shape once nothing waits.
- A change on its way as the server comes back may have been sent before that. If it fails, there is one more try at
  once. A try whose own check found the server back has sent nothing yet, and gets no second one. Nor does the next
  change, if the one on its way got through.

#### When the device cannot store how a try went

As when it is full. The library's outbox would stop there with no time for its next try, and all that waits would stay until
something else woke it. `keepTrying` (`lib/outboxLeader.ts`) has a failed try repeated after the usual wait, and the next
change sent after one that is done. That one may still be stored, and the next page would send it again, since only this page
knows that it is done. So `FinishedWrites` (`lib/finishedWrites.ts`) takes changes out **in the order they were done**,
wherever that happens:

- While an older one that is done is still stored, no newer one is taken out, or in part, or [kept as taken](#taken-changes).
  The next page, or a tab that takes the outbox over, then sends both in order, and the newer one stands. Were only the older
  left, it would undo the newer one on the server.
- A queued change that has changed itself, because the server took a part of it or an older one was undone, is stored as it is
  now once that works again, also without a connection.
- What is left is tried again before each later change of the outbox, and by a timer after 1 second, then 2 and so on, up to a
  minute. The timer ends when nothing is left, and does nothing while the account is signing out or being counted for that. It
  sends nothing.
- What is done is not unsent. The page holds a Web Lock named after each one that is left, by which a count in any tab leaves
  it out (`countQueuedWrites`). The browser lets go of it with the page, as the next one does send that change.
- The console gets one warning until the device can store or remove again what it could not.
- A tab that has lost the outbox to another stores nothing in it any more: the other may have sent it.

### Taken changes

The rows of a change that the server has taken reach the device's database only once they have streamed, and not
while later changes wait in the outbox. A page that opened offline in between would show the rows from before
the change. So `lib/takenWrites.ts` keeps it: in one IndexedDB transaction it moves from its `tx:` key to a
`taken:` key, with the `txid`. It is never sent again. A page that opens shows it over the saved rows and under
what is still in the outbox.

A taken change must never cover a newer row. Electric's log of a shape is in the order of commits, and the
device saves its place in the log with the rows, so no clock is needed:

- Before a change is sent it gets the place its stream has reached (`lib/shapeLog.ts`). The server's transaction
  comes after that.
- A page that opens shows it only if the saved rows are in the same log and no further than that place. If they
  are further, they may have the change or a newer one, and it is dropped.
- The place moves along with the stream until the change's own transaction arrives, or a snapshot that includes
  it. Then the change goes.
- Only the fields it set are shown, over the row as it is by then.
- 30 seconds (`GIVE_UP_MS`) after a stream caught up without bringing the transaction, the change is given up.

**The place may not be known**: a change made right after signing in is sent before the device has read anything. The first
snapshot settles it. Electric says which transactions a snapshot has, so the change goes if it is in there, and is newer
otherwise, and gets the snapshot's place once that is saved. A log that starts over is read the same way. Until then a page
that opens goes by the row:

- A row that is missing shows, so that something new does not vanish before the first sync.
- A row that is there stands, since it may be newer, and the change is dropped. Another tab can have saved that row, or
  a page that closed before it noted the place. The change is then off the screen until the device syncs.

When a log is given up on, the reset that is saved still names the place of the rows from it (`savedAt`).

#### Several tabs

Tabs that follow the same change share its `taken:` key, and each reads the log at its own speed. So a tab that has read on
compares its place with the kept one, for each part of the change (`withPlaces`):

- In one log the later place wins, as the saved rows may be that far along.
- Two logs cannot be compared. There the place in the log of the saved rows wins, as a page that opens can use no other.
  If it is neither, what is kept stays. So it does while the device does not say which log that is, and the tab asks again
  when its stream next catches up.
- Any place wins over none.

All these places are right, so the choice cannot put the change over something newer. It decides whether a page that opens
offline can show it.

- A change that another tab has dropped does not come back.
- A tab can lose track of a change, as when it goes on from rows that another tab saved. It then leaves the key if another
  tab has kept a place in it that its own does not reach (`isFurther`). That tab drops it later, or else the next page that
  finds rows past it.

The comparison (`revise` in `lib/localStore.ts`) reads in one transaction and writes in another, each committed as it is
asked. A single one would stay open until its page has heard what was read. A change made in another tab would wait behind it,
and be lost if that tab went away while the first was busy. A Web Lock for each key keeps other tabs out in between. No change
the user makes waits for that lock. If the account signs out meanwhile, nothing is written, not even when it is back by then.

#### Lost answers

A create or delete can reach the server while its answer is lost. Sent again, it is answered with `{ txid: null }` and an
`appliedTxid`, and it is kept as taken all the same. This takes more care, since the page may have streamed the change by
then, and newer ones after it:

- **Each queued write holds how far the logs had been read before its first try** (`places` in its metadata). It is noted
  as the write is made, and once more as that page sends it. A delete keeps the first, since another device can have
  made it before this one sent it. The write also holds which of its requests got no answer (`unanswered`).
- The change has not streamed yet if the log is still there. Nor has it while the row it made is missing, or the one it
  deleted is there (`placesWithout` in `lib/collections.ts`). Then the place it is shown over is that of the page's
  stream. Otherwise it is the one from before the first try, so it is not shown, and only waits until the rows that took
  its place are saved.
- `appliedTxid` is the last transaction that wrote the new row, from its `xmin`. It is the one that made it, or a later
  one of another device. Either is in the log of that row's collection, so **the new row is shown until it streams**. Once
  the row itself is there, it shows instead.
- **It may not be in the log of a collection with predicted rows**: someone who edits the brew's grinder away changes no
  bag. So those rows are shown only until the next transaction of any kind streams in their collection (`untilNext`). The
  one that changed them is most often that one. If it is not, the server's rows from before it show for a moment. A row
  that a delete took away stays away for as long as it has not streamed that it is gone. Before the first sync, the first
  snapshot is that next transaction.
- An edit that may have arrived is made again, and is the newest. What it predicted is not: the server did that the first
  time. So its predicted rows follow the same rule.
- The next change does not wait for a repeated create or delete to stream.

A create that adds nothing, such as a freeze with an empty counter, has no `appliedTxid`, and what it showed goes. The
server looks for the row before it looks at the counter, which the first try may have emptied.

A server from before `appliedTxid` sends none, and an app from before it ignores it: the change is then off the device until
it streams, as it was before.

#### Split writes

A write whose first request is taken before a later one fails is split, in one IndexedDB transaction. What was
taken is kept as above, so a retry sends only the rest, and a refusal of the rest does not undo it.

**Older changes under newer ones.** A queued change is the whole row it was made on. One made before the page
had read an older change to another field would hide that one, so once the older ones are read,
`showThroughNewer` copies their fields into the newer ones. A copied field is never sent. When the server
refuses a change, the later ones to its row get back what it had replaced.

### Blocked changes

A firewall or proxy between the device and its server can refuse one change for good, such as for a word in it. The
change is first in the outbox, so everything behind it waits as well. The header then says "Blocked", names the change
and offers to discard it. The change is still sent as often as any other that fails, and goes out by itself once it is
let through.

**"Blocked" is only said when all of this holds** (`pushWrites`, `isProxyRefusal`). Anything else is "Offline" or
"Signed out", where waiting helps:

- the answer is a 4xx other than 408 and 429, or a 2xx that is no word on the change
- it has no `X-Dial-Protocol`, so Dial did not give it. After a 401 the session must also [still stand](#whose-401-it-is)
- the server answers a compatibility check made right after it (`isServerThere`). A hotel's sign-in page and a proxy whose
  server restarts answer that check themselves

Only the tab with the outbox can say it. Another tab undoes its change and reports it, as it does without a connection.

**Discarding** (`discardBlockedWrite`) asks first and cannot be undone. The change leaves the outbox's storage before anything
else, [in order](#when-the-device-cannot-store-how-a-try-went). Then it is undone here, with the rows it predicted, and the
rest is sent at once. If the device cannot take it out, nothing changes and the app says to try again. Without a connection
nothing is discarded either. If the change gets through before the answer to the question, it stays and the question goes.

Later changes were made on top of the discarded one. **What the server would refuse without it goes too, and what it would
take stays** (`dropDependants`, `blockedWrites.ts`):

- When the discarded change made a row, later changes to that row go, and so does what `needs` it, such as the bag of a
  coffee or the brew from a bag. That goes on: the caffeine of that brew goes as well.
- A field that only `mentions` the row, such as a brew's grinder, is emptied, and the change stays. An edit leaves the
  grinder that the brew had.
- When the discarded change deleted a row or moved it, later deletes of what that row `holds` go: a coffee's bag that comes
  back keeps the coffee, and a brew its bag.
- Nothing else goes with an edit or a delete.
- Grams that a later change predicted move by what the discarded one had taken (`weights`), so a bag has right away what
  the server will say. This also holds when the server itself refuses a change.

If an earlier try did arrive and only its answer was lost, the server has the row, and it shows again as it streams.

### Predicted rows

One request can change rows in several collections: logging a brew also moves a bag's weight and makes a
caffeine entry. The server does all of it in one transaction, and the device shows the same at once, computed by
the same helper from `packages/shared`:

```ts
write((predict) => {
  brewLogs.insert(brew); // sent
  predict(() => {
    bags.update(brew.bagId, (bag) => Object.assign(bag, weightAfter(bag, brew))); // only shown
  });
});
```

- What is changed inside `predict` sends nothing. The rows are kept as taken under the write's one `txid`, and
  the device waits for that `txid` in every collection the write changed.
- **So the server must change every row the device predicts**, in the same transaction. It touches `updated_at`
  even when nothing else changes (`syncedUpdatedAt` does that for an update made with Drizzle).
- A row is either changed or predicted in one write, never both, and a write needs a change that is sent.
  `write` throws otherwise.
- When a write sends several requests, a predicted row belongs to the request made just before it. Prefer one
  request.
- If the server refuses the write, the predicted rows go with it.

### Tabs

One tab per account keeps the outbox (`lib/outboxLeader.ts`), by a Web Lock. The others send straight away and
need a connection: a change they cannot send is undone and reported. When the tab with the outbox closes, the
next one takes it over after 10 seconds, so that a tab that was only reloading gets it back. A waiting tab with
a change of its own takes it over at once and queues that behind what was left.

### Accounts and sessions

A page belongs to one account. Its database, outbox and lock are named after the user id, and its requests carry
that account's token and never a cookie. What the device keeps is deleted when the account signs out
(`lib/localData.ts`; the places are listed at the top of `lib/accounts.ts`). Before that the session goes, so a
sign-out cut short has either deleted nothing or is finished by the next page. While an account signs out
nothing is written for it.

**No change leaves the device while its account signs out**, as its user agreed to lose those. Many things wake the
outbox: its own next try, the connection or the server returning, the tab that had it closing, the change before getting
through. So one place keeps the changes, whatever woke it: `sendUnlessHeld` (`lib/collections.ts`), before each request,
and once more after the compatibility check, which can take ten seconds. A change that is kept waits there. It has not
failed, so it stays on the screen, in its place in the queue, with as many failures as it had. It goes at once if the
account stays. If another tab's sign-out did delete the outbox, what this page still has of it is never sent, also when the
account signs in again (`givenUp`). What the page changes from then on is.

**The changes are counted again.** The question before a sign-out says how many unsent changes it deletes, but another tab
can save one while it is open. So once it is confirmed they are counted again, after no tab can save any more (`countHeld`
in `lib/signOutMark.ts`). With no more than the user agreed to, the sign-out goes on. With more, or if they cannot be
counted, nothing has happened yet and the same question asks again. That is also so when nothing was asked before, as there
were none.

- The account's mark in local storage says `counting` meanwhile, which holds its changes as signing out does. Nobody has
  agreed to lose those yet, so nothing may delete or finish then. While it asks again there is no mark.
- A mark can take up to a second to reach another tab. So each tab holds a shared Web Lock while it can save
  (`tellWhenHeld`), and lets go once it has heard of the mark and stored what it was saving. The count waits for that: a
  few milliseconds, or a second at most for a tab that does not answer. A tab can be as late to hear that a count is over, so
  the next one in the same tab begins a second after the last at the earliest.
- A device that does not say within five seconds how many there are counts as one that cannot be read.
- If the tab closes during a count, the mark is taken off as for a sign-out that was cut short.

A page with an open form stays when its account signs out in another tab, until the form is closed. If the account is back
by then, the page loads again all the same, once what the form became is stored: its rows and its outbox were deleted.

In the browser, that next page can start before a closed tab's files are let go, or while another tab is still deleting. It
then tries again in the background for two seconds, so that no start waits, and each time only if the account is still signed
out and no other tab is at it.

**A sign-in does not wait for good for a tab that is stuck.** An account can sign in again in one tab while another still
deletes its data. Both hold the account's lock (`withAccountStorage`), so the sign-in waits (`storeSession` in
`lib/signOutMark.ts`), whether by the form, an invite or "Add account". Its button says "Finishing sign-out…" meanwhile.
After 20 seconds, longer than a sign-out takes, it takes the lock from that tab (`withLock`), as does another sign-out of the
account. So neither waits for the stuck tab twice.

- It takes the mark away first, and stores the new session a second later. A tab that is late to hear of that can only delete
  what is old.
- Whoever deletes looks for the mark before each step (`stillMarked`), and deletes nothing more once it is gone. If its last
  look is more than two seconds old, the tab may just have woken up, so it gives other tabs' changes a second to arrive
  first. That makes a sign-out a second longer when the server is slow to answer. The browser can be late with every timer of
  a hidden tab, so it waits three times at most. If more than a second has passed since its last look, or since its last wait
  began, it also asks the browser for a Web Lock before it looks (`hearOthers`): a timer that is overdue as a tab wakes can run
  before the tab hears of what others did, and the answer comes after that (measured in Chromium). A count of the changes that
  was stuck looks in the same way, and asks its user again.
- Closing the database cuts off a read or a save, which then never ends. The tab gives up its turns once the database has closed,
  also if that failed (`untilClosed` in `lib/localStore.ts`), or the new session could not read or save that collection on the
  device while the stuck tab is open. Not sooner: until then it could still save an old row over a new one. So a
  database that never closes keeps those turns until its tab does.
- What the stuck tab itself still has of the changes that its user agreed to lose is never sent, though the mark is gone.
- The same goes for a sign-out that has not begun to delete, as while it asks the server: the sign-in takes the mark, which
  calls the sign-out off. The old session still ends on the server.
- The sign-in page opens nobody's data, so it is shown at once and does not wait for such a sign-out. Any other page of the
  account waits before it shows anything, until that sign-out is over or its tab closes. A limit there could undo one that is
  only slow, which its user has confirmed.
- Without Web Locks nothing says that a tab is deleting, so the sign-in waits for that second only. Nor can a tab that wakes
  late ask for one, so it can still go by the old mark.
- A limit alone was not enough: a tab that woke later would have deleted the new session's data.
- What is left: if the page that signs in closes within that second, it has not signed in, and what the sign-out had yet to
  delete stays on the device until the account signs in and out again. A step that a stuck tab had already begun cannot be
  called back either.

A session that ended is not a sign-out. Its rows and its queue stay, `SyncIndicator` says so and offers to sign
in again, and the queue goes on with the new session. Another account that signs in instead sees none of it.

### The protocol and updates

Every request carries `X-Dial-Protocol` (`packages/shared/src/protocol.ts`). A server that does not speak it
answers 426, or says so at `GET /api/compatibility`, and sync pauses with the rows and the queue in place.
`lib/updates.ts` asks again when the app is opened or returned to, and looks for a new web build at the same
time. `WebUpdatePrompt` offers it, and reloads only once every change is stored and no draft is open
(`prepareToLeavePage`).

The service worker (`src/sw.ts`) caches the app's files, never an answer of the API. A file over 2 MB fails the
build (`vite.config.ts`): split it.

Requests to `/api` and `/build.json` go past the worker (`addRoutes`). To let a new build take over, Chromium stops
the old worker, and a request that reaches it in that moment starts it again. The new one then stays `installed`, and
the page says "The app update took too long. Try again."

### In the Android app

All of the above holds there. What differs is in `lib/localStore.ts`:

- The rows are in a native SQLite database, `dial-<user id>`, under the same rules for saving (`orderedAdapters`). The
  outbox is the same IndexedDB database, in the WebView.
- The app is one page, so saves wait in line in the page instead of behind a Web Lock.
- Connections to the databases outlive a page load. Each page first rolls back the transaction that the one before may
  have left half done, and then closes them: closed with it, the database stays locked. A killed app leaves none, and
  SQLite rolls its last one back.
- A page's first native call may never be answered, a fault in Capacitor, so `index.html` spends it on one that nothing
  waits for. Otherwise the database would be the first to ask.
- Every statement crosses from the WebView to Android. After a start, which can stream a whole log, rows may be on
  screen a second or two before they are saved. Killed in between, the app next shows what it had before them.
- Android says whether there is a network (`NativeOnlineDetector`). One without the internet counts, as the server can
  be at home.
- A database that does not close in 5 seconds holds up no sign-out. The next page deletes it (`finishSignOuts`).

## Add a collection

Each step is a file of its own or one new entry, so branches that add different collections meet only in the
lists named here.

1. **The row,** in `packages/shared/src/<name>.ts`: its schema as a device has it, and the create and update
   schemas. The update schema is partial and `strict` and refuses an empty change. None of them has a `barId`.
2. **The table,** in `apps/server/src/db/schema.ts`, with the primary key `(barId, id)` and `updatedAt:
   syncedUpdatedAt()`. Run `./scripts/dev.sh generate`. One branch at a time may do this.
3. **The routes,** in `apps/server/src/routes/<name>.ts` behind `requireBar`, mounted in `app.ts`. Every query
   filters on `c.get('barId')`, and every write answers as [the data model](data-model.md#answers) says, with
   `currentTxid(tx)` from its own transaction. A create that finds its row there returns `alreadyMade`, and a delete that
   finds nothing `'gone'`. Test each edit with `expectEditTouchesRow`. **Write to a synced
   table only inside `db.transaction`**, a single statement, a background job and a clean-up too: what works
   around [the late wake-up](#known-limits) covers no other write.
4. **The shape:** an entry in `SHAPES` (`apps/server/src/routes/shapes.ts`) under the collection's id, with
   every column a device needs, all the key columns (`bar_id` too, which devices drop) and `updated_at`. Give an
   account a row of it in `fill()` of `shapes.integration.test.ts`, which then checks that nobody else gets it.
5. **The requests,** in `api` (`apps/web/src/lib/api.ts`).
6. **The collection,** in a new `apps/web/src/lib/synced/<name>.ts`. Nothing lists these files; they are found
   by where they are.

   ```ts
   export const coffees = syncedCollection({
     id: 'coffees', // its name in SHAPES, for good: queued writes name it
     version: 1,
     schema: coffeeSchema,
     key: (coffee) => coffee.id,
     requests: {
       // Picks the fields the schema has: the row also holds `createdAt` and the like.
       insert: (row) => {
         const body = changedFields(createCoffeeSchema, row);
         return body && api.createCoffee(body);
       },
       update: (id, changes) => {
         const body = changedFields(updateCoffeeSchema, changes);
         return body && api.updateCoffee(id, body);
       },
       delete: (id) => api.deleteCoffee(id),
     },
     // Fields that only make sense as one: changing either sends both.
     together: [['remainingWeightGrams', 'initialWeightGrams']],
     // What a change is about, in the middle of a sentence. A blocked one is named with it.
     title: ({ name }) => `the coffee ${name}`,
   });
   ```

   A row that names others says which it cannot do without (`needs`) and which the server clears when they are gone
   (`mentions`), as field and collection id: `needs: { bagId: 'bags' }`. `holds` lists those that the server does not delete
   while the row is there, and `weights` the grams that other changes take from. [Blocked changes](#blocked-changes) says
   what they are for.

   A request gets only what the outbox kept of the change, which an older build may have written, so parse it.
   `insertSets` is for a create that also changes a row the server has already, as `userSettings` does.
7. **The operations,** in `apps/web/src/lib/<name>.ts`: a hook that reads with `useLiveQuery`, and functions
   that call `write()`, as `lib/bars.ts` has. Make one change per `write()` where you can, and put what the
   server does by itself in `predict`. Take new ids from `uuidv7()`: `crypto.randomUUID` is missing on a plain
   HTTP address.
8. **The browser tests:** its id in `CollectionId` (`e2e/helpers.ts`), its edits in `EDITS` of
   `e2e/sync-api.spec.ts`, which sends each one twice and waits for both `txid`s from the real Electric, and a
   spec that edits it offline.

Electric needs `REPLICA IDENTITY FULL` on a table. If it had to set that as the table's first shape opens, it would deadlock with
a write under way, which then fails. So `apps/server/src/db/replicaIdentity.ts` sets it right after the migrations, at every start
of the server and without Electric. It finds the tables in `SHAPES`, also those that a `where` reads, so there is nothing to add. A
development server that only reloaded has not run it: use `./scripts/dev.sh migrate`.

Load `lib/collections`, and everything in `synced/`, only from components that the router loads lazily, never
from a `beforeLoad`, `main.tsx` or the sign-in page: it opens the account's data.

## Change a collection

- New or different columns in its shape need a higher `version`. Devices then drop their copy of that collection
  and sync it again. Queued writes are kept apart and still sent.
- A queued write outlives updates of the app. Never rename a collection's `id`, and keep its requests able to
  read rows that an earlier build queued: a change they cannot read is dropped with a notice.
- A request or an answer that an older client cannot use needs a higher protocol version.

## Known limits

- **Postgres can miss the wake-up for the process that feeds Electric.** The commit is safe, but on a quiet server
  it would reach devices up to about 20 seconds late, or with the next commit by anyone. So the server checks 250 ms
  after each `db.transaction`, and wakes Postgres with an empty commit if it is behind (`apps/server/src/db/walNudge.ts`,
  first written for Throw). A database role that may not see how far Postgres is goes by whether anything was written.
  - A write made any other way, such as in `psql`, is not covered. Nor is a server from before this, so keep the limits
    on waiting for a change (`GIVE_UP_MS`) well above 20 seconds.
  - To recognize it: the server has the change, the shape requests keep going, and they bring nothing new for several
    seconds. `sync-api.spec.ts` prints a line when a `txid` takes more than 5 seconds. Don't answer it with a longer
    timeout.
  - It goes once every supported Postgres has the fix. 17.12 and 18.7 do not.
- **A deleted row can stay behind a proxy that keeps old answers.** Electric's client can go back to the start of a log
  [without a 409](#down) in a page that has taken all rows, or is just taking them, too. Nothing starts over then, since a page
  that did so each time would never end. A row that was deleted between the two readings stays on the screen until a reload.
  If it was the device's first download, it is saved, and stays until all rows are taken again.
- **Two tabs share one database file, and a patch keeps it whole.** One that closed or reloaded in the middle of a save
  could leave the others a half-written database. They then missed rows, or no longer kept those of a collection, until
  they were reloaded. Throw found it, and never saw a queued change lost to it. The patch to
  `@tanstack/browser-db-sqlite-persistence` 0.2.23, also from Throw, makes a tab look for the rollback journal that
  another left behind, and wait up to two seconds for that tab's files.
  - "Access Handles cannot be created…" in the console can still appear when those files stay open for longer.
  - "database disk image is malformed" should not. A database damaged before the patch is not repaired: signing out
    deletes it.
  - A two-tab test that fails without one of those errors found something else.
- **When the device's database answers nothing for 10 seconds** (`READ_MS`, `localStore.ts`), a page goes on
  without it. It takes each such collection from the server, if that would give its rows, and saves none of them. Otherwise
  it opens without rows, and shows them if the database answers after all, a moment before the changes that
  the server has taken. A database that is only slow is waited for.
  - Otherwise means without a connection, behind a proxy that refuses the shape, while the server fails or takes longer than ten
    seconds over it, and while sync waits for an update or a sign-in. The device's rows are all there is then.
  - The compatibility check does not tell of such a proxy, and a page asks for no shape before the device has said how far its
    rows go. So the page asks for the collection's own shape, from the start of its log, and leaves the answer unread
    (`serverGivesRows` in `lib/compatibility.ts`).
  - The database can answer meanwhile, for this collection or another. Then its ten seconds begin again.
- An update can still fail to take over in Chromium when another tab loads one of the app's own files in the few
  milliseconds in which the old service worker stops. Pressing "Reload to update" again does not help. Reloading the
  page does, though that reload can hang. Nothing is lost.
- An edit whose answer was lost is sent again and counts as arriving then: it wins over one another device made
  in between.
- A change can be lost if the page goes away right after it was made and one of these holds:
  - The tab is still reading what the outbox held, at the start or as it takes over: the change is stored after that.
  - The browser had closed the outbox's connection, as under storage pressure: it is opened again first.
- A taken change that several tabs follow can be off the screen, or show what was there before it, on a page that opens
  offline. It is right again once the device syncs. It takes one of these:
  - A tab that still runs a build from before [places were compared](#several-tabs) sets the place back, until it reloads.
  - A page opens, or goes on from another tab's rows, between that tab's save of the rows and of its place, and drops the
    change.
  - A tab closes while a busy one, or one that hangs, has the lock of the same change, so that its place is not kept.
- A page that is killed after the server took a change, but before it could note that down, leaves it to be sent again. So does
  one on a device whose [storage fails](#when-the-device-cannot-store-how-a-try-went) until the page closes. This device's own
  later changes are sent again after it. But it can go over what another device, or a tab without the outbox, has saved since,
  and bring back a new row that one deleted. Only a server that remembers which changes it has had could prevent that.
- Without Web Locks another tab still counts such a change as unsent.
- If the page closes right after a blocked change was discarded, or the device is too full to store what that did to the
  others, the next page can still send what needed the discarded change. The server refuses that, and the app says that a
  change could not be saved.
- A new change that a full device cannot store is not made: it is undone and reported.
- A row that was made before the first sync, and deleted for good on another device before this one read anything, can show
  until 30 seconds after the stream has caught up without it.
- What a repeated change [predicted](#lost-answers) goes back to the server's older rows when something else
  streams in that collection before it. If the app closes at that moment, it opens offline without it: with the bag's
  weight from before the brew, though the brew is there.
- A delete that takes rows of another collection along (a grinder's log, a bag's portions) waits for them there
  too. When another device had deleted them all already, they never stream, and the next change is sent up to 30
  seconds later.
- **In the Android app a proxy's refusal reads as "Offline".** The app's page has another origin than the server, and a
  proxy's page lacks the headers that would let it read the answer. The change waits and is sent as usual, but it cannot be
  discarded there.
- **A sign-out can still miss a change**, or send one that its user agreed to lose:
  - A request that has already left cannot be called back. The server may still take that one change.
  - A tab that has not heard of the sign-out after a second is not waited for. What it saves by then is not counted, and can
    still be sent. Without Web Locks (plain HTTP) nothing is waited for at all.
  - A tab without the outbox sends its changes directly, so one still on its way after that second is not counted.
  - Changes are counted, not told apart: when one was sent and another made, the number is the same and nobody is asked.
  - In a browser that keeps no outbox (`durable` is false), each tab's changes are only its own. Another tab cannot count
    them, and they are sent if the account signs in again before that page has loaded again.
- If the tab closes in the middle of counting, the account's other pages refuse changes for about a second, or 30 seconds
  without Web Locks.
- A queued change hides what other devices did to the other fields of its row until it is sent.
- Two tabs that each make a user's first settings change show only their own until both have synced.
- A second tab's changes are not ordered with those the first has queued.
- A change that failed again right after the server came back can wait up to 30 seconds once it comes back for good, since that
  return is [too soon after the last](#when-the-server-is-back).
- A page in the background streams nothing, so it does not notice that the server is back. What waits in its outbox goes
  out at the outbox's own next try, or when the page is shown.
- Without IndexedDB nothing is kept for later: the page warns before it closes with changes it could not send.
- Browsers give OPFS, Web Locks and service workers only to `https://` and `localhost`. On a stack's other
  addresses rows stay in memory, a lone tab takes about ten seconds to get the outbox, and the app does not open
  offline.
- Production holds a request open for every shape, so it needs HTTP/2 in front of it: over HTTP/1.1 they use up
  the browser's six connections, and writes wait. Development polls instead, also in the Android app installed with `--static`.

## Test it

- `apps/web/src/lib/collections.test.ts` runs the whole engine against a fake Electric, with two collections of
  its own; `takenWrites.test.ts` and `localStore.test.ts` test its parts.
- `e2e/sync*.spec.ts` run the hard cases against the stack's real Electric: reloads, tabs, lost answers,
  restarts offline, ended sessions and accounts. The stack has no service worker, so `disconnect` cuts off
  `/api` only. **A test there that sometimes fails is a possible fault in sync**, not a flake, until you know
  why.
- `e2e/sync-lost.spec.ts` loses the answers to creates and deletes of every collection and opens the app offline. A new
  collection gets a line there, and one in `replays.integration.test.ts` of the server.
- `e2e/sync-taken-tabs.spec.ts` has two tabs follow one change at different speeds, and reloads or signs out in one while the
  other is busy. `queuedWrites.test.ts` and `takenWrites.test.ts` cover the comparison.
- `lib/finishedWrites.test.ts`, and "a device that cannot store how a try went" in `collections.test.ts`, cover a device whose
  storage fails: what is sent, and what the server has after the next start. `e2e/sync-full.spec.ts` does the same in a browser
  that rolls back what the outbox stores or removes, with two tabs, a reload, a sign-out and storage that recovers.
- `e2e/blocked-changes.spec.ts` has a proxy refuse changes: keeping, discarding, what waits behind, tabs and accounts.
  `lib/blockedWrites.test.ts` checks what each collection says of itself.
- `e2e/proxy-sign-in.spec.ts` has a proxy answer 401 to the shapes, to everything and in place of the server's own, and let the
  shapes through again while nothing changes.
- `lib/shapeLog.test.ts` and `e2e/start-from-saved.spec.ts` cover that a start asks only for what has changed, and that the
  rows of a bar go once its user no longer belongs to it. The second takes the user out in the database, since nothing in
  the app does.
- `e2e/sync-return.spec.ts` covers a server, or only its database, that is away for so long that the outbox waits, and comes
  back without an `online` event. The one for the database first waits until the server holds a `live` request of every shape,
  since one that is still catching up is answered at once anyway. Only a production build has requests that are held.
- `e2e/shared-database.spec.ts` ends a tab halfway through a save and reads the database in another. It fails without the
  patch to the browser's SQLite. When that package changes, run it with `--repeat-each=20`, in Firefox too.
- `./scripts/dev.sh production-smoke` runs `scripts/production-offline.mjs` against the production image:
  opening offline, a lost answer, an update, another protocol and the content security policy. It needs
  `openssl` and Playwright's Chromium on the host. `E2E_FIREFOX=1` repeats it in Firefox.
  Give each new wait a limit with `within` or `until` (`scripts/production-waits.ts`): `page.evaluate` has none, and
  `navigator.serviceWorker.ready` never settles when the worker fails to install. A step that fails prints the worker's state and
  the browser's failed requests. When another stack changes the host's network while the app first loads, the page is opened
  again, at most twice.
