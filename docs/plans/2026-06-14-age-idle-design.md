# Age Idle Strategy Design

## Goal

Build an idle strategy game inspired by Age of Empires pacing:

- Start with manual/slow gathering of wood, stone, gold, and food.
- Spend resources on housing, resource buildings, storage, production, research, and military.
- Unlock better gathering, advanced buildings, technologies, barracks, unit types, and faction battles.
- Defeat faction leaders to unlock new technology branches, units, or era progression.

The game should borrow Gooboo's non-gameplay architecture more than its exact gameplay: declarative resources, upgrades, queued construction, unlock flags, multipliers, save/load, offline progress, and reusable Vuex modules.

## Existing Gooboo Systems To Reuse Conceptually

Gooboo has a useful separation between generic infrastructure and feature modules:

- `src/js/modules/*` declares feature data and feature tick behavior.
- `src/store/*` owns Vuex state, mutations, actions, and getters.
- `src/js/init.js` initializes declared `unlock`, `currency`, `stat`, `mult`, `upgrade`, relics, achievements, etc.
- `src/js/tick.js` calculates elapsed time and calls each unlocked module's `tick(diff)`.
- `src/js/savefile.js` serializes generic systems plus each module's `saveGame()` payload.
- `src/store/currency.js` handles currency values, caps, gain multipliers, overcap behavior, and stats.
- `src/store/upgrade.js` handles instant upgrades, delayed upgrades, and queued upgrades.
- `src/store/unlock.js` tracks whether a feature has been seen/usable.
- `src/components/view/OfflineSummary.vue` shows the result of catch-up progress after loading an old save.

For this new game, the most directly relevant reference is `village`:

- `src/js/modules/village.js` defines resources, buildings, jobs, multipliers, unlocks, tick production, and save/load.
- `src/js/modules/village/building.js` is a declarative building tree with prices, build times, requirements, and effects.
- `src/js/modules/village/job.js` maps workers to resource production effects.
- `src/store/village.js` manages assigned workers, policies, crafting, production helpers, and reset/save behavior.

The `horde` module is useful later for combat, bosses, party/recruit concepts, and offline battle simulation, but it is much heavier than needed for the first strategy prototype.

## High-Level Game Loop

### Core Loop

1. Gather basic resources.
2. Build economy buildings.
3. Assign population to jobs.
4. Unlock and research technologies.
5. Build military infrastructure.
6. Train units.
7. Scout or attack nearby factions.
8. Defeat faction leaders.
9. Unlock new tech, units, buildings, and era progression.

### Idle Loop

Every tick:

- Workers generate resources based on assigned jobs and building/tech multipliers.
- Buildings in construction queues advance by elapsed seconds.
- Research in progress advances by elapsed seconds.
- Training queues advance by elapsed seconds.
- Active campaigns or battles advance if the player has assigned an army.
- Caps, storage, population limits, upkeep, and morale are recalculated.

### Offline Loop

When the player returns:

- Calculate `offlineTime = currentTimestamp - saveTimestamp`.
- Run the same tick path with a large `seconds` value, using bounded simulation where needed.
- Show an offline summary: resources gained, buildings completed, tech completed, units trained, battles resolved, and cap losses.

The important design rule is that offline progress should reuse normal tick code wherever possible. Avoid a separate offline-only economy formula unless combat simulation becomes too expensive.

## Proposed Module Structure

Keep Gooboo's generic pattern, but create a new game module namespace.

```text
src/js/modules/empire.js
src/js/modules/empire/resource.js
src/js/modules/empire/building.js
src/js/modules/empire/job.js
src/js/modules/empire/technology.js
src/js/modules/empire/unit.js
src/js/modules/empire/faction.js
src/js/modules/empire/battle.js
src/store/empire.js
src/components/view/Empire.vue
src/components/partial/empire/ResourceBar.vue
src/components/partial/empire/BuildingList.vue
src/components/partial/empire/WorkerPanel.vue
src/components/partial/empire/TechnologyTree.vue
src/components/partial/empire/BarracksPanel.vue
src/components/partial/empire/FactionMap.vue
src/components/partial/empire/OfflineEmpireSummary.vue
```

If this becomes a standalone project instead of a Gooboo feature, the same structure still applies:

- `modules` becomes domain data and tick logic.
- `store` becomes Pinia/Vuex/Zustand/state services.
- `components` becomes UI panels.
- `savefile` and `tick` remain global services.

## Core Resources

Initial resources:

- `wood`: early buildings, archers, farms, storage.
- `stone`: defensive buildings, advanced houses, towers, walls.
- `gold`: research, advanced units, trade, elite upgrades.
- `food`: population growth, villagers, infantry, cavalry.

Secondary resources:

- `population`: current used population.
- `housing`: population cap from houses/town centers.
- `knowledge`: generated by school/library/monastery; used for mid/late tech.
- `influence`: gained by defeating factions or diplomacy; unlocks policies and leaders.
- `iron`: unlocked by mining tech; used for advanced infantry and siege.

Implementation idea:

```js
currency: {
    wood: {subtype: 'basic', capMult: {baseValue: 500}, gainMult: {display: 'perSecond'}},
    stone: {subtype: 'basic', capMult: {baseValue: 300}, gainMult: {display: 'perSecond'}},
    gold: {subtype: 'basic', capMult: {baseValue: 200}, gainMult: {display: 'perSecond'}},
    food: {subtype: 'basic', capMult: {baseValue: 500}, gainMult: {display: 'perSecond'}},
    knowledge: {subtype: 'advanced', capMult: {baseValue: 100}, gainMult: {display: 'perSecond'}},
    influence: {subtype: 'conquest', display: 'int'}
}
```

Use Gooboo's currency cap model because it makes storage buildings meaningful and naturally limits offline gains.

## Buildings

Use Gooboo's `upgrade` system with `mode: 'queue'` for construction. Buildings should be declarative, like `village/building.js`.

### Early Buildings

- `townCenter`: unlocks villagers, base storage, and first technologies.
- `house`: increases housing/population cap.
- `lumberCamp`: unlocks lumberjack jobs and improves wood cap/gain.
- `quarry`: unlocks stone miner jobs and improves stone cap/gain.
- `miningCamp`: unlocks gold miner jobs.
- `mill`: unlocks farmer jobs and food cap/gain.
- `storageYard`: increases caps for wood/stone/gold/food.

### Military Buildings

- `barracks`: unlocks infantry training.
- `archeryRange`: unlocks archers.
- `stable`: unlocks scouts/cavalry.
- `blacksmith`: unlocks weapon/armor technologies.
- `siegeWorkshop`: unlocks rams/catapults.

### Tech Buildings

- `school`: generates knowledge and unlocks economy technologies.
- `library`: unlocks advanced research.
- `temple`: unlocks influence, morale, and special faction rewards.

### Example Building Schema

```js
house: {
    cap: 50,
    subtype: 'housing',
    mode: 'queue',
    price: lvl => ({empire_wood: Math.pow(1.18, lvl) * 25}),
    timeNeeded: lvl => Math.ceil(Math.pow(1.12, lvl) * 10),
    effect: [
        {name: 'empireHousing', type: 'base', value: lvl => lvl * 5}
    ]
}
```

Unlock tier buildings through milestone buildings:

- `townCenter` unlocks tier 1 economy.
- `market` unlocks trade and gold conversion.
- `barracks` unlocks combat.
- `keep` or `castle` unlocks faction leader battles.
- `university` unlocks late technology.

## Workers And Jobs

Borrow the `village/job.js` pattern directly.

Population is split into:

- `villager`: generic worker pool.
- `lumberjack`: produces wood.
- `stoneMiner`: produces stone.
- `goldMiner`: produces gold.
- `farmer`: produces food.
- `builder`: increases construction queue speed.
- `scholar`: produces knowledge.
- `recruiter`: increases unit training speed.

Workers should not be buildings themselves. Buildings unlock job caps and improve job efficiency.

Example:

```js
lumberjack: {
    max: 0,
    needed: 1,
    rewards: [
        {type: 'base', name: 'currencyEmpireWoodGain', amount: 0.5}
    ]
}
```

Buildings then grant job cap:

```js
lumberCamp: {
    effect: [
        {name: 'lumberjack', type: 'empireJob', value: lvl => lvl * 3},
        {name: 'currencyEmpireWoodCap', type: 'base', value: lvl => lvl * 250}
    ]
}
```

## Technologies

Use the generic `upgrade` system for technologies with `mode: 'delay'` or `mode: 'queue'`.

Technology categories:

- Economy: better axes, stone tools, gold panning, crop rotation.
- Storage/logistics: carts, warehouses, roads.
- Construction: masonry, cranes, architecture.
- Military: infantry training, fletching, forging, armor, cavalry breeding.
- Leadership: tactics, formations, morale, command capacity.
- Faction rewards: unique tech unlocked after defeating leaders.

Research should cost resources and time:

```js
doubleBitAxe: {
    type: 'technology',
    mode: 'delay',
    requirement: () => store.state.unlock.empireLumberCamp.use,
    price: () => ({empire_wood: 120, empire_food: 80}),
    timeNeeded: () => 90,
    effect: [
        {name: 'currencyEmpireWoodGain', type: 'mult', value: () => 1.25}
    ]
}
```

## Units

Units are trained through queues, similar to building queues but separate by building type.

Base units:

- `militia`: cheap infantry, food + gold.
- `spearman`: anti-cavalry, food + wood.
- `archer`: ranged, wood + gold.
- `scout`: fast, food.
- `knight`: strong cavalry, food + gold + iron.
- `ram`: siege, wood + iron.

Each unit has:

- cost
- training time
- population use
- attack
- armor
- health
- counters
- tags
- unlock requirement

Recommended schema:

```js
militia: {
    building: 'barracks',
    pop: 1,
    price: () => ({empire_food: 60, empire_gold: 20}),
    timeNeeded: () => 30,
    stats: {attack: 4, health: 45, armor: 0},
    tags: ['infantry']
}
```

## Factions And Bosses

Factions replace Gooboo's horde areas/bosses with a strategy-map layer.

Each faction should have:

- visible/unlocked state
- scouting requirement
- army strength
- leader boss
- reward table
- repeated raid rewards or one-time conquest rewards

Example factions:

- `banditCamp`: early combat tutorial; unlocks barracks tech.
- `forestClan`: wood-focused; unlocks ranger/forester tech.
- `mountainHold`: stone/iron-focused; unlocks quarry and armor tech.
- `merchantLeague`: gold/trade-focused; unlocks market and trade routes.
- `raiderKingdom`: military gate; unlocks cavalry or siege.

Faction leader rewards should unlock distinct progression:

- new unit type
- unique technology
- resource node
- era advancement
- permanent multiplier

Example:

```js
forestClanLeader: {
    requirement: () => store.state.unlock.empireFactionForestClan.use,
    power: 250,
    rewards: [
        {type: 'unlock', name: 'empireUnitRanger', value: () => true},
        {type: 'unlock', name: 'empireTechForestry', value: () => true},
        {type: 'base', name: 'currencyEmpireWoodGain', value: () => 0.5}
    ]
}
```

## Battle Model

Start simple. Do not copy all of `horde` at first.

### Phase 1 Battle Formula

Use deterministic army power:

```text
armyPower = sum(unit.count * unit.power * unitModifiers)
enemyPower = faction.basePower * difficultyModifiers
winChance or progress = armyPower / enemyPower
```

Campaigns can be timed:

- Assign an army.
- Campaign timer progresses each tick.
- On completion, resolve win/loss.
- If win, grant rewards and unlock next faction/tech.
- If loss, kill or wound a percentage of assigned units.

### Phase 2 Battle Formula

Add counters and casualties:

- Infantry beats siege.
- Archers beat infantry.
- Cavalry beats archers.
- Spearmen beat cavalry.
- Siege beats fortifications.

Keep battle simulation aggregate-based for idle/offline friendliness.

## Save And Load

Follow Gooboo's module save contract:

- Generic resources/upgrades/unlocks/stats are saved centrally.
- `empire.saveGame()` saves only module-specific state.
- `empire.loadGame(data)` restores workers, queues, armies, faction progress, and campaign timers.

Empire-specific save data:

```js
{
    job: {lumberjack: 5, farmer: 8},
    buildingQueue: ['empire_house', 'empire_lumberCamp'],
    researchQueue: ['empire_doubleBitAxe'],
    trainingQueue: {
        barracks: [{unit: 'militia', amount: 3, progress: 12}]
    },
    units: {militia: 10, archer: 4},
    factions: {
        banditCamp: {scouted: true, defeated: true},
        forestClan: {scouted: true, defeated: false}
    },
    campaign: {
        faction: 'forestClan',
        assignedUnits: {militia: 8, archer: 3},
        progress: 120
    }
}
```

Add migrations as soon as save format ships publicly. Gooboo's `src/js/modules/migration/*` model is a good reference.

## Offline Progress Design

Offline progress should account for:

- resource gains until caps
- food upkeep if implemented
- building queue completion
- research completion
- unit training completion
- campaign progress and result

Important constraints:

- Resource caps should limit gains exactly as online gains do.
- Long queues should process multiple completions in one tick.
- Training should stop if resources or population are unavailable.
- Campaigns should resolve at most a bounded number of times offline unless the player explicitly enables auto-repeat.

For economy, use the same `tick(seconds)` path.

For battle, prefer an aggregate catch-up:

```text
completedCampaigns = floor((campaign.progress + offlineSeconds * campaignSpeed) / campaignTime)
```

Then resolve each completed campaign with deterministic or seeded RNG using saved RNG state.

## UI Views

Initial screen should be the actual game interface, not a landing page.

Recommended tabs:

- Overview: resources, population, current queues, quick assignments.
- Economy: worker assignment and resource production.
- Buildings: construction list and queue.
- Technology: research tree/list.
- Military: unit training and army composition.
- Map: factions, scouting, campaigns, leaders.
- Statistics: resource totals, fastest clears, offline history.
- Settings: save/import/export, autosave, pause.

Reuse Gooboo-style reusable render components:

- `Currency`
- `PriceTag`
- `UpgradeList`
- `UpgradeQueue`
- `OfflineFeature`

The new UI should make rates and bottlenecks visible:

- current amount / cap
- gain per second
- time until cap
- construction ETA
- research ETA
- population used / housing
- army strength vs faction strength

## MVP Scope

The first playable version should stop before complex combat.

MVP features:

- Four resources: wood, stone, gold, food.
- Population and housing.
- Worker assignment for lumberjack, miner, gold miner, farmer.
- Buildings: town center, house, lumber camp, quarry, mining camp, mill, storage yard, barracks.
- Building queue.
- Technologies: basic economy upgrades for each resource.
- Units: militia and archer.
- One faction: bandit camp.
- One boss/leader: bandit chief.
- Offline progress summary.
- Save/load roundtrip.

MVP success criteria:

- A new player can reach barracks through idle economy.
- Training units consumes resources and population.
- Defeating the first leader unlocks one new tech or unit.
- Closing the game for several minutes produces capped resource gains and queue progress on return.

## Suggested Implementation Order

1. Create `empire` module and store with workers, unit counts, faction state, and campaign state.
2. Register `empire` in `src/store/index.js`, `src/js/init.js`, `src/js/tick.js`, and `src/js/savefile.js`.
3. Define core currencies and multipliers.
4. Add early buildings as queue upgrades.
5. Add jobs and worker assignment actions.
6. Add an `Empire.vue` view with resource and worker panels.
7. Add research upgrades.
8. Add unit training queues.
9. Add faction data and simple campaign resolution.
10. Add offline summary entries.
11. Add save/load tests and tick tests.

## Verification Commands

For design-only changes:

```powershell
git diff -- docs/plans/2026-06-14-age-idle-design.md
git status --short
```

Expected result:

- The new design document is present.
- No source code changed unless implementation starts.
- Existing unrelated changes, such as `vue.config.js`, remain untouched.

For the first implementation phase:

```powershell
npm run test:unit-custom -- test/unit/empire.test.js
npm run lint
npm run build
```

Expected result:

- Unit tests cover resource tick, building queue completion, save/load, and offline catch-up.
- ESLint reports no new errors.
- Production build completes.
