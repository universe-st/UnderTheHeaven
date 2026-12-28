import type { HandType } from './BattleTypes';
import type { PlayerCharacterId, EnemyCharacterId } from './Character';
import { randomPlayerCharacter } from './Character';
import { generateMap } from '../engine/MapGenerator';
import type { Card } from './Card';
import type { GameModeId } from './GameModes';
import { BOSS_POOL_PHASE_COUNT, getGameMode } from './GameModes';

export type NodeType = 'normal' | 'elite' | 'boss' | 'shop' | 'event' | 'rest';

export interface MapNode {
  id: string;
  floor: number;
  index: number;
  type: NodeType;
  enemyId?: EnemyCharacterId;
  cleared: boolean;
}

/** 八卦（上卦 / 下卦） */
export type Trigram = '乾' | '坤' | '震' | '巽' | '坎' | '离' | '艮' | '兑';

/** 八卦 → 拉丁码（用于卦象图资源命名） */
export const TRIGRAM_CODES: Record<Trigram, string> = {
  乾: 'qian', 坤: 'kun', 震: 'zhen', 巽: 'xun', 坎: 'kan', 离: 'li', 艮: 'gen', 兑: 'dui',
};

/** 卦象图资源 key：`hex_<上卦码>_<下卦码>`，与 public/hex_*.png 对应 */
export function hexagramImageKey(upper: Trigram, lower: Trigram): string {
  return `hex_${TRIGRAM_CODES[upper]}_${TRIGRAM_CODES[lower]}`;
}

/** 卜辞卦象类型：主动（手动使用） / 被动（触发即用） */
export type BuCiType = 'active' | 'passive';

/** 稀有度：普通 / 精良 / 稀有 / 传说（传说 = 八纯卦专属） */
export type BuCiRarity = 'common' | 'fine' | 'rare' | 'legendary';

/**
 * 稀有度展示元数据（程序化卡面：卜辞栏 / 商店卡共用）。
 * 色值对齐 11-美术 §11.5 色板（16-六十四卦 §16.7.1）：
 * 普通灰 #808080 · 精良蓝 #1e90ff · 稀有紫 #6a0dad · 传说金 #d4a017。
 */
export const BUCI_RARITY_META: Record<BuCiRarity, { label: string; border: number; mark: string }> = {
  common: { label: '凡', border: 0x808080, mark: '#c8c8c8' },
  fine: { label: '良', border: 0x1e90ff, mark: '#6fb8ff' },
  rare: { label: '珍', border: 0x6a0dad, mark: '#a06be0' },
  legendary: { label: '传', border: 0xd4a017, mark: '#ffd98a' },
};

/** 主动卦使用场景：默认 ['shop','battle']；推进类（震为雷/雷泽归妹）含 'map' */
export type BuCiUsage = 'shop' | 'battle' | 'map';

/**
 * 卦象效果定义（判别联合）。
 * 一次性：主动使用或被动触发都会消耗（count - 1）。
 * 分组对应 [16-六十四卦卜辞牌设计] §16.5。
 */
export type BuCiEffect =
  // ── 天命数值（天宫） ──
  | { kind: 'destiny_up'; maxInc: number; curInc: number } // 乾为天
  | { kind: 'destiny_max_down_cur_up'; maxDown: number; curUp: number } // 天地否
  // ── 天命防护（山宫 / 天宫） ──
  | { kind: 'block_battle_lose_deduction' } // 天水讼
  | { kind: 'save_from_zero' } // 天泽履
  | { kind: 'destiny_shield'; amount: number } // 艮为山
  | { kind: 'heal_and_shield'; heal: number; shield: number } // 山火贲
  | { kind: 'shield_power_up_next'; percent: number } // 山地剥：下一次获得护盾 +50%
  | { kind: 'defeat_loss_half'; refund?: number } // 山风蛊：扣减减半，可选返还通宝
  | { kind: 'first_defeat_no_loss' } // 山雷颐
  | { kind: 'defeat_loss_to_max'; maxDown: number } // 火水未济
  | { kind: 'block_event_destiny_loss' } // 山水蒙
  | { kind: 'destiny_max_up'; amount: number } // 山天大畜
  // ── 天命回复（泽宫） ──
  | { kind: 'overdraw_heal'; heal: number; penalty: number } // 泽风大过
  | { kind: 'remove_card_heal'; heal: number } // 山泽损
  | { kind: 'destiny_up_on_battle_win'; amount: number } // 天火同人
  | { kind: 'win_heal_if_low'; amount: number; threshold: number } // 泽水困
  | { kind: 'heal_on_shop_next'; amount: number } // 泽雷随：下一次进店回天命
  | { kind: 'extra_heal_on_active'; amount: number } // 泽山咸
  | { kind: 'heal_on_good_event'; amount: number } // 泽地萃
  | { kind: 'destiny_up_on_recruit'; amount: number } // 地风升
  // ── 事件 / 节点（天宫·雷宫） ──
  | { kind: 'event_autopick'; amount: number } // 天雷无妄
  | { kind: 'skip_battle'; amount: number } // 天山遁
  | { kind: 'pass_any_node' } // 震为雷
  | { kind: 'advance_floor' } // 雷泽归妹
  | { kind: 'event_cost_waive' } // 雷水解：事件代价免除
  | { kind: 'event_tongbao_mult'; mult: number } // 雷火丰
  // ── 阵容 / 招募（地宫） ──
  | { kind: 'remove_character'; amount: number } // 天风姤
  | { kind: 'instant_recruit' } // 地天泰：随机招募一名未招募角色入阵容（一次性）
  | { kind: 'recruit_discount'; percent: number } // 地泽临
  | { kind: 'recruit_discount_after_defeat'; percent: number } // 地火明夷
  | { kind: 'refund_on_remove_character'; amount: number } // 地雷复
  // ── 通宝 / 经济（水宫） ──
  | { kind: 'tongbao_gain'; amount: number } // 坎为水
  | { kind: 'tongbao_gain_discount'; amount: number; nextShopDiscount: number } // 水火既济
  | { kind: 'sell_full_price'; bonus?: number } // 水天需：本次出售返全价，可额外加通宝
  | { kind: 'sell_bonus'; percent: number } // 地山谦
  | { kind: 'shop_discount_next'; percent: number } // 水地比：下一次商店商品 -15%
  | { kind: 'cashback_next'; percent: number } // 水泽节：下一次购买返还 10%
  | { kind: 'refresh_free'; count?: number } // 水山蹇：免费刷新次数（缺省 1）
  | { kind: 'tongbao_per_node_next'; amount: number } // 水雷屯：下一次进节点
  | { kind: 'tongbao_per_shop_next'; amount: number } // 水风井：下一次进店
  // ── 战斗奖励（雷宫·火宫） ──
  | { kind: 'battle_reward_mult'; mult: number } // 雷地豫
  | { kind: 'boss_reward_mult'; mult: number } // 雷天大壮
  | { kind: 'battle_reward_extra'; amount: number } // 雷山小过
  | { kind: 'next_battle_reward_extra'; amount: number } // 火山旅
  | { kind: 'elite_reward_extra'; amount: number } // 火地晋
  // ── 牌库（cardPool）操作（风宫·地宫·火宫） ──
  | { kind: 'grant_seal_to_pool'; pick: number; candidates: number } // 坤为地
  | { kind: 'grant_seal_on_recruit'; count: number } // 地水师
  | { kind: 'grant_seal_on_win'; count: number } // 火风鼎
  | { kind: 'drop_card_on_win'; count: number } // 火天大有
  | { kind: 'pool_score_up_on_win'; count: number; inc: number } // 风泽中孚
  | { kind: 'remove_cards_for_tongbao'; max: number; per: number } // 巽为风
  | { kind: 'copy_card_to_pool'; count: number } // 风火家人
  | { kind: 'extra_card_on_buy_next'; count: number } // 风天小畜：下一次买扑克牌额外+牌（一次性）
  | { kind: 'card_buy_discount_next'; amount: number; extraCards?: number } // 风雷益：下一次买扑克牌减免（最高免单）+ 额外随机牌
  | { kind: 'seal_chance_up_next'; percent: number } // 风山渐：下一次商店带印概率+
  // ── 局内（战斗状态，共 5 张） ──
  | { kind: 'vitality_up_next_battle'; amount: number } // 离为火：下一场战斗气数上限+（一次性）
  | { kind: 'battle_coefficient_boost'; amount: number } // 火雷噬嗑
  | { kind: 'remove_enemy_card'; count: number } // 火泽睽
  | { kind: 'battle_start_hand'; amount: number } // 风地观
  | { kind: 'enemy_hand_down'; amount: number }; // 风水涣

/**
 * 六十四卦·本局修饰状态：需要跨时点保存的常驻/一次性效果。
 * 纯一次性触发（卦在栏位即触发、触发即消耗）不占用此结构，直接由引擎函数处理。
 * 全部字段有默认值（DEFAULT_BUCI_MODS），读取请用 getBuciMods()。
 */
export interface BuciModifiers {
  /** 天命护盾（抵挡后续天命扣减）——艮为山 / 山火贲 */
  destinyShield: number;
  /** 下次招募费用 -N%（地泽临使用后，招募时消耗） */
  recruitDiscount: number;
  /** 战败后下次招募 -N%（地火明夷触发后，招募时消耗） */
  recruitDiscountAfterDefeat: number;
  /** 下一次商店商品 -N%（水火既济 / 水地比，生成库存时消耗） */
  nextShopDiscount: number;
  /** 下一次商店带印概率 +N%（风山渐触发后，生成库存时消耗） */
  sealChanceUp: number;
  /** 下一次商店刷新价固定（雷风恒触发后，刷新时消耗） */
  refreshFixed: number | null;
  /** 免费刷新次数——水山蹇 */
  freeRefreshCount: number;
  /** 下一场战斗胜利通宝 -N（泽风大过使用后，胜利时消耗） */
  nextBattleRewardPenalty: number;
  /** 下一场战斗气数上限 +N（离为火使用后，战斗开始消耗） */
  vitalityUpNextBattle: number;
  /** 下一场战斗开始时移除敌方 N 张牌（火泽睽使用后，战斗开始消耗） */
  removeEnemyCardNext: boolean;
}

export const DEFAULT_BUCI_MODS: BuciModifiers = {
  destinyShield: 0,
  recruitDiscount: 0,
  recruitDiscountAfterDefeat: 0,
  nextShopDiscount: 0,
  sealChanceUp: 0,
  refreshFixed: null,
  freeRefreshCount: 0,
  nextBattleRewardPenalty: 0,
  vitalityUpNextBattle: 0,
  removeEnemyCardNext: false,
};

/** 读取某局卦象修饰状态（合并默认值，缺省字段安全） */
export function getBuciMods(run: RunState): BuciModifiers {
  return { ...DEFAULT_BUCI_MODS, ...(run.buciMods ?? {}) };
}

export interface BuCiCard {
  id: string;
  name: string;
  /** 上卦（用于分组与卦象图） */
  upper: Trigram;
  /** 下卦 */
  lower: Trigram;
  price: number;
  type: BuCiType;
  /** 稀有度（普通/精良/稀有/传说，卡面边框色区分） */
  rarity: BuCiRarity;
  /** 主动卦使用场景：默认 ['shop','battle']；推进类含 'map' */
  usage: BuCiUsage[];
  /** 效果描述文本（商店 / 栏位展示） */
  desc: string;
  effect: BuCiEffect;
  /** 堆叠数量：同卦可买多张，触发只消耗第一张 */
  count: number;
}

/** 出售价 = 购买价一半（向下取整） */
export function buciSellPrice(card: BuCiCard): number {
  return Math.floor(card.price / 2);
}

export interface RunState {
  /** 征途模式（quick / standard / endless）；旧存档缺失时由 RunManager.load 补 'standard' */
  mode: GameModeId;
  /** 当前轮次：quick/standard 恒为 1；endless 每击败一轮 Boss 后 +1 */
  cycle: number;
  destiny: number;
  destinyMax: number;
  tongbao: number;
  floor: number;
  roster: PlayerCharacterId[];
  buciCards: BuCiCard[];
  /** 黄金台购买的扑克牌池，每场战斗融合进玩家牌库 */
  cardPool: Card[];
  layers: MapNode[][];
  bossKills: number;
  battlesWon: number;
  /**
   * 角色跨战斗标记（如蓝玉「骜」）：角色 id → 标记数量。
   * 战斗开始时读入 BattleState，战斗结束后写回；角色失去（如桀骜反噬）时清零。
   */
  characterMarkers?: Record<string, number>;
  /**
   * 角色跨战斗技能状态（如周处「除害」：已移除过大王/小王、是否已获得「励心」）。
   * 键为 `角色id_状态名`，值为 boolean / number；战斗开始时读入 BattleState，
   * 战斗结束后合并写回。技能的失去与获得均永久生效。
   * 注：除害「移出」的牌本身仅本场战斗生效（敌方每场战斗牌库重建），
   * 持久化的只是移除进度与转换结果。
   */
  characterSkillFlags?: Record<string, boolean | number>;
  /**
   * 田文「养士」：卡牌分数跨战斗加成，键见 cardScoreBoostKey（`花色_点数`/`joker_点数`）。
   * 获得牌权时手牌分数 +1 并累计于此；每场战斗开始应用到玩家牌组（永久生效）。
   */
  scoreBoosts?: Record<string, number>;
  /**
   * 李离「伏剑」遗产：永久禁分花色列表（如 ['spade', 'club']）。
   * 李离发动「伏剑」移除自身时写入，自此之后的所有对局中，
   * 敌方打出该花色的牌结算伤害永不计分（跨局持久化）。
   * 战斗开始时注入 BattleState / 由隐藏技能读取，李离移除后依旧生效。
   */
  permanentSuitBans?: Card['suit'][];
  /**
   * 事件系统 v2：气数上限永久加成（事件「气数上限 +N」累积，跨战斗生效）。
   * 每场战斗玩家气数上限 = PLAYER_VITALITY(500) + vitalityMaxBoost。
   */
  vitalityMaxBoost?: number;
  /** 事件系统 v2：本局已触发过的每局唯一事件 id 列表（可遇难求及以上） */
  eventsTriggered?: string[];
  /** 事件系统 v2：遭遇战胜利后的额外通宝奖励（battle_with_reward），战斗胜利结算后清零 */
  pendingEventBattleReward?: number;
  /** 六十四卦·本局修饰状态（一次性卦触发后留下的常驻/一次性效果），读取用 getBuciMods() */
  buciMods?: Partial<BuciModifiers>;
}

/** 玩家气数（单场战斗） */
export const PLAYER_VITALITY = 500;

/** 初始天命（开局现值） / 初始天命上限 / 通宝 */
export const INITIAL_DESTINY = 40;
export const INITIAL_DESTINY_MAX = 80;
export const INITIAL_TONGBAO = 100;

/** 各节点类型的通宝奖励区间（含端点） */
export const TONGBAO_REWARD: Record<NodeType, { min: number; max: number }> = {
  normal: { min: 8, max: 15 },
  elite: { min: 20, max: 30 },
  boss: { min: 40, max: 60 },
  shop: { min: 0, max: 0 },
  event: { min: 0, max: 0 },
  rest: { min: 0, max: 0 },
};

/** Boss 层（第 9/18/27/36 层，每 9 层一章） */
export const BOSS_FLOORS: readonly number[] = [9, 18, 27, 36];
/** 地图总层数 */
export const MAP_FLOORS = 36;
/** 每章层数（每 9 层一个 Boss） */
export const CHAPTER_FLOORS = 9;
/** 阵容上限 */
export const ROSTER_MAX = 10;
/** 卜辞栏格数上限 */
export const BUCI_BAR_MAX = 3;

/** 生成某模式第 cycle 轮（章节地图）所需的地图参数 */
export interface ChapterMapOptions {
  floors: number;
  startFloor: number;
  bossFloors: number[];
  bossPoolPhase: number;
}

/**
 * 某模式第 cycle 轮的地图参数：
 * - quick：9 层、startFloor 1、Boss [9]、phase 0
 * - standard：36 层、startFloor 1、Boss [9,18,27,36]、首个 Boss phase 0（后续依次 1/2/3）
 * - endless：每轮 9 层，startFloor = (cycle-1)*9+1，仅该轮 Boss（startFloor+8），
 *   Boss 池阶段 = (cycle-1) % 4
 */
export function chapterMapOptions(mode: GameModeId, cycle = 1): ChapterMapOptions {
  const cfg = getGameMode(mode);
  const safeCycle = Math.max(1, Math.floor(cycle));
  const startFloor = (safeCycle - 1) * cfg.chapterFloors + 1;
  const floors = safeCycle === 1 ? cfg.initialFloors : cfg.chapterFloors;
  const bossFloors: number[] = [];
  for (let f = startFloor; f < startFloor + floors; f++) {
    if (f % cfg.bossEvery === 0) bossFloors.push(f);
  }
  const phase = ((safeCycle - 1) % BOSS_POOL_PHASE_COUNT + BOSS_POOL_PHASE_COUNT) % BOSS_POOL_PHASE_COUNT;
  return { floors, startFloor, bossFloors, bossPoolPhase: phase };
}

/**
 * 开启新一局。`initialCharacter` 指定初始阵容角色（开局三选一）；
 * 缺省时从默认开局池随机抽取（保持原有行为）。
 * `mode` 缺省为 'standard'（旧调用保持 36 层标准局）。
 */
export function createNewRun(
  rng: () => number,
  initialCharacter?: PlayerCharacterId,
  mode: GameModeId = 'standard',
): RunState {
  const cfg = getGameMode(mode);
  return {
    mode: cfg.id,
    cycle: 1,
    destiny: cfg.initialDestiny,
    destinyMax: cfg.initialDestinyMax,
    tongbao: INITIAL_TONGBAO,
    floor: 1,
    roster: [initialCharacter ?? randomPlayerCharacter(rng)],
    buciCards: [],
    cardPool: [],
    layers: generateMap(rng, chapterMapOptions(cfg.id, 1)),
    bossKills: 0,
    battlesWon: 0,
    characterMarkers: {},
    characterSkillFlags: {},
    scoreBoosts: {},
    permanentSuitBans: [],
    vitalityMaxBoost: 0,
    eventsTriggered: [],
    pendingEventBattleReward: 0,
    buciMods: {},
  };
}

/** 当前模式总层数：quick 9 / standard 36 / endless null（无限，永不“通关”） */
export function runTotalFloors(run: RunState): number | null {
  const cfg = getGameMode(run.mode);
  return cfg.endless ? null : cfg.initialFloors;
}

/** 当前章节（当前层地图）第一层对应的全局楼层号：标准/快速恒为 1，无尽第 2 轮为 10 */
export function chapterStartFloor(run: RunState): number {
  const first = run.layers[0]?.[0]?.floor;
  if (typeof first === 'number') return first;
  return (Math.max(1, run.cycle) - 1) * getGameMode(run.mode).chapterFloors + 1;
}

/** 玩家单场战斗基础气数：500 + 模式加成（快速局 +100 → 600）；事件 vitalityMaxBoost 另行叠加 */
export function playerBaseVitality(run: RunState): number {
  return PLAYER_VITALITY + getGameMode(run.mode).playerVitalityBonus;
}

/** 战绩/结算页进度文本：quick `第 3 / 9 层`；standard `第 3 / 36 层`；endless `第 13 层 · 第 2 轮` */
export function runProgressText(run: RunState): string {
  const cfg = getGameMode(run.mode);
  if (cfg.endless) return `第 ${run.floor} 层 · 第 ${run.cycle} 轮`;
  return `第 ${Math.min(run.floor, cfg.initialFloors)} / ${cfg.initialFloors} 层`;
}

/** 地图顶栏进度文本：`快速局 · 第 3/9 层` / `标准局 · 第 3/36 层` / `无尽 · 第 13 层（第 2 轮）` */
export function runTopBarText(run: RunState): string {
  const cfg = getGameMode(run.mode);
  if (cfg.endless) return `无尽 · 第 ${run.floor} 层（第 ${run.cycle} 轮）`;
  return `${cfg.name} · 第 ${Math.min(run.floor, cfg.initialFloors)}/${cfg.initialFloors} 层`;
}

/**
 * 战败天命损失：敌方剩余气数百分比 / 4 向上取整，Boss 翻倍。
 * 例：80% → 20，Boss → 40；1% → 1，Boss → 2；0% → 0。
 */
export function calcDestinyLoss(enemyVitalityPercent: number, isBoss: boolean): number {
  const base = Math.ceil(enemyVitalityPercent / 4);
  return isBoss ? base * 2 : base;
}

/** 按节点类型掷通宝奖励（含端点整数）；shop/event 恒为 0 */
export function tongbaoReward(nodeType: NodeType, rng: () => number): number {
  const { min, max } = TONGBAO_REWARD[nodeType];
  if (max <= min) return min;
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * 通宝利息：每持有 100 通宝结算 10 通宝利息（不足 100 不计）。
 * 例：100 → 10、250 → 20、99 → 0。
 */
export function interestOn(tongbao: number): number {
  return Math.floor(tongbao / 100) * 10;
}

/** 节点通过结算信息 */
export interface VictorySettlement {
  /** 节点本身的通宝奖励 */
  reward: number;
  /** 结算后按持有通宝计算的利息 */
  interest: number;
}

/**
 * 胜利结算：标记节点、推进层数、加通宝、结利息、计数。
 * 利息按“奖励入账后的持有通宝”结算：每 100 通宝 10 利息。
 * 返回本次的奖励与利息，供调用方做动画提示。
 */
export function applyVictory(
  run: RunState,
  node: MapNode,
  rng: () => number,
  rewardOverride?: number,
): VictorySettlement {
  node.cleared = true;
  if (node.floor === run.floor) {
    run.floor += 1;
  }
  const reward = rewardOverride ?? tongbaoReward(node.type, rng);
  run.tongbao += reward;
  const interest = interestOn(run.tongbao);
  run.tongbao += interest;
  if (node.type === 'boss') {
    run.bossKills += 1;
  }
  if (node.type === 'normal' || node.type === 'elite' || node.type === 'boss') {
    run.battlesWon += 1;
  }
  // 无尽模式：击败本轮 Boss 后自动进入下一轮（生成新一轮 9 层地图，直接站上下一轮第 1 层）
  if (node.type === 'boss' && getGameMode(run.mode).endless) {
    run.cycle += 1;
    const nextOptions = chapterMapOptions(run.mode, run.cycle);
    run.layers = generateMap(rng, nextOptions);
    run.floor = nextOptions.startFloor;
  }
  return { reward, interest };
}

/** 战败结算：按敌方剩余气数扣天命（下限 0），层数不变 */
export function applyDefeat(run: RunState, enemyVitalityPercent: number, isBoss: boolean): RunState {
  run.destiny = Math.max(0, run.destiny - calcDestinyLoss(enemyVitalityPercent, isBoss));
  return run;
}

/** 天命耗尽，本局结束 */
export function isRunOver(run: RunState): boolean {
  return run.destiny <= 0;
}

/**
 * 本局是否通关：
 * - endless 永远为 false（永不“通关”，只在天命归零时结算）；
 * - quick/standard：当前 layers 最后一个 Boss 节点已通过即通关（quick 9 层 / standard 36 层，不写死 MAP_FLOORS）。
 */
export function isRunComplete(run: RunState): boolean {
  if (getGameMode(run.mode).endless) return false;
  for (let i = run.layers.length - 1; i >= 0; i--) {
    const boss = run.layers[i]!.find((n) => n.type === 'boss');
    if (boss) return boss.cleared;
  }
  return false;
}

/**
 * 敌方气数曲线：normal = 层数×100，elite/boss = 层数×150；
 * 标准局第 36 层最终 Boss 额外 ×1.2 取整（36×150×1.2 = 6480）。非战斗节点为 0。
 * 传入 run 时叠加模式倍率与无尽轮次倍率：
 *   Math.round(base × enemyVitalityScale × (1 + enemyScalePerCycle × (cycle - 1)))
 * - quick：基础 ×0.9（第 9 层 Boss = 9×150×0.9 = 1215，无 ×1.2 终章加成）
 * - endless：每轮 +15%（第 2 轮 Boss 18 = 2700×1.15 = 3105）
 * - 不传 run 时按标准局单参旧行为（第 36 层 Boss = 6480）。
 */
export function enemyVitalityFor(node: MapNode, run?: RunState): number {
  let base: number;
  if (node.type === 'normal') {
    base = node.floor * 100;
  } else if (node.type === 'elite' || node.type === 'boss') {
    base = node.floor * 150;
  } else {
    return 0;
  }
  const cfg = getGameMode(run?.mode ?? 'standard');
  const cycle = Math.max(1, run?.cycle ?? 1);
  if (node.type === 'boss' && cfg.id === 'standard' && node.floor === MAP_FLOORS) {
    base = base * 1.2;
  }
  const cycleScale = 1 + cfg.enemyScalePerCycle * (cycle - 1);
  return Math.round(base * cfg.enemyVitalityScale * cycleScale);
}
