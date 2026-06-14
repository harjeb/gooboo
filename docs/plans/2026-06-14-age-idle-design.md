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

Detailed technology list:

- Woodcutting technologies:
  - `stoneAxe`: unlocks or improves basic wood gathering.
  - `doubleBitAxe`: increases lumberjack wood production.
  - `sawmillTechnique`: increases wood cap and sawmill output.
  - `forestManagement`: improves long-term wood production and unlocks advanced forest jobs.
- Quarrying technologies:
  - `stonePickaxe`: unlocks or improves stone gathering.
  - `quarrySupports`: improves quarry worker efficiency.
  - `pulleyTransport`: increases stone cap and construction speed.
  - `blastQuarrying`: unlocks high-output stone mining with higher cost/upkeep.
- Gold mining technologies:
  - `goldPanning`: unlocks early gold generation.
  - `veinSurveying`: increases gold miner output.
  - `mineReinforcement`: increases gold cap and reduces mining penalties.
  - `goldSmelting`: unlocks advanced gold use in elite units and late research.
- Agriculture technologies:
  - `basicFarming`: unlocks farmer jobs and stable food income.
  - `irrigation`: increases food gain and food cap.
  - `cropRotation`: improves farm scaling.
  - `animalHusbandry`: unlocks meat or cavalry-related bonuses.
- Construction technologies:
  - `carpentry`: reduces wood-heavy building costs.
  - `masonry`: improves stone buildings, towers, and walls.
  - `scaffolding`: increases builder effect and construction queue speed.
  - `craneEngineering`: increases construction speed for large buildings.
  - `fortifiedWalls`: increases defensive power in faction battles.
- Military technologies:
  - `militiaTraining`: unlocks militia and basic barracks training.
  - `archery`: unlocks archers or improves ranged unit damage.
  - `forging`: improves infantry and cavalry attack.
  - `leatherArmor`: improves early unit survivability.
  - `ironArmor`: unlocks advanced armor scaling.
  - `riding`: unlocks scouts and cavalry.
  - `siegeEngineering`: unlocks rams, catapults, and siege bonuses.
- Economy technologies:
  - `warehousing`: increases storage caps for basic resources.
  - `handCart`: increases worker efficiency and offline resource gain.
  - `tradeRoutes`: unlocks passive gold income from market buildings.
  - `marketBargaining`: improves resource conversion and market prices.
- Leadership technologies:
  - `formationDrills`: improves army power from mixed unit groups.
  - `morale`: reduces casualties after failed campaigns.
  - `tacticalCommand`: increases command capacity and campaign speed.
  - `armyLogistics`: reduces food upkeep or campaign assignment cost.
- Faction reward technologies:
  - `advancedForestry`: unlocked by defeating a forest leader; improves wood production and ranger units.
  - `ironSmelting`: unlocked by defeating a mountain leader; unlocks iron and stronger armor.
  - `tradeTaxation`: unlocked by defeating or allying with a merchant leader; improves gold income.
  - `cavalryDoctrine`: unlocked by defeating a raider leader; improves cavalry and scouting.
  - `siegeCraft`: unlocked by defeating a fortified leader; unlocks stronger siege units.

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

### Technology Cost Baseline

These values are a first-pass balance target for the MVP and early midgame. The numbers should be tuned after a playable resource curve exists, but they give implementation a concrete starting point.

Pacing target:

- The first full content pass should let an active player reach the final listed technology, `siegeCraft`, in about 90-120 minutes.
- Pure research time across the listed technologies is intentionally much shorter than that target. The remaining time should come from building unlocks, resource growth, army production, faction battles, and leader rewards.
- Gold and influence should be meaningful bottlenecks, but not hard stalls. If a player is waiting only for gold or influence for more than 10-15 minutes with no useful side action, the economy needs another outlet or a cheaper stepping-stone upgrade.
- `goldPanning` should appear early enough that the first military unlocks feel planned, not surprise-blocked by gold.
- The first defeated leader should award enough influence to buy at least one faction reward technology immediately.

| Technology | Unlock Requirement | Cost | Time | Effect |
| --- | --- | --- | --- | --- |
| `stoneAxe` | `townCenter` | 25 wood, 10 food | 20s | +25% wood gain |
| `stonePickaxe` | `townCenter` | 30 wood, 15 food | 25s | +25% stone gain |
| `basicFarming` | `mill` | 40 wood, 25 stone | 35s | unlock farmers, +20% food gain |
| `warehousing` | `storageYard` | 80 wood, 60 stone | 45s | +50% basic resource caps |
| `militiaTraining` | `barracks` | 100 food, 50 gold | 60s | unlock militia |
| `archery` | `barracks` or `archeryRange` | 120 wood, 80 gold | 75s | unlock archers, +10% ranged power |
| `goldPanning` | `miningCamp` | 50 wood, 30 stone | 45s | unlock gold miners |
| `handCart` | `storageYard` level 2 | 150 wood, 100 food, 60 gold | 90s | +15% all worker output |
| `doubleBitAxe` | `lumberCamp` level 2 | 180 wood, 100 food | 100s | +35% wood gain |
| `quarrySupports` | `quarry` level 2 | 120 wood, 160 stone | 100s | +35% stone gain |
| `irrigation` | `mill` level 2 | 160 wood, 120 stone, 80 gold | 120s | +35% food gain, +25% food cap |
| `forging` | `blacksmith` | 180 food, 140 gold | 140s | +15% infantry and cavalry attack |
| `leatherArmor` | `blacksmith` | 120 food, 180 gold | 140s | +15% basic unit health |
| `riding` | `stable` | 220 food, 160 gold | 160s | unlock scouts/cavalry branch |
| `siegeEngineering` | `siegeWorkshop` | 300 wood, 200 stone, 180 gold | 220s | unlock rams and siege bonuses |

Suggested cost curve:

- Tier 1 economy tech: 20-100 total resources, 20-60 seconds.
- Tier 2 economy tech: 150-400 total resources, 90-160 seconds.
- First military unlocks: 150-250 total resources, 60-100 seconds.
- Advanced military tech: 300-700 total resources, 140-240 seconds.
- Faction reward tech: should require influence plus the normal resource type it improves.

Faction reward tech examples:

| Technology | Unlock Source | Cost | Time | Effect |
| --- | --- | --- | --- | --- |
| `advancedForestry` | defeat forest leader | 1 influence, 300 wood, 150 gold | 180s | +50% wood gain, unlock ranger |
| `ironSmelting` | defeat mountain leader | 1 influence, 250 stone, 200 gold | 200s | unlock iron, +20% armor tech effect |
| `tradeTaxation` | defeat or ally merchant leader | 2 influence, 300 gold | 180s | +30% passive gold and trade output |
| `cavalryDoctrine` | defeat raider leader | 2 influence, 250 food, 250 gold | 220s | +25% cavalry power |
| `siegeCraft` | defeat fortified leader | 3 influence, 400 wood, 300 stone, 250 gold | 260s | unlock stronger siege units |

## Tools And Equipment

Tools are a progression layer between raw technology and permanent production. A technology can unlock a tool, while buildings and workers decide how much the tool matters.

Recommended tool groups:

- Basic worker tools:
  - `axe`: basic wood gathering tool.
  - `pickaxe`: basic stone and gold gathering tool.
  - `hoe`: basic farming tool.
  - `hammer`: basic construction tool.
- Advanced gathering tools:
  - `ironAxe`: improves lumberjack output.
  - `ironPickaxe`: improves miners and unlocks iron mining.
  - `saw`: improves sawmill and wood processing buildings.
  - `mineLamp`: improves deep mining and reduces mine penalties.
  - `mineCart`: improves stone/gold/iron transport and resource cap.
- Construction tools:
  - `woodenMallet`: improves early construction speed.
  - `scaffold`: improves large building construction.
  - `pulley`: reduces heavy building time.
  - `crane`: provides a late construction speed multiplier.
- Agriculture tools:
  - `plow`: improves farms.
  - `waterWheel`: unlocks irrigation scaling.
  - `irrigationCanal`: increases food cap and food output.
  - `granary`: increases food storage and protects offline food gains.
- Military equipment:
  - `shortSword`: enables or improves militia.
  - `spear`: enables spearmen and anti-cavalry counters.
  - `bow`: enables archers.
  - `shield`: improves infantry survivability.
  - `leatherArmor`: early armor item for basic troops.
  - `ironArmor`: advanced armor item for elite troops.
- Siege tools:
  - `batteringRam`: first anti-building siege unit/tool.
  - `catapult`: ranged siege option.
  - `siegeTower`: improves fortified faction attacks.
- Management tools:
  - `warehouseLedger`: improves storage visibility and cap upgrades.
  - `marketLedger`: unlocks trade and resource conversion.
  - `barracksQueue`: unlocks batch unit training.
  - `researchQueue`: unlocks queued technology research.
  - `autoAssignWorkers`: unlocks automated worker distribution.

Implementation options:

- Treat tools as regular upgrades if each tool is permanent and only has levels.
- Treat tools as equipment-like items if workers or military groups can choose between them.
- For the MVP, use tools as permanent upgrades because it keeps save/load and offline logic simple.

Example permanent tool upgrade:

```js
ironAxe: {
    type: 'tool',
    mode: 'instant',
    requirement: () => store.state.unlock.empireTechIronSmelting.use,
    price: () => ({empire_wood: 250, empire_gold: 80, empire_iron: 40}),
    effect: [
        {name: 'currencyEmpireWoodGain', type: 'mult', value: () => 1.4}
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

### Unit Production Costs

These are baseline costs for the first playable combat model. Population cost is intentionally small early so the player feels army growth quickly, while advanced units add iron and longer training time.

| Unit | Building | Unlock | Cost | Pop | Train Time | Role |
| --- | --- | --- | --- | --- | --- | --- |
| `militia` | `barracks` | `militiaTraining` | 60 food, 20 gold | 1 | 30s | cheap infantry |
| `spearman` | `barracks` | `forging` or spear tool | 50 food, 35 wood | 1 | 35s | anti-cavalry infantry |
| `archer` | `archeryRange` | `archery` | 45 wood, 35 gold | 1 | 35s | ranged damage |
| `scout` | `stable` | `riding` | 80 food | 1 | 40s | scouting and fast campaigns |
| `manAtArms` | `barracks` | `ironSmelting` | 80 food, 40 gold, 20 iron | 1 | 50s | stronger infantry |
| `crossbowman` | `archeryRange` | `advancedForestry` | 80 wood, 50 gold, 10 iron | 1 | 55s | advanced ranged unit |
| `knight` | `stable` | `cavalryDoctrine` | 120 food, 80 gold, 25 iron | 2 | 80s | heavy cavalry |
| `batteringRam` | `siegeWorkshop` | `siegeEngineering` | 180 wood, 80 iron | 3 | 120s | anti-fortification siege |
| `catapult` | `siegeWorkshop` | `siegeCraft` | 220 wood, 120 stone, 100 iron | 4 | 180s | heavy siege |

Suggested unit power targets:

| Unit | Power | Counters |
| --- | --- | --- |
| `militia` | 10 | weak baseline |
| `spearman` | 9 | x2 power vs cavalry |
| `archer` | 12 | x1.5 power vs infantry |
| `scout` | 11 | x1.5 campaign speed contribution |
| `manAtArms` | 18 | strong general infantry |
| `crossbowman` | 20 | x1.5 power vs armored infantry |
| `knight` | 32 | x1.5 power vs archers |
| `batteringRam` | 45 | x3 power vs fortified factions |
| `catapult` | 70 | x2 power vs large armies or fortifications |

Training queue rules:

- The player pays full unit cost when adding the unit to the queue.
- Population is reserved immediately, so queued troops cannot exceed housing.
- If a building is upgraded while units are queued, existing queued items keep their original train time.
- Offline training should complete as many queued units as elapsed time allows.
- Batch training can be unlocked later through `barracksQueue`.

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

Leader reward pacing:

| Leader | Suggested Timing | One-Time Reward | Purpose |
| --- | --- | --- | --- |
| `banditChief` | 25-35 min | 2 influence, 100 gold | buys the first reward tech immediately |
| `forestElder` | 45-60 min | 2 influence, wood cache | opens `advancedForestry` without blocking later choices |
| `mountainWarden` | 60-75 min | 2 influence, iron node unlock | opens `ironSmelting` and advanced unit costs |
| `merchantPrince` | 75-90 min | 3 influence, gold income boost | helps pay for late military tech |
| `raiderKing` | 90-105 min | 3 influence, cavalry or siege clue | prepares the final faction push |
| `fortressLord` | 105-120 min | 4 influence, siege relic | enables `siegeCraft` and late siege units |

The reward curve intentionally gives more influence than the minimum required by one path. That spare influence lets the player choose between economy and military rewards instead of following a single forced line.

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
- Technologies: stone axe, stone pickaxe, basic farming, warehousing, militia training, archery.
- Tools: axe, pickaxe, hoe, hammer, short sword, bow.
- Units: militia and archer, using the baseline costs in `Unit Production Costs`.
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
