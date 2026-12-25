---
paths:
  - "apps/server/src/db/demo.ts"
  - "apps/server/src/lib/cellar.ts"
  - "apps/web/src/lib/{bags,brewers,coffees,flags,grinders,newRow}.ts"
  - "apps/web/src/lib/{bagActions,bagFacts,gearActions,gearText,gearView,zeroPreview,cellarSheets,cellarText,cellarView,useCellar}.ts"
  - "apps/web/src/components/{BagForm,BagRow,BagView,Beans,CellarSheets,CoffeeForm,CoffeeView,Gear,GearActions,GearSheets,GrinderForm,GrinderView,BrewerForm,BrewerView,BurrLog}/**"
  - "apps/web/src/lib/synced/{bags,brewers,burrZeroEvents,coffees,freezeIntervals,grinders}.ts"
  - "apps/server/src/routes/{bags,brewers,burrZeroEvents,coffees,freezeIntervals,grinders}.ts"
  - "packages/shared/src/{bags,brewers,coffees,fields,freezeIntervals,grinders,weights}.ts"
---

# Gear and the cellar

- **Only `packages/shared/src/weights.ts` moves weight**, on the device and on the server. Beans are on the counter or in an open
  portion, never in both: what leaves one place is added to the other by the same call.
- On the server, a write that can change a bag's weight or `status` starts with `lockBag` and ends with `saveBag`
  (`apps/server/src/lib/cellar.ts`). A delete, which brews may stand in the way of, locks the bar before that. `saveBag` also touches a bag whose values stay the same, because devices wait for it.
- Never send or accept `status`, a portion's `thawShare` or the new weight of a freeze or thaw. They follow from the rest.
- A new write to a bag or portion gets a test that sends it twice, one that sends it at the same moment as another, and one that
  sends it after another device's. The total must come out right in each.
- Fields that are one field are listed beside their schema (`..._FIELD_GROUPS`, `GRINDER_SCALE_FIELDS`) and given to
  `updateSchemaOf`, which refuses a part of one.
- A field's schema in `fields` has no `.default()`: an update would set it on every row. Defaults belong in the create schema.
- On the device, change a bag or a portion only through `lib/bags.ts`, which predicts the bag with the server's functions. A new
  write there is added to `e2e/cellar-sync.spec.ts`, which compares what the device shows with what the server has.
- A page takes a bag's age, badge and frozen weight from `useCellar()`, and says a weight with `beansText`, so that beans in the
  freezer are never left out or counted twice.
- What one tap does goes through `lib/bagActions.ts`, which gives it Undo. An Undo reads the rows as they are when it is pressed.
- A request says what was asked for (`weightGrams` of a freeze, none for everything), never the weights the device worked out.
- Write a grind setting with `settingText(value, grinder)`, and work one out only with the engine's `snap`, `turnGrind` and
  `burrHistory`. A setting that was logged is shown as it is, also when it is off a scale that was corrected since.
- Ask `hasBrews` or `useBrewsWith` before offering Delete for gear. With brews it is Archive.
