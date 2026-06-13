# Gooboo 组队系统（Party System）集成设计文档

> 目标：在现有战斗系统（Horde System）的基础上，新增「招募英雄 + 3 人小队」玩法。除主角外，玩家可额外招募 2 名角色组成 3 人小队共同挑战敌人。
>
> 已确定的核心设计方向（**方案 C：两种模式都能组队**）：
> - **`subfeature` 仍是二选一，且决定整支队伍的成员类型，队内不混搭**：
>   - 选**装备模式（`subfeature:0`）** → 主角 + 2 名队友全部是「装备载体」，统一产骨头/怪兽肢体、共用神秘碎片。
>   - 选**职业模式（`subfeature:1`）** → 主角 + 2 名队友全部是职业实例，统一产血液、各自有能量/法力。
> - **统一成员抽象**：无论哪种类型，成员属性都用「全队共享层（全局乘区）+ 成员独立层（本地折算）」统一计算。
>   - 装备成员独立层 = 其 loadout 中所有装备的 stats 折算。
>   - 职业成员独立层 = 职业基础属性 + 技能点折算。
> - **减员继续（Attrition）**：单个队员阵亡进入复活倒计时，其余队员继续战斗；**全员阵亡**才算战斗失败。
>
> **装备共享规则（已定）**：普通装备可被多个队友同时装备（属性各自独立计算）；带 `cap`（数量上限）的稀有/传奇装备按 `cap` 总量在全队间分配。
>
> 本文档为「先文档、后编码」流程的设计稿，等待审阅确认。

---

## 目录
1. [现有架构约束分析](#1-现有架构约束分析)
2. [核心难点与解决方案：全局乘区](#2-核心难点与解决方案全局乘区)
3. [目标数据结构设计](#3-目标数据结构设计)
4. [战斗循环重构方案](#4-战斗循环重构方案)
5. [新机制设计：仇恨、减员、复活](#5-新机制设计仇恨减员复活)
6. [招募系统设计](#6-招募系统设计)
7. [挂机模拟器适配方案](#7-挂机模拟器适配方案)
8. [存档迁移与兼容策略](#8-存档迁移与兼容策略)
9. [分阶段实施计划](#9-分阶段实施计划)
10. [风险评估与回归测试清单](#10-风险评估与回归测试清单)

---

## 1. 现有架构约束分析

集成组队系统前，必须认清现有战斗系统是**围绕单个 `player` 对象硬编码**的。关键约束如下：

| 约束点 | 代码位置 | 说明 |
|--------|----------|------|
| 单体玩家状态 | `src/store/horde.js:52` (`player: {}`) | 玩家血量、能量、buff、冷却全挂在单对象上 |
| 单体属性缓存 | `src/store/horde.js:78` (`cachePlayerStats`) | 战斗时读取的属性快照，单对象 |
| 单体攻击结算 | `src/js/modules/horde.js:351-544` | "PLAYER ATTACK" 整块直接读写 `store.state.horde.player` |
| 单体冷却推进 | `src/js/modules/horde.js:113-142` (`tickPlayerCooldowns`) | 按单玩家推进装备/技能冷却 |
| 单体自动施法 | `src/js/modules/horde.js:547-600` | autocast 队列基于单玩家 |
| 单体死亡逻辑 | `src/js/modules/horde.js:36-76` (`playerDie`) | 死亡即触发复活计时/重置 |
| 挂机模拟稳态 | `src/js/modules/horde.js:256-288` | 依赖「单玩家 vs 单敌人」稳态假设批量折算 |

**结论**：集成的本质是把 `player`（单对象）重构为 `party`（成员数组），并把单体攻击逻辑抽成可对每个成员复用的纯函数。敌人保持单体不变，改动面最小。

---

## 2. 核心难点与解决方案：全局乘区 + 双成员类型

### 2.0 方案 C 的可行前提：队内不混搭
方案 C 的关键不是「一场战斗里同时存在装备成员与职业成员」，而是：

> **当前 `subfeature` 决定整支队伍所有成员的类型**。选装备模式则全队皆为装备载体；选职业模式则全队皆为职业实例。

如此一来，货币与资源体系（骨头/怪兽肢体/神秘碎片 ↔ 血液/能量/法力）在每个 subfeature 下完全统一，不存在跨体系冲突。转生切换 subfeature 时，整支队伍随之切换形态。

### 2.1 难点
玩家属性最终由**全局乘区系统**算出（`src/store/horde.js:1982-1984`）：

```js
for (const [name, elem] of Object.entries(cache)) {
    cacheObj[name] = (...) ? 0 :
        rootGetters['mult/get'](elem.name, elem.base, elem.mult, elem.bonus);
}
```

其中 `mult/get('hordeAttack', ...)` 读取的是**全局单例乘区**（来自升级、卡片、圣物、传家宝、神塔等）。
如果 3 名英雄各自的技能加点都写进同一个全局 `hordeAttack`，他们的属性会**互相污染**，无法独立。

### 2.2 解决方案（不重构全局乘区系统）
将属性来源拆为「**全队共享层**」与「**成员独立层**」：

- **全队共享层（全局乘区）**：升级、卡片、圣物、传家宝、神塔、突袭层数等 → 所有成员共享同一份全局 `mult/get` 结果。
- **成员独立层（本地折算）**：按成员类型不同而来源不同，作为本地 `base` / `mult` / `bonus` 传入：
  - **装备成员**：其 loadout 中所有已装备装备的 `stats(lvl)` 折算 + 该成员的临时 buff。
  - **职业成员**：职业基础属性 + 该成员的技能点 stat 加成 + 该成员的临时 buff。

最终每名成员的属性缓存公式（两种类型统一）：

```text
cachePartyStats[i] = mult/get(
    name,
    base  = 成员独立基础[i]（装备stats 或 职业基础+技能加点，本地折算）,
    mult  = 成员buff乘区[i],
    bonus = 成员bonus[i]
)
```

> 关键点：**成员的技能 `stat` 类加点不再通过 `system/applyEffect` 写入全局乘区**，而是像现有 buff 处理（`src/store/horde.js:1969-1979`）那样，在 `updateMemberCache` 内部本地累加进该成员的 `cache[name].base/mult`。
>
> 这样既保证「3 名英雄属性各自独立」，又复用了现有全部全局成长，**无需改动 `mult` store**。

### 2.3 主动/被动技能效果
- 战斗中的**主动技能效果**（伤害、治疗、控制等，见 `src/js/modules/horde.js:366-433`）本就是即时结算，天然支持按成员独立调用。
- **被动 tag 效果**（如 `hordeEnergyOnCrit` 等）目前走全局 `tag/values`。组队阶段建议：主角的被动仍走全局，招募英雄的被动只影响其自身（在 `runMemberAttack` 内本地读取该成员的被动表）。

---

## 3. 目标数据结构设计

### 3.1 Store State 新增字段（`src/store/horde.js`）
```js
// 保留 player 字段用于旧存档迁移识别，迁移后弃用
party: [
    // slot 0 = 主角；slot 1, 2 = 招募队友
    // 注：成员类型由当前 subfeature 统一决定，队内不混搭
    {
        isMain: true,            // 是否主角（主角不可解雇）
        role: 'tank',            // 角色定位：tank / dps / support（影响仇恨）
        taunt: false,            // 是否嘲讽位

        // 【装备成员】subfeature:0 时使用 —— 每人一套独立装备配置
        equipLoadout: [],        // 该成员装备的装备名列表（复用 loadout.content 结构）

        // 【职业成员】subfeature:1 时使用 —— 绑定职业实例
        classId: 'adventurer',   // 绑定的职业
        level: 1,                // 该成员独立等级
        exp: 0,                  // 该成员独立经验
        skillLevel: {},          // 该成员独立技能点分配

        // 运行时战斗状态（原 player 对象字段全部下沉到这里）
        health: 0, energy: 0, mana: 0,
        stun: 0, silence: 0, poison: 0, divisionShield: 0,
        revive: 0, hits: 0, spells: 0, nocrit: 0, forcecrit: 0,
        cooldowns: {},           // 成员专属技能冷却
        buff: {},                // 成员专属 buff（原 playerBuff 下沉）
        respawn: 0,              // 成员专属复活倒计时（减员机制核心）
        dead: false,
    },
    // ...
],
cachePartyStats: [],             // 替代 cachePlayerStats，按 index 对应
partyMaxSize: 1,                 // 当前可上场人数（随解锁/招募提升，最大 3）
recruitPool: {},                 // 已招募但未上场的英雄池
```

### 3.2 Mutation 新增/改造
```js
updateMemberKey(state, { index, key, value }) {
    Vue.set(state.party[index], key, value);
}
updateMemberSubkey(state, { index, name, key, value }) {
    Vue.set(state.party[index][name], key, value);
}
```
- `updatePlayerKey`（`src/store/horde.js:475-477`）保留为 `updateMemberKey(0, ...)` 的语法糖，降低改造风险。

### 3.3 Getter 改造
- `playerBaseStats`（`src/store/horde.js:107-120`）改为 `memberBaseStats(index)`，按当前 subfeature 区分：
  - 装备模式：返回固定基础值（`attack:5, health:500`），与现有主角一致。
  - 职业模式：根据 `party[index].classId` 返回职业 `baseStats`。
- 新增 `memberLocalStats(index)` getter：计算成员独立层（装备成员遍历 `equipLoadout` 累加装备 stats；职业成员累加技能点 stat 加成）。
- 新增 `partyAlive` getter：返回当前存活成员列表。
- 新增 `aggregatePartyStats` getter（供模拟器用）：返回全队总攻击、总有效血量。

---

## 4. 战斗循环重构方案

### 4.1 抽离玩家攻击为纯函数
将 `src/js/modules/horde.js:351-544` 的 "PLAYER ATTACK" 整块封装：

```js
// 返回该成员本 tick 对敌人造成的伤害与施加的状态
function runMemberAttack(memberIndex, enemyStats, simulation, subfeature) {
    const member = store.state.horde.party[memberIndex];
    const memberStats = store.state.horde.cachePartyStats[memberIndex];
    if (member.dead || member.respawn > 0) return 0;   // 阵亡/复活中跳过
    // ...原逻辑：把所有 store.state.horde.player → member
    //          把 playerStats → memberStats
    //          把 updatePlayerKey → updateMemberKey(memberIndex, ...)
}
```

### 4.2 tick 主循环改造
在敌人存在的分支（`src/js/modules/horde.js:303` 起）中：

```js
// 旧：单个玩家攻击
// 新：遍历存活成员依次攻击同一个敌人
let totalDamage = 0;
store.state.horde.party.forEach((m, i) => {
    if (!m.dead && m.respawn <= 0) {
        totalDamage += runMemberAttack(i, enemyStats, simulation, subfeature);
    }
});
enemyHealth = Math.max(0, enemyHealth - totalDamage);
```

### 4.3 冷却与自动施法
- `tickPlayerCooldowns`（`src/js/modules/horde.js:113-142`）→ `tickMemberCooldowns(memberIndex, seconds)`，在 tick 末尾对每个成员循环调用。
- autocast（`src/js/modules/horde.js:547-600`）→ 每个成员维护自己的 `autocast` 列表与 `chosenActive`。

### 4.4 改造原则
> **先单人跑通**：阶段 2 完成后，让 `party` 仅含 1 名成员，验证产出、伤害、掉落与改造前**完全一致**，再开放多人。这是控制重构风险的关键纪律。

---

## 5. 新机制设计：仇恨、减员、复活

### 5.1 敌人攻击目标选择（Aggro）
敌人本 tick 的攻击（`src/js/modules/horde.js:677-780`）需要决定攻击哪名成员：

```text
目标优先级：
1. 存活且 taunt = true 的成员（嘲讽位）
2. 若无嘲讽，按 role 权重：tank > dps > support
3. 同权重内可随机或固定打 slot 0
```
- 坦克位复用现有 `defense`、`divisionShield`、`hordeBioTaken` 等抗性属性。
- AOE 敌人技能（可选扩展）：对全体成员结算伤害。

### 5.2 减员继续（Attrition）
改造死亡判定（原 `src/js/modules/horde.js:788-798`）：

```text
当某成员血量 <= execute 阈值：
  - 该成员 dead = true，设置 member.respawn = 复活时间
  - 不触发全队 playerDie()
  - 其余成员继续战斗

当 party 中所有成员 dead：
  - 触发 playerDie()（复用现有逻辑 src/js/modules/horde.js:36-76）
  - 进入全队复活流程 / Boss 战重置
```

### 5.3 成员复活
- 战斗中：`member.respawn` 倒计时归零后，该成员以一定比例血量复活重新参战（可设计为支援职业的技能可加速队友复活）。
- 全队复活：沿用现有 `resetStats`（`src/store/horde.js:1349-1372`）逻辑，对每个成员执行恢复。

### 5.4 Boss 狂暴兼容
现有狂暴机制（`src/js/modules/horde.js:827-835`）针对敌人，无需改动；3 人小队同样受狂暴时间压力，平衡性天然成立。

---

## 6. 招募系统设计

### 6.1 解锁
- 新增 `hordePartySystem` 解锁，挂到解锁数组 `src/js/modules/horde.js:909-923`，跟随主线 Zone 进度开放。
- 上场人数 `partyMaxSize` 分阶段解锁：1 → 2 → 3。该上限**两种 subfeature 共享**（装备/职业模式都可组同样人数的队）。

### 6.2 招募来源与成本
| 方案 | 说明 |
|------|------|
| 复用 `blood`（血液） | 职业模式既有货币，直接作为招募/升级消耗，无需新增货币 |
| 新增「招募令」货币 | 由区域 Boss / 突袭 Boss 掉落，更具仪式感（开发量略大） |
- 推荐先用 `blood` 实现 MVP，后续再视平衡引入专属货币。

### 6.3 两种成员类型的招募与配置
招募出的队友在**上场时**会根据当前 subfeature 采用对应形态：

- **职业成员（subfeature:1）**：招募 = 创建一个 `{ classId, level: 1, skillLevel: {} }` 实例。
  - 同一职业可否招募多个：建议**每职业唯一**，强制阵容多样性（与「猴子丛林物免/魔免」等区域机制呼应）。
- **装备成员（subfeature:0）**：队友不绑职业，而是绑定一套独立的装备 `equipLoadout`（复用 loadout 系统 `src/store/horde.js:1892`）。
  - 装备库 `state.items` 仍为全局共享；每个装备成员从中选装自己的一套。
  - 装备槽上限复用 `hordeMaxEquipment`（按成员计算）。
  - **共享/独占规则（已定）**：
    - **普通装备（无 `cap`）**：可被多个成员同时装备，每个成员按各自独立层计算属性（同一 `level` / `masteryLevel`）。
    - **带 `cap` 的稀有/传奇装备**：全队同时装备的总份数 ≤ 该装备的 `cap`（例如 `guardianAngel` cap=5，全队最多共装 5 份，可集中于一人或分散）。
    - **校验点**：装备/切换 loadout 时需统计全队已装该装备的总份数，超过 `cap` 则拒绝装备。

### 6.4 UI 组件（新增）
- `PartyManagement.vue`：队伍编成界面（上场/替换/解雇）。根据当前 subfeature 切换为「每成员装备配置」或「每成员技能树」视图。
- 职业成员：复用 `SkillTree.vue`、`SkillButton.vue`，传入 `memberIndex` 参数。
- 装备成员：复用 `EquipList.vue`、`EquipLoadout.vue`，传入 `memberIndex` 参数。

---

## 7. 挂机模拟器适配方案

现有高性能模拟器（`src/js/modules/horde.js:256-288`）依赖单人稳态。组队后改造思路：

1. **稳态判定不变**：仍以「死亡次数 + 击杀数」触发稳态（死亡判定改为全队团灭次数）。
2. **聚合实体**：稳态时把队伍视为一个聚合实体：
   - 队伍总 DPS = Σ 各成员平均每秒伤害。
   - 队伍总承伤能力 = 综合有效血量（含减员/复活节奏）。
3. **批量折算**：用聚合的「单周期平均时耗」一次性折算离线产出（骨头、血液、肢体、装备掉落），保持现有近零 CPU 开销的优势。

> 该阶段优先级最低：可先让组队在前台实时战斗中正确运行，模拟器暂时退化为「按 slot 0 估算」，后续再做精确聚合。

---

## 8. 存档迁移与兼容策略

存档读写位于 `src/js/modules/horde.js:1391-1397` 附近的字段列表。

### 8.1 读取迁移（向后兼容）
```text
load 时：
  if (data.party === undefined && data.player !== undefined) {
      // 旧存档：把单人 player 包装为 party[0]（isMain:true）
      // 旧存档不区分类型，仅迁移运行时战斗状态字段；
      // 装备/职业的绑定信息从现有全局状态（items.equipped / selectedClass）重建。
      state.party = [ migrateLegacyPlayer(data.player) ];
      state.partyMaxSize = 1;
  } else {
      state.party = data.party;
  }
```
- 迁移后，主角在**装备模式**下的 `equipLoadout` 由现有已装备装备（`items` 中 `equipped:true`）重建；在**职业模式**下的 `classId` 取现有 `selectedClass`。

### 8.2 写入
- 在存档导出字段列表（`src/js/modules/horde.js:1391-1397`）中新增 `party`、`partyMaxSize`、`recruitPool`。
- 保留 `player` 字段一段过渡期（写空或同步 `party[0]`），便于回滚。
- `recruitPool` 内职业成员从 `skillLevel` 重建、装备成员从 `equipLoadout`（装备名列表）重建，体积小。

### 8.3 兼容原则
- **老存档读取后必须与改造前表现完全一致**（单人 = party[0]）。
- 迁移逻辑加单元测试覆盖（见第 10 节）。

---

## 9. 分阶段实施计划

| 阶段 | 内容 | 风险 | 验收标准 |
|------|------|------|----------|
| **阶段 1** | 状态层重构：引入 `party` / `cachePartyStats`；存档迁移 | 中（触及存档） | 旧存档无损加载，单人逻辑与原版等价 |
| **阶段 2** | 抽离 `runMemberAttack`，主循环改 forEach（先单人，两种 subfeature 都验证） | 高（触及核心循环） | 装备/职业两种模式的单人产出/伤害/掉落与改造前逐项一致 |
| **阶段 3** | 招募系统 + 队伍管理 UI + slot1/2 开放（装备/职业两套配置视图） | 中 | 两种模式都可招募、上场、独立配装/升级 |
| **阶段 4** | 仇恨 / 减员 / 成员复活机制 | 中 | 单体阵亡可继续战斗，全员阵亡才团灭 |
| **阶段 5** | 挂机模拟器聚合折算 | 低 | 离线收益与实时战斗收益误差在可接受范围 |

---

## 10. 风险评估与回归测试清单

### 10.1 主要风险
- **存档格式变更**：必须保证旧存档迁移无损，建议迁移前自动备份。
- **核心循环重构**：`runMemberAttack` 抽离过程中容易引入「读写引用错位」（例如漏改某处 `store.state.horde.player`）。
- **全局乘区污染**：务必确认成员技能 `stat` 加点 / 装备 stats 走本地折算，不写全局 `mult`。
- **装备共享/独占**（方案 C 特有）：装备模式下多成员共享同一装备库，需明确 `cap` 类装备的分配规则，避免超额装备或掉落计数错乱。
- **双模式一致性**：`runMemberAttack` 需同时兼容装备成员（无能量/法力）与职业成员（有能量/法力），避免一方逻辑破坏另一方。
- **平衡性**：3 人小队会显著提升 DPS 与生存，需要重新评估 Zone / Boss / 神塔难度曲线。

### 10.2 回归测试清单（建议补充到 `test/`）
- [ ] 旧存档（仅含 `player`）加载后自动迁移为 `party[0]`，属性一致。
- [ ] 单人 `party` 的伤害结算结果与改造前完全相同（装备模式与职业模式各做一次快照对比）。
- [ ] 多人 `party` 总伤害 = 各成员伤害之和（两种模式均验证）。
- [ ] 装备模式下多成员共享装备库，`cap` 类装备不超额分配。
- [ ] 转生切换 subfeature 后，整支队伍正确切换为对应形态（装备载体 ↔ 职业实例）。
- [ ] 单成员阵亡后其余成员继续输出，敌人血量正常下降。
- [ ] 全员阵亡正确触发 `playerDie()` 与复活/重置流程。
- [ ] 嘲讽位正确吸引敌人攻击。
- [ ] 转生（Prestige，`src/store/horde.js:1659`）正确重置 `party`、`recruitPool`。
- [ ] 挂机离线折算在组队下不崩溃且收益合理。

---

*设计文档编写于：2026年6月13日 — 待审阅确认后进入编码阶段（阶段 1）。*
