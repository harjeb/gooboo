# Party System Completion Design

## Current status

The party system is partially implemented and is much closer to usable than the first pass:

- `party`, `partyMaxSize`, `recruitPool`, and `cachePartyStats` exist in Horde state.
- Legacy `player` saves migrate into `party[0]`.
- `PartyManagement.vue` exposes a basic party tab with recruit, assign, bench, and dismiss controls.
- `updatePlayerCache` now builds `cachePartyStats` for every party member.
- The live combat loop iterates alive members and accumulates their damage.
- Enemy target selection uses the intended priority: taunt, then tank, then random alive member.
- Existing unit tests cover migration, party alive filtering, cache creation, basic aggro logic, and some recruit/party state scaffolding.

This is not yet a complete, fully verified party feature. The remaining work is mostly about making member-specific combat behavior explicit, testable, and consistent across equipment mode and class mode.

## Completion goals

The party feature should be considered complete only when these are true:

- Both Horde subfeatures support a party of 1 to 3 members.
- Each member has independent runtime state: health, energy, mana, statuses, hit counters, revive counters, and respawn/dead state.
- Each member has independent cached combat stats from base class/equipment/skills plus shared global modifiers.
- Live combat damage equals the sum of each active member's resolved action for that tick.
- Non-main member active effects never accidentally write to `state.player` unless intentionally syncing `party[0]`.
- Autocast, cooldowns, active costs, crit side effects, and spellblade-style counters are evaluated against the acting member.
- Enemy targeting honors taunt and tank priority in real combat, not only duplicated test logic.
- Save/load, prestige/reset, offline simulation, and UI flows are covered by tests or a manual verification script.

## Remaining design work

### 1. Extract member combat into a single function

Current combat logic is embedded in the main Horde tick loop. It now loops over `aliveMembers`, but the body still contains many global assumptions.

Create a helper with an explicit member contract:

```js
function runMemberAttack(memberIndex, enemyStats, enemyHealth, simulation, subfeature) {
    // returns { damage, enemyHealth, hitShield, killed, usedActive }
}
```

Rules:

- Read member state from `state.horde.party[memberIndex]`.
- Read member stats from `state.horde.cachePartyStats[memberIndex]`.
- Write member state only through `updateMemberKey`, and only mirror to `updatePlayerKey` when `memberIndex === 0`.
- Use `mStats` as the offensive stat source for damage conversion, attack type multipliers, crit stats, cutting, toxic, first strike, and spellblade.
- Keep enemy mutation centralized so multiple members in the same tick cannot overwrite each other's changes accidentally.

### 2. Replace global chosenActive with member-aware active resolution

Current state still uses one global `chosenActive`. That works for a single player, but it is ambiguous for multiple members.

Recommended model:

```js
party[i].chosenActive
party[i].skillActive
party[i].itemCooldowns
```

If that is too large for the next patch, use a transition layer:

- `party[0]` continues using existing global active state.
- Non-main members only perform basic attacks until member active state exists.
- UI labels this clearly or hides active controls for non-main members.

Do not allow non-main members to consume or refresh global active state silently.

### 3. Make autocast member-aware

Current autocast condition checks still use `aliveMembers[0]`. This can skip a heal/cleanse needed by another member or trigger an active based on the wrong health/energy/mana.

Design:

```js
for each alive member:
    candidate = chooseAutocastForMember(memberIndex)
    if candidate:
        runMemberActive(memberIndex, candidate)
```

Selection order should be deterministic:

1. Current main player active if manually selected.
2. Member-specific emergency actions: heal, antidote, remove stun, division shield.
3. Member-specific offensive actions.
4. Basic attack fallback.

Tests should verify that a damaged second member can trigger a heal even when `party[0]` is healthy.

### 4. Split cooldown ticking by ownership

`tickPlayerCooldowns` still uses `cachePlayerStats.haste` and global item/skill cooldown stores.

Target design:

```js
function tickMemberCooldowns(memberIndex, seconds) {
    const member = state.horde.party[memberIndex];
    const stats = state.horde.cachePartyStats[memberIndex];
    // Tick this member's active cooldowns using stats.haste.
}
```

Equipment mode needs a decision:

- Shared equipment cooldowns: one item use locks that item for the whole party.
- Per-member equipment cooldowns: each party slot owns its own cooldown state for equipped items.

Pick one and document it in `PARTY_SYSTEM.md`. The simpler choice is shared equipment cooldowns for equipment mode, and per-member skill cooldowns for class mode.

### 5. Fix execute and kill checks

Enemy execute currently checks the global `playerStats.execute`. With mixed members, the highest/acting member execute may matter.

Recommended rule:

- During `runMemberAttack`, apply that member's execute/cutting rules to that member's damage.
- After all member attacks, enemy death is based on `enemyHealth <= 0`.
- If execute is a team-level threshold, use `max(cachePartyStats.map(s => s.execute))` explicitly and name it `partyExecuteThreshold`.

Avoid hidden fallback to `cachePlayerStats`.

### 6. Clarify recruitment and role editing

Current `PartyManagement.vue` can recruit, assign, bench, and dismiss. It does not yet expose:

- Role changes after recruitment.
- Taunt toggle per member.
- Per-member loadout/skill editing.
- Member stat summary.
- Clear feedback when `partyMaxSize` blocks assignment.

Minimum completion UI:

- Party slots show health, class, role, and dead/respawn status.
- Benched members can be assigned when a slot is open.
- Non-main members can be benched or dismissed.
- Role and taunt can be edited for non-main members.
- The current subfeature determines whether member configuration shows equipment loadout or class skill info.

### 7. Save/load and prestige rules

The save format includes `party`, `partyMaxSize`, and `recruitPool`. Before completion, verify:

- New saves preserve every member's class, role, taunt, level, skill levels, loadout, runtime status, and cooldown state.
- Legacy saves still migrate exactly once into `party[0]`.
- Prestige/reset clears or preserves party data according to the intended game design.
- Cross-subfeature switching has a defined behavior for members that are class-based in one mode and equipment-based in the other.

### 8. Offline simulation

The high-speed simulation still appears to reuse single-player assumptions in several places.

Target behavior:

- The simulation should use the same `runMemberAttack` path as live combat where practical.
- If exact simulation is too expensive, use an explicit aggregate approximation:
  - total attack = sum of alive member expected DPS
  - survival = aggregate effective health only when no member-specific mechanic matters
  - document which mechanics are ignored in simulation

Completion should include at least one long tick test that confirms multi-member combat does not crash and produces more progress than a single equivalent member.

## Test plan

Add focused tests before changing behavior:

- `cachePartyStats` includes different class stats for two class-mode members.
- Basic two-member combat reduces enemy health by the sum of both members' expected basic attacks.
- A non-main member taking damage updates only that member, not `state.horde.player`.
- A non-main member heal/refill active updates only that member.
- Autocast can select an action for a damaged non-main member.
- Taunt target selection is exercised through a real combat tick or an exported target-selection helper.
- `assignToParty` actually moves a recruit from `recruitPool` into `party` and removes the pool entry.
- `unassignFromParty` actually returns a non-main member to `recruitPool`.
- Save/load roundtrip with two members preserves both party and recruit pool.
- Prestige/reset behavior matches the chosen design.
- Build/lint/unit commands pass.

Suggested commands:

```powershell
npm run test:unit-custom -- test/unit/horde-party-migration.test.js
npm run lint
npm run build
```

Expected signals:

- Jest reports all party tests passing.
- ESLint reports no lint errors.
- Build completes. Existing bundle-size, Browserslist, and Node deprecation warnings may remain unless handled separately.

## Suggested implementation order

1. Extract pure helpers for target selection and member state writes.
2. Add tests for target selection, recruit assignment, save/load with two members, and basic two-member damage.
3. Extract `runMemberAttack` without changing behavior.
4. Replace remaining global offensive stat reads with `mStats`.
5. Decide and implement member/global cooldown ownership.
6. Replace `aliveMembers[0]` autocast logic with member-aware selection.
7. Add UI controls for role, taunt, and member configuration.
8. Add offline simulation coverage.
9. Run the verification commands and update this document with final completion notes.
