# Gooboo 战斗系统（Horde System）核心架构设计说明书

本文档对 Gooboo 项目中战斗系统（又称部落战系统 / Horde System）的玩法架构、核心逻辑、数值公式、离线模拟及进阶终局系统进行完整的整理与说明。

---

## 目录
1. [双核心玩法模式（Dual Subfeatures）](#1-双核心玩法模式dual-subfeatures)
2. [核心战斗机制与伤害计算（Combat Logic & Formula）](#2-核心战斗机制与伤害计算combat-logic--formula)
3. [离线挂机的高性能模拟器（Progressive Idle Simulation）](#3-离线挂机的高性能模拟器progressive-idle-simulation)
4. [关卡区域与首领挑战（Areas & Bosses）](#4-关卡区域与首领挑战areas--bosses)
5. [进阶与终局内容（End-game Systems）](#5-进阶与终局内容end-game-systems)

---

## 1. 双核心玩法模式（Dual Subfeatures）
Gooboo 的战斗系统采用“双子系统设计”。玩家在每一次转生重置进度时，可以自由选择激活以下两种模式之一作为其主要推关手段。这两大子系统的核心数据结构和界面组件是独立且并行的。

### A. 装备模式 (Horde Mode / Equipment, `subfeature: 0`)
* **机制说明**：主角没有职业和技能树，其在战斗中能够释放的技能和效果完全由**当前穿戴的装备**（Equipment）决定。
* **技能来源**：每件装备都附带一个被动属性（如增加攻击力/生命值）和一个可在战斗中自动或手动施放的主动效果。
* **消耗资源**：某些极其强大的主动技能需要消耗 **神秘碎片**（Mystical Shards）。
* **核心产出**：
  * **骨头 (Bone)**：最基础货币，用于装备的等级提升与普通升级。
  * **怪兽肢体 (Monster Part)**：在推图达到 Zone 15+ 之后解锁的进阶货币，用于购买“皇家升级”（Royal Upgrades）。
  * **随机装备 (Items)**：战胜敌人后概率掉落（掉率由 `hordeEquipmentChance` 决定）。
* **核心文件**：
  * `@/gooboo/src/js/modules/horde/equipment.js` (装备数据库)
  * `@/gooboo/src/components/partial/horde/EquipList.vue` (装备界面)

### B. 职业模式 (Fighter Class Mode, `subfeature: 1`)
* **机制说明**：玩家可以选择不同的**职业/职阶**（Fighter Class），包括冒险者 (Adventurer)、骑士 (Knight)、法师 (Mage)、刺客 (Assassin)、弓箭手 (Archer)、萨满 (Shaman)、海盗 (Pirate) 等。
* **角色成长**：通过击杀怪物获得职业经验值（Exp）并升级角色。每次升级可获得**技能点 (Skill Points)**。
* **技能树系统**：每个职业拥有独立的技能树，包含主动技能 (`active`)、被动特效 (`passive`) 和基础属性加点 (`stat`)。
* **饰品系统 (Trinkets)**：在此模式中，玩家可以额外穿戴饰品，饰品能消耗能量或法力，赋予独特的挂机效果或被动加成。
* **双资源条 (Mana & Energy)**：该模式引入了能量值 (Energy) 与法力值 (Mana) 及其自然回复（Regen），许多技能需要消耗双资源。
* **核心产出**：
  * **血液 (Blood)**：职业专属货币，用于提升职业特性的被动树或职业升级。
* **核心文件**：
  * 职业定义文件夹：`@/gooboo/src/js/modules/horde/fighterClass/`
  * 技能树界面：`@/gooboo/src/components/partial/horde/SkillTree.vue`

---

## 2. 核心战斗机制与伤害计算（Combat Logic & Formula）

### 2.1 核心战斗属性（Combat Stats）
所有战斗属性均通过 Vuex Store 注册并经过多重乘区（卡片、升级、圣物、传家宝等）动态计算：
* `attack` & `health`：基础攻击力与血量。
* `strength` & `intelligence`：力量（按系数加成物理伤害）与智力（加成法术和治疗效果）。
* `haste`：急速，减少装备和技能的主动冷却时间 (Cooldown Left)。
* `statusResist`：状态抗性，成比例减少被敌人眩晕 (`stun`) 或沉默 (`silence`) 的持续时间。
* `divisionShield`：分级盾（类似于神圣护盾）。当玩家受到单次致死的大额伤害时，该盾能将最终伤害直接稀释为 `damage / (shield + 1)` 并扣除 1 层。
* `execute`：斩杀阈值。当敌人生命值百分比低于此阈值时，直接斩杀秒杀。

### 2.2 伤害类型（Damage Types）
游戏包含三种独立的伤害类型：
1. **物理（Physic）**
2. **魔法（Magic）**
3. **生物（Bio）**

主角的普通攻击伤害根据其当前的类型转换率（`physicConversion`, `magicConversion`, `bioConversion`）按比例分配到这三种类型。

### 2.3 伤害结算公式（Damage Calculations）
核心战斗循环位于 `@/gooboo/src/js/modules/horde.js` 中。

1. **玩家普通攻击基础伤害 ($baseDamage$)**：
   $$baseDamage = attack \times (Strength \times 0.05 + 1) \times (CritMult \times crits + 1)$$
   *注：`crits` 为暴击层数。如果玩家的暴击率（`critChance`）超过 100%，则通过溢出部分概率获得多重暴击。*

2. **单类型最终伤害结算**：
   对于物理、魔法、生物三种类型进行循环累加：
   $$damage_{type} = baseDamage \times Conversion_{type}$$
   $$getDamage(damage, type) = damage_{type} \times Attacker[type + 'Attack'] \times Defender[type + 'Taken']$$

3. **扣除防御力**：
   $$damage_{raw} = \sum getDamage(damage, type) - Defender.defense \times Defender.maxHealth$$
   $$damage_{final} = \max(0, damage_{raw})$$

4. **分级盾稀释（若存在护盾）**：
   $$damage_{received} = \frac{damage_{final}}{Defender.divisionShield + 1}$$
   命中后，防御方的 `divisionShield` 扣减 1 层（若玩家具备 `shieldbreak` 属性，可扣除更多）。

### 2.4 主动技能自动施法机制（Autocast）
为了提供极致的自动化挂机体验，游戏实现了一个高度智能的自动施法队列：
* 主动技能或装备可以被配置在 `autocast` 列表中。
* 系统在 tick 循环中会自动进行条件评估，在确保安全的前提下才会施放：
  * **资源安全线**：施放需要消耗资源的技能时，系统会确保玩家当前生命、能量或法力占比在 **50% 以上**。
  * **情境触发条件**：
    * 治疗效果（`heal`）只有在玩家损失的血量大于等于该治疗量时才会自动施放。
    * 控制效果（`stun` / `silence`）只有在敌人当前未处于被控制状态时才会施放。
    * 解控效果（`removeStun`）只有在玩家自身处于被控制状态时才会立即施放。

### 2.5 狂暴机制（Rampage / Enrage）
为了防止战斗无限拖延，防止玩家利用无限眩晕/沉默流无伤“刮骨”高等级敌人，游戏设立了狂暴时间锁：
* **普通小怪狂暴时间**：10 秒（`HORDE_RAMPAGE_ENEMY_TIME`）
* **首领/Boss 狂暴时间**：30 秒（`HORDE_RAMPAGE_BOSS_TIME`）
* 超过狂暴时间后，敌人的攻击力（`attack`）将随着战斗时间指数级暴增，并且其眩晕/控制抗性（`statusResist`）也会迅速爬升，直至一击必杀玩家。

---

## 3. 离线挂机的高性能模拟器（Progressive Idle Simulation）
为了避免网页或客户端在极速、长时间离线挂机时频繁进行一秒一秒的具体战斗结算导致系统卡死崩溃，Gooboo 实现了极其巧妙的 **渐进式挂机模拟机制**：

1. **样本采集**：
   在某一特定关卡，当玩家在真实时间下推图挂机，且在该关卡满足以下条件之一时：
   * 经历了 **至少 2 次玩家死亡**，并且累计 **击杀了 100 只怪物**；
   * 或者，累计 **经历了 10 次玩家死亡**。
2. **效率判定**：
   系统判定在此关卡，玩家的战力与怪物的强度已经达到一个可以通过统计学预测的平稳区间。系统会暂停具体的战斗模拟。
3. **周期代算**：
   计算出该关卡玩家单次复活、跑图、寻敌和击杀的总平均时耗。
4. **批量兑换**：
   当发生离线挂机、多倍加速或剩余海量时间结算时，游戏通过公式一次性将海量时间直接批量折算为对应比例的产出：骨头、血液、怪兽肢体、累积伤害、装备及圣物掉落，这既保证了数值产出的 **绝对精确性**，又实现了 **近乎零的 CPU 计算开销**。

---

## 4. 关卡区域与首领挑战（Areas & Bosses）

### 4.1 三大核心区域（Selected Areas）
根据游戏进度，玩家在推关过程中会解锁三个各具特色的大型区域，每个区域的敌人在属性偏向上都有显著不同：
1. **战场 (Warzone)**：驻扎机械士兵、狙击手、军官。其输出以极高物理暴击、物理伤害为主。
2. **猴子丛林 (Monkey Jungle)**：怪物（强力猴、愤怒猴、武僧猴等）具有鲜明的物免/魔免取向（例如 `monkeyDefender` 物理承伤倍率仅 0.1，魔法承伤 1.5）。极度考验玩家对物理/魔法伤害分配和职业转换的策略。
3. **爱心岛 (Love Island)**：充斥着各类萌系野兽。擅长施加高毒素（`bio`）持续伤害，并具备极高的自我回复/治疗（`heal`）能力。

### 4.2 区域专属牙齿（Monster Teeth）
每个区域在高级阶段都有概率掉落该区域的专属珍贵货币：**怪物牙齿**（如 `monsterToothWarzone` 等）。这些牙齿是不受转生重置、提供跨模式、跨周期的强力独立乘区（如全队生命、攻击、或者经验增长效率等）。

### 4.3 关卡推图与 Boss 战
* 玩家在当前关卡成功击杀小怪会累加 Combo 数（Combo 会临时提升全场小怪的攻击和生命）。
* Combo 数达到要求后解锁 **Boss 挑战** 按钮。
* 点击进入 Boss 战（`bossFight: true`）。战胜 Boss 后可以解锁更高的 Zone，并有概率开启新的装备及圣物掉落池。
* Boss 战失败不会受到普通战斗死亡的复活等待惩罚（立即退回普通怪），极大优化了玩家连续试错的推关体验。

---

## 5. 进阶与终局内容（End-game Systems）

### 5.1 属性神塔爬塔挑战（Tower Climbing）
爬塔系统是获取核心中后期资源的终极途径。游戏包含 6 座各具属性特色的神塔（在 `@/gooboo/src/js/modules/horde/tower.js` 中定义）：
* **Brick Tower (砖塔)**：防御与纯物理考验，通关高层可解锁“皇家升级：皇家护甲”。
* **Fire Tower (火之塔)**：极限魔法爆发考验，通关可获得最大装备槽加成（`hordeMaxEquipment`）。
* **Ice Tower (冰之塔)**：高生存与控制考验，通关可大幅提升 Corrupted Soul 获取。
* **Danger Tower (危险塔)**：斩杀与暴击试炼，给予巨量攻击加成。
* **Toxic Tower (毒之塔)**：持续伤害与排毒考验。
* **Forest Tower (森林塔)**：团队护盾与极速恢复试炼。

#### 爬塔神徽（Sigils）
塔怪随着层数增高，会附带一系列复杂的特异化词缀（Sigils）（如 `toughness` 强韧、`growing` 渐强、`berserk` 狂暴、`cold` 冰缓），迫使玩家调整配装和技能加点。

### 5.2 世界突袭首领（Raid Boss）
* 玩家每日通过时间推进可以获得特定钥匙 `raidKey`。
* 挑战全服/世界突袭 Boss。即使未能击杀，根据对 Boss 造成的百分比伤害，也会给予大量的 **Raid Boss Stacks（世界 Boss 突袭层数）**。
* 突袭层数能在当前周期赋予玩家极其恐怖的攻击、生命及骨头等基础掉率乘数，帮助玩家在遇到瓶颈时获得瞬间的爆发，扫平主线。

### 5.3 被动传家宝（Heirlooms）
* 爬属性塔、击败突袭 Boss 或在高级关卡中有极低概率收获 **传家宝** (Heirlooms)（如 `brick`, `heat`, `crystal` 等）。
* 传家宝能给予跨转生、跨模式的终极永久属性加成，这是应对高层神塔和后期怪兽膨胀的绝对基石。

### 5.4 双轨道声望转生（Prestige & Sacrifice）
* **第一声望：Soul Empowered（魂能转生）**：通过在装备模式中积累 Corrupted Soul 进行，将进度和装备重置，获取魂力以永久提升魂能徽章。
* **第二声望：Courage（勇气转生）**：通过在职业模式中积累勇气分值进行，获取勇气值，用以升级覆盖面极广的全局职业声望天赋树。
* **牺牲机制 (Sacrifice)**：在高级阶段，玩家可以通过“祭献”满级或多余的装备来提升牺牲等级（`sacrificeLevel`），用以永久解锁更大的装备/圣物携带和获取上限。

---

*文档编写于：2026年6月13日*
