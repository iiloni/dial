---
paths:
  - "apps/server/src/db/demoBrews.ts"
  - "apps/server/src/lib/{brews,brewRefs}.ts"
  - "apps/server/src/routes/{brews,caffeineEntries}.ts"
  - "apps/web/src/components/{BrewLogger,BrewRow,BrewView,History,LatestBrews,TasteQuestion,Trash}/**"
  - "apps/web/src/lib/{brews,brewActions,brewAdvice,brewDraft,brewForm,brewRefs,caffeine,guidedPlan,newBrew,saveBrew,trash}.ts"
  - "apps/web/src/lib/{history*,sessionText,showHistory,useCupCosts}.ts"
  - "apps/web/src/lib/synced/{brewLogs,caffeineEntries}.ts"
  - "packages/shared/src/{brews,brewWrites,caffeineEntries}.ts"
---

# Brews and caffeine

- **Only `planBrew` and `planBrewEdit` (`packages/shared/src/brewWrites.ts`) say what a brew changes**, on the device and on the
  server: the brew, its bags, its portions and its caffeine entry. Neither side adds anything of its own.
- On the server, a write that changes or removes a brew locks the bar first (`lockBar`), then the bags in the order of their ids.
  That goes for a delete of a bag, brewer, grinder or portion that a brew may name as well.
- A brew write touches the brew, its entry and every bag and portion it names or named, also when their values stay the same.
- **Caffeine is personal.** The `caffeineEntries` shape and its routes go by the user, not the bar. No answer, message or brew field
  tells a member what another drank.
- A snapshot is taken from the server's rows when the brew is logged. It is taken again only for the fields that
  [the data model](../data-model.md#snapshots) names, when an edit of that brew sends them.
- The device sends only the fields that differ from its row, because a sent field takes snapshots and weight again. A taste goes with
  its recommendation, always (`BREW_SENT_TOGETHER`).
- **Nothing typed in the logger is lost.** It goes into the draft (`lib/brewDraft.ts`) at every change, never only into a component's state, and what takes a
  draft away offers Undo. A new thing that is typed there gets a place in `brewDraftSchema`.
- `useBrews` and `useCaffeineEntries` have the deleted rows too. Leave out those with a `deletedAt` wherever they are shown or counted.
- What was brewed is shown from its snapshots, never from the bag, coffee or gear as they are today.
- A new kind of edit gets a row in the data model's table, a case in `brewWrites.test.ts`, one in `brews.integration.test.ts` that
  sends it with `expectEditTouchesRow`, and a line in the offline test of `e2e/brews-sync.spec.ts`.
