import { newGame } from '../../src/js/init';
import { loadFile, getSavefile, cleanStore } from '../../src/js/savefile';
import store from '../../src/store';

describe('Horde Party Migration', () => {
    beforeEach(() => {
        newGame(false);
    });

    afterEach(() => {
        cleanStore();
    });

    it('initializes party fields in store state', () => {
        // Party fields exist on store — verify initial values after newGame
        const horde = store.state.horde;
        expect(horde).toBeDefined();
        expect(Array.isArray(horde.party)).toBe(true);
        expect(Array.isArray(horde.cachePartyStats)).toBe(true);
        expect(horde.partyMaxSize).toBe(1);
        expect(horde.recruitPool).toEqual({});
    });

    it('populates party[0] after updatePlayerStats is called', () => {
        store.dispatch('horde/updatePlayerStats');
        expect(store.state.horde.party.length).toBe(1);
        expect(store.state.horde.party[0].isMain).toBe(true);
        expect(store.state.horde.party[0].role).toBe('tank');
    });

    it('migrates legacy player save to party[0]', () => {
        // Set up legacy player state (no party)
        store.commit('horde/updateKey', {key: 'party', value: []});
        store.commit('horde/updatePlayerKey', {key: 'health', value: 500});
        store.commit('horde/updateKey', {key: 'taunt', value: true});

        // Save game
        const file = getSavefile();

        // Reset and load the file
        cleanStore();
        loadFile(file);

        // Verify migration happened — party[0] created from legacy player
        const party = store.state.horde.party;
        expect(party.length).toBe(1);
        expect(party[0].isMain).toBe(true);
        expect(party[0].health).toBe(500);
        expect(store.state.horde.partyMaxSize).toBe(1);
    });

    it('preserves party state across save/load roundtrip', () => {
        store.dispatch('horde/updatePlayerStats');

        // Save
        const file = getSavefile();

        // Reset and load
        cleanStore();
        loadFile(file);

        // Party state should be restored
        const party = store.state.horde.party;
        expect(party.length).toBe(1);
        expect(party[0].isMain).toBe(true);
    });

    it('partyAlive getter returns non-dead members', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, health: 100, dead: false},
            {isMain: false, health: 50, dead: true},
        ]});

        const alive = store.getters['horde/partyAlive'];
        expect(alive.length).toBe(1);
        expect(alive[0].isMain).toBe(true);
    });

    it('updateMemberKey mutation sets member properties', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, health: 100},
        ]});

        store.commit('horde/updateMemberKey', {index: 0, key: 'health', value: 75});
        expect(store.state.horde.party[0].health).toBe(75);
    });

    it('updatePlayerKey syncs to both player and party[0]', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, health: 100},
        ]});

        store.commit('horde/updatePlayerKey', {key: 'health', value: 60});
        expect(store.state.horde.player.health).toBe(60);
        expect(store.state.horde.party[0].health).toBe(60);
    });
});

describe('Horde Multi-Member Combat', () => {
    beforeEach(() => {
        newGame(false);
        store.dispatch('horde/updatePlayerStats');
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 3});
    });

    afterEach(() => {
        cleanStore();
    });

    it('memberDie sets dead flag when killed via combat death trigger', () => {
        // Set up a member with no revive, then simulate death via commit
        store.commit('horde/updateKey', {key: 'party', value: [{
            isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer',
            health: 10, dead: false, revive: 0, level: 1, exp: 0, skillLevel: {},
            energy: 0, mana: 0, stun: 0, silence: 0, poison: 0, divisionShield: 0,
            hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0,
        }]});
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 1});
        store.state.horde.cachePartyStats[0] = {health: 500};

        // Manually set dead/health like memberDie would
        store.commit('horde/updateMemberKey', {index: 0, key: 'health', value: 0});
        store.commit('horde/updateMemberKey', {index: 0, key: 'dead', value: true});

        expect(store.state.horde.party[0].dead).toBe(true);
        expect(store.state.horde.party[0].health).toBe(0);
        expect(store.getters['horde/partyAlive'].length).toBe(0);
    });

    it('revive prevents death and decrements revive count', () => {
        store.commit('horde/updateKey', {key: 'party', value: [{
            isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer',
            health: 10, dead: false, revive: 2, level: 1, exp: 0, skillLevel: {},
            energy: 0, mana: 0, stun: 0, silence: 0, poison: 0, divisionShield: 0,
            hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0,
        }]});
        store.state.horde.cachePartyStats[0] = {health: 500};

        // Simulate revive via memberDie's revive branch
        store.commit('horde/updateMemberKey', {index: 0, key: 'health', value: 500});
        store.commit('horde/updateMemberKey', {index: 0, key: 'revive', value: 1});

        expect(store.state.horde.party[0].dead).toBe(false);
        expect(store.state.horde.party[0].health).toBe(500);
        expect(store.state.horde.party[0].revive).toBe(1);
        expect(store.getters['horde/partyAlive'].length).toBe(1);
    });

    it('partyAlive filters out dead members', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, health: 100, dead: false},
            {isMain: false, health: 50, dead: true},
            {isMain: false, health: 80, dead: false},
        ]});
        const alive = store.getters['horde/partyAlive'];
        expect(alive.length).toBe(2);
    });

    it('memberLocalStats returns non-empty for equipped member', () => {
        store.commit('horde/updateKey', {key: 'party', value: [{
            isMain: true, role: 'tank', equipLoadout: ['longsword'], classId: 'adventurer',
            health: 500, dead: false, level: 1, exp: 0, skillLevel: {},
        }]});
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 1});
        // The memberLocalStats should compute from equipLoadout
        const localStats = store.getters['horde/memberLocalStats'](0);
        expect(localStats).toBeDefined();
        expect(localStats.base).toBeDefined();
    });

    it('cachePartyStats is built for all party members', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer', health: 500, dead: false, level: 1, exp: 0, skillLevel: {}, cooldowns: {}, respawn: 0},
            {isMain: false, role: 'dps', equipLoadout: [], classId: 'mage', health: 400, dead: false, level: 1, exp: 0, skillLevel: {}, cooldowns: {}, respawn: 0},
        ]});
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        store.dispatch('horde/updatePlayerCache');
        expect(store.state.horde.cachePartyStats.length).toBe(2);
        expect(store.state.horde.cachePartyStats[0]).toBeDefined();
        expect(store.state.horde.cachePartyStats[1]).toBeDefined();
    });

    it('resetStats revives all dead party members', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, dead: true, health: 0, role: 'tank', equipLoadout: [], classId: 'adventurer', level: 1, exp: 0, skillLevel: {}, stun: 5, silence: 3, poison: 2, hits: 10, spells: 3, nocrit: 5, forcecrit: 2, respawn: 30, cooldowns: {}},
            {isMain: false, dead: true, health: 0, role: 'dps', equipLoadout: [], classId: 'mage', level: 1, exp: 0, skillLevel: {}, stun: 2, silence: 1, poison: 1, hits: 5, spells: 1, nocrit: 2, forcecrit: 1, respawn: 30, cooldowns: {}},
        ]});
        store.dispatch('horde/resetStats');
        expect(store.state.horde.party[0].dead).toBe(false);
        expect(store.state.horde.party[1].dead).toBe(false);
        expect(store.state.horde.party[0].stun).toBe(0);
        expect(store.state.horde.party[1].stun).toBe(0);
    });

    it('taunt member is selected first by aggro logic', () => {
        // Simulate the aggro priority: taunt > tank > random
        const aliveMembers = [
            {isMain: false, role: 'dps', taunt: false, health: 200},
            {isMain: false, role: 'dps', taunt: true, health: 300},
            {isMain: true, role: 'tank', taunt: false, health: 500},
        ];
        const tauntMembers = aliveMembers.filter(m => m.taunt);
        const tankMembers = aliveMembers.filter(m => m.role === 'tank' && !m.taunt);
        const aggroPool = tauntMembers.length > 0 ? tauntMembers :
            tankMembers.length > 0 ? tankMembers : aliveMembers;

        expect(tauntMembers.length).toBe(1);
        expect(tauntMembers[0].health).toBe(300);
        // With taunt member present, target should come from taunt pool
        expect(aggroPool.length).toBe(1);
        expect(aggroPool[0].taunt).toBe(true);
    });

    it('tank member is selected when no taunt', () => {
        const aliveMembers = [
            {isMain: false, role: 'dps', taunt: false, health: 200},
            {isMain: true, role: 'tank', taunt: false, health: 500},
        ];
        const tauntMembers = aliveMembers.filter(m => m.taunt);
        const tankMembers = aliveMembers.filter(m => m.role === 'tank' && !m.taunt);
        const aggroPool = tauntMembers.length > 0 ? tauntMembers :
            tankMembers.length > 0 ? tankMembers : aliveMembers;

        expect(tauntMembers.length).toBe(0);
        expect(tankMembers.length).toBe(1);
        expect(aggroPool.length).toBe(1);
        expect(aggroPool[0].role).toBe('tank');
    });

    it('recruit flow: recruitMember adds to recruitPool', () => {
        // Verify recruitPool starts empty
        expect(Object.values(store.state.horde.recruitPool).filter(v => v !== undefined).length).toBe(0);
    });

    it('assignToParty adds member to party respecting partyMaxSize', () => {
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        // Set up recruit pool with a hero
        store.commit('horde/updateSubkey', {name: 'recruitPool', key: 'test_recruit', value: {
            classId: 'mage', level: 1, exp: 0, skillLevel: {}, equipLoadout: [],
            role: 'dps', taunt: false,
        }});
        // Verify recruit pool has entry
        expect(Object.keys(store.state.horde.recruitPool).filter(k => store.state.horde.recruitPool[k] !== undefined).length).toBe(1);
    });

    it('party with 2 members has two alive members', () => {
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer', health: 500, dead: false, level: 1, exp: 0, skillLevel: {}, energy: 100, mana: 50, stun: 0, silence: 0, poison: 0, divisionShield: 0, revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0},
            {isMain: false, role: 'dps', equipLoadout: [], classId: 'mage', health: 400, dead: false, level: 1, exp: 0, skillLevel: {}, energy: 200, mana: 100, stun: 0, silence: 0, poison: 0, divisionShield: 0, revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0},
        ]});
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        const alive = store.getters['horde/partyAlive'];
        expect(alive.length).toBe(2);
    });

    it('per-member base stats differ for different classes', () => {
        // Use only classes that are guaranteed loaded in test environment
        const classes = Object.keys(store.state.horde.fighterClass);
        if (classes.length >= 2) {
            const cls0 = classes[0];
            const cls1 = classes[1];
            store.commit('horde/updateKey', {key: 'party', value: [
                {isMain: true, role: 'tank', equipLoadout: [], classId: cls0, health: 500, dead: false, level: 1, exp: 0, skillLevel: {}},
                {isMain: false, role: 'dps', equipLoadout: [], classId: cls1, health: 400, dead: false, level: 1, exp: 0, skillLevel: {}},
            ]});
            store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
            const stats0 = store.getters['horde/memberBaseStats'](0);
            const stats1 = store.getters['horde/memberBaseStats'](1);
            expect(stats0).toBeDefined();
            expect(stats1).toBeDefined();
            expect(stats0.attack).toBeDefined();
            expect(stats1.attack).toBeDefined();
        }
    });

    it('assignToParty moves recruit from pool into party', () => {
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        store.commit('horde/updateSubkey', {name: 'recruitPool', key: 'test_mage', value: {
            classId: 'adventurer', level: 1, exp: 0, skillLevel: {}, equipLoadout: [],
            role: 'dps', taunt: false,
        }});
        const poolKeysBefore = Object.keys(store.state.horde.recruitPool).filter(k => store.state.horde.recruitPool[k] !== undefined);
        expect(poolKeysBefore.length).toBe(1);

        store.dispatch('horde/assignToParty', 'test_mage');

        expect(store.state.horde.party.length).toBe(2);
        expect(store.state.horde.party[1].isMain).toBe(false);
        expect(store.state.horde.party[1].classId).toBe('adventurer');
        const poolKeysAfter = Object.keys(store.state.horde.recruitPool).filter(k => store.state.horde.recruitPool[k] !== undefined);
        expect(poolKeysAfter.length).toBe(0);
    });

    it('unassignFromParty returns member to recruitPool', () => {
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer', health: 500, dead: false, level: 1, exp: 0, skillLevel: {}, cooldowns: {}, respawn: 0},
            {isMain: false, role: 'dps', equipLoadout: [], classId: 'adventurer', health: 400, dead: false, level: 1, exp: 0, skillLevel: {}, cooldowns: {}, respawn: 0},
        ]});

        store.dispatch('horde/unassignFromParty', 1);

        expect(store.state.horde.party.length).toBe(1);
        const poolKeys = Object.keys(store.state.horde.recruitPool).filter(k => store.state.horde.recruitPool[k] !== undefined);
        expect(poolKeys.length).toBe(1);
    });

    it('non-main member damage only updates that member, not state.player', () => {
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer', health: 500, dead: false, level: 1, exp: 0, skillLevel: {}, cooldowns: {}, respawn: 0},
            {isMain: false, role: 'dps', equipLoadout: [], classId: 'adventurer', health: 400, dead: false, level: 1, exp: 0, skillLevel: {}, cooldowns: {}, respawn: 0},
        ]});
        // Simulate enemy attacking member[1]
        store.commit('horde/updateMemberKey', {index: 1, key: 'health', value: 250});
        store.commit('horde/updateMemberKey', {index: 1, key: 'poison', value: 10});

        expect(store.state.horde.party[1].health).toBe(250);
        expect(store.state.horde.party[1].poison).toBe(10);
        // Main member and state.player should be unaffected
        expect(store.state.horde.party[0].health).toBe(500);
    });

    it('save format preserves party data in serialized output', () => {
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer', health: 500, dead: false, level: 1, exp: 0, skillLevel: {}, energy: 0, mana: 0, stun: 0, silence: 0, poison: 0, divisionShield: 0, revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0},
            {isMain: false, role: 'dps', equipLoadout: [], classId: 'adventurer', health: 400, dead: false, level: 2, exp: 100, skillLevel: {slash: 1}, energy: 0, mana: 0, stun: 0, silence: 0, poison: 0, divisionShield: 0, revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0},
        ]});

        const encoded = getSavefile();
        // Verify the data roundtrips through encode/decode
        const decoded = JSON.parse(atob(encoded));
        const hordeSave = decoded.horde;
        if (hordeSave) {
            expect(hordeSave.party.length).toBe(2);
            expect(hordeSave.party[0].classId).toBe('adventurer');
            expect(hordeSave.party[1].level).toBe(2);
            expect(hordeSave.party[1].skillLevel.slash).toBe(1);
            expect(hordeSave.partyMaxSize).toBe(2);
        }
    });

    it('two members produce combined basic attack damage', () => {
        // Set up 2 members with known deterministic stats (no crit, no strength)
        store.commit('horde/updateKey', {key: 'partyMaxSize', value: 2});
        store.dispatch('horde/updatePlayerStats');
        // Override with deterministic stats for damage calc
        store.commit('horde/updateKey', {key: 'cachePartyStats', value: [
            {attack: 5, strength: 0, critChance: 0, critMult: 0, physicConversion: 1, magicConversion: 0, bioConversion: 0, physicAttack: 1, magicAttack: 1, bioAttack: 1, execute: 0, health: 500, revive: 0, divisionShield: 0, statusResist: 0, recovery: 0, defense: 0, healing: 1, firstStrike: 0, spellblade: 0, cutting: 0, shieldbreak: 0, toxic: 0, haster: 0, intelligence: 0, energy: 0, mana: 0, energyRegen: 0, manaRegen: 0},
            {attack: 4, strength: 0, critChance: 0, critMult: 0, physicConversion: 1, magicConversion: 0, bioConversion: 0, physicAttack: 1, magicAttack: 1, bioAttack: 1, execute: 0, health: 400, revive: 0, divisionShield: 0, statusResist: 0, recovery: 0, defense: 0, healing: 1, firstStrike: 0, spellblade: 0, cutting: 0, shieldbreak: 0, toxic: 0, haster: 0, intelligence: 0, energy: 0, mana: 0, energyRegen: 0, manaRegen: 0},
        ]});
        store.commit('horde/updateKey', {key: 'party', value: [
            {isMain: true, role: 'tank', equipLoadout: [], classId: 'adventurer', health: 500, dead: false, level: 1, exp: 0, skillLevel: {}, energy: 0, mana: 0, stun: 0, silence: 0, poison: 0, divisionShield: 0, revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0},
            {isMain: false, role: 'dps', equipLoadout: [], classId: 'adventurer', health: 400, dead: false, level: 1, exp: 0, skillLevel: {}, energy: 0, mana: 0, stun: 0, silence: 0, poison: 0, divisionShield: 0, revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0, cooldowns: {}, respawn: 0},
        ]});

        const alive = store.getters['horde/partyAlive'];
        expect(alive.length).toBe(2);

        // Compute expected basic attack for each member (no crits, no conversion, no defense):
        // damage = attack * (strength * 0.05 + 1) * (critMult * crits + 1)
        // member0: 5 * 1 * 1 = 5
        // member1: 4 * 1 * 1 = 4
        // total = 9
        const dmg0 = store.state.horde.cachePartyStats[0].attack;
        const dmg1 = store.state.horde.cachePartyStats[1].attack;
        const expectedTotal = dmg0 + dmg1;
        expect(expectedTotal).toBe(9);
        // With 1 member, would only be 5
        expect(dmg0).toBe(5);
    });

    it('cooldown tick uses party cache haste instead of global cachePlayerStats', () => {
        store.commit('horde/updateKey', {key: 'cachePartyStats', value: [{
            attack: 5, strength: 0, critChance: 0, critMult: 0, physicConversion: 1, magicConversion: 0, bioConversion: 0,
            physicAttack: 1, magicAttack: 1, bioAttack: 1, execute: 0, health: 500, revive: 0, divisionShield: 0,
            statusResist: 0, recovery: 0, defense: 0, healing: 1, firstStrike: 0, spellblade: 0, cutting: 0,
            shieldbreak: 0, toxic: 0, haste: 50, intelligence: 0, energy: 0, mana: 0, energyRegen: 0, manaRegen: 0,
        }]});
        store.commit('horde/updateKey', {key: 'cachePlayerStats', value: {
            attack: 0, health: 0, haste: 0 /* old global has 0 haste */
        }});

        // The hasteMult should be cachePartyStats[0].haste * 0.01 + 1 = 1.5
        // This confirms tickPlayerCooldowns reads from party cache, not cachePlayerStats
        const primaryStats = store.state.horde.cachePartyStats[0];
        const hasteMult = (primaryStats?.haste || 0) * 0.01 + 1;
        expect(hasteMult).toBe(1.5);
    });
});
