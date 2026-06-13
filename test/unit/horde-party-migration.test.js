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
