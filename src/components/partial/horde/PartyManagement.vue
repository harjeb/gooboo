<template>
    <v-card class="default-card fill-height" v-if="canSeeParty">
        <v-card-title class="pa-2 justify-center">
            {{ $vuetify.lang.t('$vuetify.gooboo.party') }}
            <span class="ml-2 caption">({{ party.length }}/{{ partyMaxSize }})</span>
        </v-card-title>
        <v-card-text class="pa-2">
            <!-- Party slots -->
            <div v-for="(member, index) in partySlots" :key="'slot-' + index" class="mb-2">
                <v-card outlined :color="member ? 'primary' : 'grey'" class="pa-2">
                    <v-row no-gutters align="center">
                        <v-col cols="1">
                            <v-icon small>{{ index === 0 ? 'mdi-star' : 'mdi-shield-account' }}</v-icon>
                        </v-col>
                        <v-col cols="5">
                            <div v-if="member" class="body-2">
                                <v-icon small class="mr-1">{{ classIcon(member.classId) }}</v-icon>
                                {{ className(member.classId) }}
                                <span class="caption grey--text"> Lv.{{ member.level }}</span>
                            </div>
                            <div v-else class="caption grey--text">
                                {{ index === 0 ? $vuetify.lang.t('$vuetify.gooboo.mainCharacter') : $vuetify.lang.t('$vuetify.gooboo.emptySlot') }}
                            </div>
                        </v-col>
                        <v-col cols="2">
                            <v-select v-if="member && !member.isMain" dense hide-details outlined
                                :value="member.role" :items="roles" class="caption"
                                @change="setRole(index, $event)"></v-select>
                            <v-chip v-else-if="member" x-small :color="roleColor(member.role)">{{ member.role }}</v-chip>
                        </v-col>
                        <v-col cols="2" class="text-center">
                            <v-checkbox v-if="member && !member.isMain" dense hide-details
                                :input-value="member.taunt" @change="toggleTaunt(index)"
                                class="mt-0 pt-0"></v-checkbox>
                            <v-icon v-else-if="member && member.taunt" x-small color="blue">mdi-shield</v-icon>
                        </v-col>
                        <v-col cols="2" class="text-right">
                            <v-btn v-if="member && !member.isMain" icon x-small color="error"
                                @click="benchMember(index)">
                                <v-icon>mdi-arrow-down-bold</v-icon>
                            </v-btn>
                        </v-col>
                    </v-row>
                    <!-- Per-member active skills (class mode) -->
                    <v-row v-if="member && subfeature === 1 && memberActives(index).length > 0" no-gutters class="mt-1">
                        <v-col cols="12">
                            <div class="d-flex flex-wrap">
                                <active v-for="name in memberActives(index)" :key="'ma-'+name"
                                    class="mr-1" :name="name" :member-index="index" show-autocast></active>
                            </div>
                        </v-col>
                    </v-row>
                </v-card>
            </div>

            <v-divider class="my-2"></v-divider>

            <!-- Recruit pool (benched heroes) -->
            <div class="caption mb-1">{{ $vuetify.lang.t('$vuetify.gooboo.benched') }} ({{ poolList.length }})</div>
            <div v-for="(member, key) in recruitPool" :key="'pool-' + key" class="mb-1">
                <v-card outlined class="pa-1">
                    <v-row no-gutters align="center">
                        <v-col cols="1">
                            <v-icon x-small>{{ classIcon(member.classId) }}</v-icon>
                        </v-col>
                        <v-col cols="6">
                            <span class="caption">{{ className(member.classId) }} Lv.{{ member.level }}</span>
                        </v-col>
                        <v-col cols="5" class="text-right">
                            <v-btn v-if="party.length < partyMaxSize" icon x-small color="success"
                                @click="assignMember(key)">
                                <v-icon>mdi-arrow-up-bold</v-icon>
                            </v-btn>
                            <v-btn icon x-small color="error" @click="dismissMember(key)">
                                <v-icon>mdi-close</v-icon>
                            </v-btn>
                        </v-col>
                    </v-row>
                </v-card>
            </div>

            <!-- Recruit button -->
            <v-btn v-if="canRecruit" block small color="primary" class="mt-2" @click="openRecruitDialog">
                <v-icon left>mdi-account-plus</v-icon>
                {{ $vuetify.lang.t('$vuetify.gooboo.recruit') }}
            </v-btn>
        </v-card-text>

        <!-- Recruit dialog -->
        <v-dialog v-model="dialog" max-width="500">
            <v-card class="default-card">
                <v-card-title class="pa-2 justify-center">
                    {{ $vuetify.lang.t('$vuetify.gooboo.recruitHero') }}
                </v-card-title>
                <v-card-text class="pa-2">
                    <div v-for="cls in availableClasses" :key="cls.name" class="mb-2">
                        <v-card outlined class="pa-2" @click="selectedRecruit = cls.name"
                            :color="selectedRecruit === cls.name ? 'primary' : ''">
                            <v-row no-gutters align="center">
                                <v-col cols="2">
                                    <v-icon>{{ cls.icon }}</v-icon>
                                </v-col>
                                <v-col cols="7">
                                    <span class="body-2">{{ $vuetify.lang.t('$vuetify.horde.classes.' + cls.name + '.name') }}</span>
                                </v-col>
                                <v-col cols="3" class="text-right">
                                    <price-tag currency="horde_blood" :amount="recruitCost(cls.name)"></price-tag>
                                </v-col>
                            </v-row>
                        </v-card>
                    </div>
                </v-card-text>
                <v-card-actions>
                    <v-btn color="success" :disabled="!selectedRecruit || !canAfford(selectedRecruit)"
                        @click="doRecruit">
                        {{ $vuetify.lang.t('$vuetify.gooboo.confirm') }}
                    </v-btn>
                    <v-spacer></v-spacer>
                    <v-btn color="error" @click="dialog = false">
                        {{ $vuetify.lang.t('$vuetify.gooboo.cancel') }}
                    </v-btn>
                </v-card-actions>
            </v-card>
        </v-dialog>
    </v-card>
</template>

<script>
import { mapState } from 'vuex';
import Active from './Active.vue';

export default {
    name: 'PartyManagement',
    components: { Active },
    data() {
        return {
            dialog: false,
            selectedRecruit: null,
            roles: ['tank', 'dps', 'support'],
        };
    },
    computed: {
        ...mapState({
            party: state => state.horde.party,
            partyMaxSize: state => state.horde.partyMaxSize,
            recruitPool: state => state.horde.recruitPool,
            subfeature: state => state.system.features.horde.currentSubfeature,
        }),
        canSeeParty() {
            return this.$store.state.unlock.hordeParty && this.$store.state.unlock.hordeParty.see;
        },
        canRecruit() {
            return this.subfeature === 1;
        },
        partySlots() {
            const slots = new Array(this.partyMaxSize).fill(null);
            for (let i = 0; i < this.party.length; i++) {
                slots[i] = this.party[i];
            }
            return slots;
        },
        poolList() {
            return Object.entries(this.recruitPool).filter(([, v]) => v !== undefined);
        },
        availableClasses() {
            const classes = this.$store.state.horde.fighterClass;
            const unlocked = {};
            for (const [key, elem] of Object.entries(classes)) {
                if (elem.unlock === null || this.$store.state.unlock[elem.unlock]?.see) {
                    unlocked[key] = elem;
                }
            }
            return Object.entries(unlocked).map(([name, elem]) => ({...elem, name}));
        },
    },
    methods: {
        classIcon(classId) {
            return this.$store.state.horde.fighterClass[classId]?.icon || 'mdi-help';
        },
        className(classId) {
            const key = '$vuetify.horde.classes.' + classId + '.name';
            return this.$vuetify.lang.t(key);
        },
        roleColor(role) {
            return {tank: 'blue', dps: 'red', support: 'green'}[role] || 'grey';
        },
        recruitCost(classId) {
            const existingInPool = Object.values(this.recruitPool).filter(r => r && r.classId === classId).length;
            const existingInParty = this.party.filter(m => m.classId === classId).length;
            return 100 * Math.pow(2, existingInPool + existingInParty);
        },
        canAfford(classId) {
            if (!classId) return false;
            return this.$store.getters['currency/value']('horde_blood') >= this.recruitCost(classId);
        },
        openRecruitDialog() {
            this.selectedRecruit = null;
            this.dialog = true;
        },
        doRecruit() {
            if (this.selectedRecruit) {
                this.$store.dispatch('horde/recruitMember', this.selectedRecruit);
                this.dialog = false;
            }
        },
        assignMember(key) {
            this.$store.dispatch('horde/assignToParty', key);
        },
        benchMember(index) {
            this.$store.dispatch('horde/unassignFromParty', index);
        },
        dismissMember(key) {
            this.$store.commit('horde/updateSubkey', {name: 'recruitPool', key, value: undefined});
        },
        setRole(index, role) {
            this.$store.commit('horde/updateMemberKey', {index, key: 'role', value: role});
        },
        toggleTaunt(index) {
            const member = this.party[index];
            if (member) {
                this.$store.commit('horde/updateMemberKey', {index, key: 'taunt', value: !member.taunt});
            }
        },
        memberActives(index) {
            const member = this.party[index];
            if (!member || this.subfeature !== 1) return [];
            const classId = member.classId;
            const classObj = this.$store.state.horde.fighterClass[classId];
            if (!classObj) return [];
            const memberSkillLevel = member.skillLevel || {};
            return Object.keys(classObj.skills).filter(name => {
                const skill = classObj.skills[name];
                return skill.type === 'active' && (memberSkillLevel[name] || 0) > 0;
            }).map(name => 'skill_' + name);
        },
    },
};
</script>

<style scoped>
.default-card {
    background: var(--v-background-darken-1);
}
</style>
