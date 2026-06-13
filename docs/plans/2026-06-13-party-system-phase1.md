# Party System Phase 1: State Layer Refactoring

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Refactor Vuex store to introduce `party` array (replacing single `player`), `cachePartyStats` (replacing `cachePlayerStats`), with backward-compatible save migration. After Phase 1, single-member party behaves identically to current single-player system.

**Architecture:** The single `state.player` object and `state.cachePlayerStats` are replaced with `party` array (slot 0 = main character) and `cachePartyStats` array. All existing `updatePlayerKey` calls remain functional via sugar mutation. New getters `memberBaseStats(index)` and `memberLocalStats(index)` abstract per-member stat computation. Save migration detects old format (has `player`, no `party`) and wraps legacy player into `party[0]`.

**Tech Stack:** Vue 2 + Vuex, JavaScript

---

### Task 1: Add new state fields to horde store

**Files:**
- Modify: `src/store/horde.js` (state section, ~line 52-105)

**Step 1: Add party, cachePartyStats, partyMaxSize, recruitPool to state**

In `src/store/horde.js`, in the `state:` object, add after `player: {}` (line 52):

```js
party: [],
cachePartyStats: [],
partyMaxSize: 1,
recruitPool: {},
```

Also add `party` and `recruitPool` as fields to reset during `resetHard`. Find the `resetHard` action around line 680-714 in `src/store/horde.js` and add:

```js
commit('updateKey', {key: 'party', value: []});
commit('updateKey', {key: 'cachePartyStats', value: []});
commit('updateKey', {key: 'partyMaxSize', value: 1});
commit('updateKey', {key: 'recruitPool', value: {}});
```

**Note:** Keep `player: {}` in state for now — it will remain during the transition period for backward compatibility. Remove it only after Phase 2 validates single-member equivalence.

**Step 2: Commit**

```bash
git add src/store/horde.js
git commit -m "feat: add party/cachePartyStats/partyMaxSize/recruitPool state fields"
```

---

### Task 2: Add updateMemberKey and updateMemberSubkey mutations

**Files:**
- Modify: `src/store/horde.js` (mutations section, ~line 468-477)

**Step 1: Add new mutations**

In the `mutations:` section of `src/store/horde.js`, add after `updatePlayerKey` (around line 477):

```js
updateMemberKey(state, o) {
    Vue.set(state.party[o.index], o.key, o.value);
},
updateMemberSubkey(state, o) {
    Vue.set(state.party[o.index][o.name], o.key, o.value);
},
```

**Step 2: Refactor updatePlayerKey as sugar**

Change `updatePlayerKey` to delegate to `updateMemberKey` for slot 0. Replace the existing implementation:

```js
updatePlayerKey(state, o) {
    Vue.set(state.player, o.key, o.value);
},
```

With:

```js
updatePlayerKey(state, o) {
    // Phase 1: forward to slot 0. Also sync legacy player for migration period.
    if (state.party.length > 0) {
        Vue.set(state.party[0], o.key, o.value);
    }
    Vue.set(state.player, o.key, o.value);
},
```

> **Why sync both:** During Phase 1, existing code reads `state.player` directly in many places. We write to both `party[0]` and `player` so that: (a) the new party array is populated for save/load, and (b) existing reads from `state.player` continue to work unchanged.

**Step 3: Commit**

```bash
git add src/store/horde.js
git commit -m "feat: add updateMemberKey/updateMemberSubkey mutations, refactor updatePlayerKey as sugar"
```

---

### Task 3: Add memberBaseStats and memberLocalStats getters

**Files:**
- Modify: `src/store/horde.js` (getters section, ~line 107-120)

**Step 1: Add memberBaseStats getter**

After the existing `playerBaseStats` getter (around line 120), add:

```js
memberBaseStats: (state, getters, rootState) => (index) => {
    const subfeature = rootState.system.features.horde.currentSubfeature;
    switch (subfeature) {
        case 0:
            return {
                attack: 5,
                health: 500
            };
        case 1: {
            const classId = state.party[index]?.classId || state.selectedClass;
            return state.fighterClass[classId].baseStats;
        }
        default:
            return {};
    }
},
memberLocalStats: (state, getters, rootState) => (index) => {
    // Phase 1 placeholder — returns empty. Will be populated in Phase 3
    // when per-member equipment loadouts and skill allocations are implemented.
    return { base: {}, mult: {}, bonus: {} };
},
partyAlive: (state) => {
    return state.party.filter(m => !m.dead);
},
```

**Step 2: Update playerBaseStats to delegate to memberBaseStats(0)**

Update the existing `playerBaseStats` getter to be sugar:

```js
playerBaseStats: (state, getters, rootState) => {
    if (state.party.length === 0) {
        // Fallback for before migration completes
        const subfeature = rootState.system.features.horde.currentSubfeature;
        switch (subfeature) {
            case 0:
                return { attack: 5, health: 500 };
            case 1:
                return state.fighterClass[state.selectedClass].baseStats;
            default:
                return {};
        }
    }
    return getters.memberBaseStats(0);
},
```

**Step 3: Commit**

```bash
git add src/store/horde.js
git commit -m "feat: add memberBaseStats/memberLocalStats/partyAlive getters, update playerBaseStats as sugar"
```

---

### Task 4: Save migration — saveGame() export party

**Files:**
- Modify: `src/js/modules/horde.js` (saveGame function, ~line 1162-1173)
- Modify: `src/js/modules/horde.js` (loadGame function, ~line 1389-1413)

**Step 1: Add party, partyMaxSize, recruitPool to saveGame export**

In `saveGame()` (around line 1162), after building the `obj` object (around line 1172), add:

```js
// Build party array for save (strip runtime-only fields, keep identifiers + loadout)
if (store.state.horde.party.length > 0) {
    obj.party = store.state.horde.party.map(m => ({
        isMain: m.isMain,
        role: m.role,
        taunt: m.taunt,
        equipLoadout: m.equipLoadout,
        classId: m.classId,
        level: m.level,
        exp: m.exp,
        skillLevel: m.skillLevel,
        // Runtime state (health, energy, mana, cooldowns, buffs, etc.)
        health: m.health,
        energy: m.energy,
        mana: m.mana,
        stun: m.stun,
        silence: m.silence,
        poison: m.poison,
        divisionShield: m.divisionShield,
        revive: m.revive,
        hits: m.hits,
        spells: m.spells,
        nocrit: m.nocrit,
        forcecrit: m.forcecrit,
        cooldowns: m.cooldowns,
        respawn: m.respawn,
        dead: m.dead,
    }));
}
obj.partyMaxSize = store.state.horde.partyMaxSize;
obj.recruitPool = store.state.horde.recruitPool;
```

**Step 2: Add partyMaxSize to loadGame field list**

In `loadGame()` (around line 1390), add `'partyMaxSize'` to the array:

```js
'zone', 'combo', 'respawn', 'maxRespawn', 'bossAvailable', 'bossFight', 'fightTime', 'fightRampage', 'enemyTimer',
'playerBuff', 'rareLootTimer', 'nostalgiaLost', 'chosenActive', 'currentTower', 'towerFloor', 'taunt',
'selectedClass', 'selectedArea', 'expLevel', 'skillPoints', 'bossStage', 'trinketDrop', 'bossBonusDifficulty',
'autocast', 'sacrificeLevel', 'nextSacrificeLevel', 'raidboss', 'raidbossDefeated', 'raidbossStacks', 'courageScore',
'partyMaxSize'
```

**Step 3: Add legacy migration in loadGame — detect old saves**

After the `data.player` loading block (around line 1409-1413), add:

```js
// Party system migration: detect old saves and wrap single player into party[0]
if (data.party) {
    store.commit('horde/updateKey', {key: 'party', value: data.party});
} else if (data.player) {
    // Legacy save: wrap single player into party[0]
    const legacyPlayer = {...data.player};
    store.commit('horde/updateKey', {key: 'party', value: [{
        isMain: true,
        role: 'tank',
        taunt: data.taunt || false,
        equipLoadout: [],
        classId: data.selectedClass || 'adventurer',
        level: Math.floor(data.expLevel || 0),
        exp: data.expLevel || 0,
        skillLevel: data.skillLevel || {},
        health: legacyPlayer.health ?? 500,
        energy: legacyPlayer.energy,
        mana: legacyPlayer.mana,
        stun: legacyPlayer.stun ?? 0,
        silence: legacyPlayer.silence ?? 0,
        poison: legacyPlayer.poison ?? 0,
        divisionShield: legacyPlayer.divisionShield ?? 0,
        revive: legacyPlayer.revive ?? 0,
        hits: legacyPlayer.hits ?? 0,
        spells: legacyPlayer.spells ?? 0,
        nocrit: legacyPlayer.nocrit ?? 0,
        forcecrit: legacyPlayer.forcecrit ?? 0,
        cooldowns: {},
        respawn: 0,
        dead: false,
    }]});
    store.commit('horde/updateKey', {key: 'partyMaxSize', value: 1});
}
if (data.recruitPool) {
    store.commit('horde/updateKey', {key: 'recruitPool', value: data.recruitPool});
}
```

**Step 4: Commit**

```bash
git add src/js/modules/horde.js
git commit -m "feat: add party/partyMaxSize/recruitPool to save/load with legacy migration"
```

---

### Task 5: Ensure cachePlayerStats stays in sync with party[0]

**Files:**
- Modify: `src/store/horde.js` (updatePlayerCache action, ~line 1955-1993)

**Step 1: Update cachePlayerStats computation to also populate cachePartyStats[0]**

In the `updatePlayerCache` action (around line 1993), after `commit('updateKey', {key: 'cachePlayerStats', value: cacheObj})`, add:

```js
// Sync to cachePartyStats for Phase 1
if (state.party.length > 0) {
    const partyCache = [...state.cachePartyStats];
    partyCache[0] = cacheObj;
    commit('updateKey', {key: 'cachePartyStats', value: partyCache});
}
```

This ensures `cachePartyStats[0]` is always in sync with `cachePlayerStats` during the transition.

**Step 2: Update prestige reset to also reset party**

Find the `prestige` action (around line 1659) and add after the existing reset lines:

```js
commit('updateKey', {key: 'party', value: []});
commit('updateKey', {key: 'cachePartyStats', value: []});
commit('updateKey', {key: 'partyMaxSize', value: 1});
commit('updateKey', {key: 'recruitPool', value: {}});
```

**Step 3: Update resetStats to sync party[0]**

In the `resetStats` action (~line 1105), after `dispatch('updatePlayerStats')`, add:

```js
// Sync party[0] to legacy player after reset
if (state.party.length > 0) {
    for (const [key, value] of Object.entries(state.player)) {
        if (state.party[0] && state.party[0][key] !== undefined) {
            // Don't overwrite party-specific fields
        }
    }
}
```

Actually simpler: In `updatePlayerStats` (~line 801), after `commit('updateKey', {key: 'player', value: newPlayerStats})`, also sync to party:

```js
if (state.party.length === 0) {
    commit('updateKey', {key: 'party', value: [{...newPlayerStats, isMain: true, role: 'tank', taunt: state.taunt, equipLoadout: [], classId: state.selectedClass, level: Math.floor(state.expLevel || 0), exp: state.expLevel || 0, skillLevel: {...state.skillLevel}, cooldowns: {}, respawn: 0, dead: false}]});
    commit('updateKey', {key: 'cachePartyStats', value: [{}]});
} else {
    // Update party[0] runtime state to match player
    for (const [key, value] of Object.entries(newPlayerStats)) {
        commit('updateMemberKey', {index: 0, key, value});
    }
}
```

**Step 4: Commit**

```bash
git add src/store/horde.js
git commit -m "feat: sync cachePlayerStats to cachePartyStats[0], sync player reset to party[0]"
```

---

### Task 6: Smoke test — load game, verify single member works

**Files:**
- No file changes — this is manual verification

**Step 1: Start dev server and load an existing save**

Start the dev server and load the game. Verify:
- The game loads without errors (check browser console)
- `store.state.horde.party` has 1 member (`party[0].isMain === true`)
- `store.state.horde.cachePartyStats[0]` has the same values as `store.state.horde.cachePlayerStats`
- Combat runs normally (enemies spawn, player attacks, enemies take damage)
- Resource generation works (bones/blood drops)
- Player death and respawn works correctly

**Step 2: Test with fresh game**

Start a new game and verify:
- Party initializes correctly
- Combat works from scratch

**Step 3: Test save/load roundtrip**

1. Play for a minute, save the game
2. Reload the page, load the save
3. Verify party state is preserved (zone, combo, player stats)
4. Verify combat continues normally

**Step 4: Commit any fixes**

If issues found, fix and commit. Otherwise no commit needed for this task.

---

### Task 7: Add test coverage for save migration

**Files:**
- Create: `test/horde-party-migration.test.js` (or appropriate test location)

**Step 1: Write migration test**

```js
// Test that legacy player-only save data migrates correctly to party format
describe('Horde Party Migration', () => {
    it('migrates legacy player save to party[0]', () => {
        const legacyData = {
            player: {
                health: 500,
                energy: 100,
                mana: 50,
                revive: 2,
                divisionShield: 3,
            },
            taunt: true,
            selectedClass: 'knight',
            expLevel: 5,
            skillLevel: { slash: 3 },
            // No party field
        };
        
        // Call loadGame logic, verify:
        // - party has length 1
        // - party[0].isMain === true
        // - party[0].health === 500
        // - party[0].energy === 100
        // - party[0].classId === 'knight'
        // - partyMaxSize === 1
    });
    
    it('loads party save directly when party field present', () => {
        const partyData = {
            party: [
                { isMain: true, health: 300, role: 'dps', classId: 'mage', /* ... */ },
                { isMain: false, health: 250, role: 'support', classId: 'shaman', /* ... */ },
            ],
            partyMaxSize: 2,
            // Has party, so legacy player migration is skipped
        };
        
        // Verify party loads directly
    });
});
```

**Step 2: Run tests**

```bash
npm test -- test/horde-party-migration.test.js
```

**Step 3: Commit**

```bash
git add test/horde-party-migration.test.js
git commit -m "test: add party system save migration tests"
```

---

### Phase 1 Completion Checklist

- [ ] `party` array exists in state with correct schema
- [ ] `cachePartyStats` array synced with `cachePlayerStats`
- [ ] `updateMemberKey`/`updateMemberSubkey` mutations work
- [ ] `updatePlayerKey` still works everywhere (as sugar)
- [ ] `memberBaseStats(index)` returns correct values for both subfeatures
- [ ] `partyAlive` getter returns correct living members
- [ ] Old save loads without errors, single member works
- [ ] New save preserves party state across save/load
- [ ] Combat runs identically to pre-refactor (single member)
- [ ] Prestige resets party correctly
- [ ] No regressions in equipment mode (subfeature 0)
- [ ] No regressions in class mode (subfeature 1)
