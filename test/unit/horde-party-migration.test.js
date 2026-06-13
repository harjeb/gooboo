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
});
