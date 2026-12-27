import type { EnemyCharacterId } from '../models/Character';
import type { MapNode, NodeType } from '../models/RunState';
import { BOSS_POOL_PHASE_COUNT, bossPoolPhaseForFloor } from '../models/GameModes';

/** mulberry32 伪随机数工厂：同一种子产生完全一致的序列 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALL_ENEMIES: EnemyCharacterId[] = [
  'huangjinjun',
  'nanmanjun',
  'qiangdao',
  'shizu',
  'banner_army',
  'mongol_army',
  'xiliang_army',
  'xiongnu_army',
  // 新敌人（当前只进普通敌人池，不进 STRONG_ENEMIES / BOSS_POOLS）
  'wokou',
  'qidan',
  'qingzhou',
];

/** 强敌池：精英节点偏向选取，phase3（每 4 个 Boss 循环的最后一个）Boss 从此池选取 */
export const STRONG_ENEMIES: readonly EnemyCharacterId[] = ['mongol_army', 'banner_army', 'xiliang_army', 'xiongnu_army'];

/**
 * Boss 池阶段（每 9 层一章、每 4 章一轮回）：
 * - phase0：第 1 章 Boss（标准 9 / 快速 9 / 无尽第 1、5、9…轮）
 * - phase1：第 2 章 Boss（标准 18 / 无尽第 2、6…轮）
 * - phase2：第 3 章 Boss（标准 27 / 无尽第 3、7…轮）
 * - phase3：最终章 Boss（标准 36 / 无尽第 4、8…轮，从强敌池选取）
 * 快速局 9 层 Boss 仍可能出现强盗（平衡靠削弱剪径，不靠移除）。
 */
export const BOSS_POOL_PHASES: readonly (readonly EnemyCharacterId[])[] = [
  ['huangjinjun', 'nanmanjun', 'qiangdao'],
  ['xiliang_army', 'xiongnu_army'],
  ['mongol_army', 'banner_army'],
  STRONG_ENEMIES,
];

/** 兼容旧导出：各 Boss 层的敌人池（标准 36 层，每 9 层一个 Boss，共 4 个） */
export const BOSS_POOLS: Readonly<Record<number, readonly EnemyCharacterId[]>> = {
  9: BOSS_POOL_PHASES[0]!,
  18: BOSS_POOL_PHASES[1]!,
  27: BOSS_POOL_PHASES[2]!,
  36: BOSS_POOL_PHASES[3]!,
};

const DEFAULT_TOTAL_FLOORS = 36;
const DEFAULT_START_FLOOR = 1;
const NODES_PER_FLOOR = 3;
/** 精英节点从强敌池选取的概率 */
const ELITE_STRONG_CHANCE = 0.6;
/**
 * 商店/事件节点出现概率（每非 Boss 层至多各 1 个）。
 * 0.9 + 0.8 = 1.7 个非战斗节点/层，战斗节点由 3 减至平均 1.3 个/层（减少 35%）。
 * 腾出份额商店优先分配（商店 0.9 / 事件 0.8）。
 */
const SHOP_CHANCE = 0.9;
const EVENT_CHANCE = 0.8;
/** 驿站（休整三选一）出现概率；有剩余槽位时与商店/事件随机竞争 */
const REST_CHANCE = 0.3;

export interface GenerateMapOptions {
  /** 本次生成的层数（默认 36） */
  floors?: number;
  /** 本次生成的第一层对应的全局楼层号（默认 1；无尽第 2 轮为 10） */
  startFloor?: number;
  /** 绝对楼层号列表，标明哪些层是 Boss 层；缺省按 [startFloor, startFloor+floors) 内 9 的倍数推导 */
  bossFloors?: number[];
  /** 该段第一个 Boss 的池阶段（0-3）；缺省按绝对楼层推导（floor→phase） */
  bossPoolPhase?: number;
}

interface FloorContext {
  isBoss: boolean;
  /** Boss 池阶段（0-3），仅 Boss 层使用 */
  bossPhase: number;
  /** 当前章节第一层的全局楼层号（每章第 1-2 层无精英） */
  chapterStart: number;
  /** 当前章节 Boss 的全局楼层号（Boss 前两层为冲刺段，1-2 精英）；无 Boss 时为 null */
  chapterBossFloor: number | null;
}

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)]!;
}

function shuffle<T>(list: T[], rng: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

function enemyFor(type: NodeType, rng: () => number): EnemyCharacterId | undefined {
  if (type === 'normal') {
    return pick(ALL_ENEMIES, rng);
  }
  if (type === 'elite') {
    return rng() < ELITE_STRONG_CHANCE ? pick(STRONG_ENEMIES, rng) : pick(ALL_ENEMIES, rng);
  }
  return undefined;
}

function normalizePhase(phase: number): number {
  return ((Math.floor(phase) % BOSS_POOL_PHASE_COUNT) + BOSS_POOL_PHASE_COUNT) % BOSS_POOL_PHASE_COUNT;
}

function generateFloor(floor: number, rng: () => number, ctx: FloorContext): MapNode[] {
  // Boss 层：单个 boss 节点
  if (ctx.isBoss) {
    const pool = BOSS_POOL_PHASES[normalizePhase(ctx.bossPhase)]!;
    return [
      {
        id: `f${floor}n0`,
        floor,
        index: 0,
        type: 'boss',
        enemyId: pick(pool, rng),
        cleared: false,
      },
    ];
  }

  // 精英数量：每章 1-2 层无精英；每章冲刺段（章内 Boss 前两层）1-2 个；其余层 0-1 个
  const isChapterOpening = floor < ctx.chapterStart + 2;
  const inFinalStretch = ctx.chapterBossFloor !== null && floor >= ctx.chapterBossFloor - 2;
  let eliteCount: number;
  if (isChapterOpening) {
    eliteCount = 0;
  } else if (inFinalStretch) {
    eliteCount = 1 + Math.floor(rng() * 2);
  } else {
    eliteCount = rng() < 0.5 ? 1 : 0;
  }

  // 至少 1 个普通战斗节点；其余槽位由商店/事件/驿站随机竞争，未中选的槽位补普通战斗。
  // 冲刺段 2 精英 + 1 普通恰好占满 3 格，不会再出现节点总数溢出。
  if (eliteCount > NODES_PER_FLOOR - 1) eliteCount = NODES_PER_FLOOR - 1;
  const extrasPool: NodeType[] = [];
  if (rng() < SHOP_CHANCE) extrasPool.push('shop');
  if (rng() < EVENT_CHANCE) extrasPool.push('event');
  if (rng() < REST_CHANCE) extrasPool.push('rest');
  shuffle(extrasPool, rng);
  const freeSlots = Math.max(0, NODES_PER_FLOOR - 1 - eliteCount);
  const extras = extrasPool.slice(0, freeSlots);
  const normalCount = NODES_PER_FLOOR - eliteCount - extras.length;

  const types: NodeType[] = [
    ...Array<NodeType>(eliteCount).fill('elite'),
    ...Array<NodeType>(normalCount).fill('normal'),
    ...extras,
  ];
  shuffle(types, rng);

  return types.map((type, index) => ({
    id: `f${floor}n${index}`,
    floor,
    index,
    type,
    enemyId: enemyFor(type, rng),
    cleared: false,
  }));
}

/**
 * 生成一段 Roguelike 地图（数组下标 0 = startFloor 层）。
 *
 * 保留旧调用 `generateMap(rng)`：默认生成 36 层标准地图（第 9/18/27/36 层为 Boss）。
 * 新调用可通过 options 生成任意章节：如快速局 9 层（Boss 第 9 层）、
 * 无尽模式第 2 轮 9 层（startFloor=10，Boss 第 18 层，floor 为全局楼层号 10..18）。
 *
 * 每层规则（章节内）：3 个节点、至少 1 个战斗节点、商店/事件每层至多各 1 个；
 * 每章 1-2 层无精英；每章 Boss 前两层含 1-2 个精英；Boss 层单个 boss 节点。
 */
export function generateMap(rng: () => number, options: GenerateMapOptions = {}): MapNode[][] {
  const floors = Math.max(1, Math.floor(options.floors ?? DEFAULT_TOTAL_FLOORS));
  const startFloor = Math.floor(options.startFloor ?? DEFAULT_START_FLOOR);
  const endFloor = startFloor + floors - 1;

  // 缺省 Boss 层：范围内的 9 的倍数（标准 36 层 → 9/18/27/36；无尽第 2 轮 10..18 → 18）
  const defaultBossFloors: number[] = [];
  for (let f = startFloor; f <= endFloor; f++) {
    if (f % 9 === 0) defaultBossFloors.push(f);
  }
  const rawBossFloors = options.bossFloors ?? defaultBossFloors;
  const bossFloors = [...new Set(rawBossFloors)]
    .filter((f) => f >= startFloor && f <= endFloor)
    .sort((a, b) => a - b);
  const bossFloorSet = new Set(bossFloors);

  const layers: MapNode[][] = [];
  let chapterStart = startFloor;
  let bossIndex = 0;
  for (let floor = startFloor; floor <= endFloor; floor++) {
    const isBoss = bossFloorSet.has(floor);
    // 当前层所在章节的 Boss 楼层（>= floor 的最近 Boss 层）
    let chapterBossFloor: number | null = null;
    for (const b of bossFloors) {
      if (b >= floor) {
        chapterBossFloor = b;
        break;
      }
    }
    const bossPhase = options.bossPoolPhase !== undefined
      ? normalizePhase(options.bossPoolPhase + bossIndex)
      : bossPoolPhaseForFloor(floor);
    layers.push(generateFloor(floor, rng, {
      isBoss,
      bossPhase,
      chapterStart,
      chapterBossFloor,
    }));
    if (isBoss) {
      bossIndex += 1;
      chapterStart = floor + 1;
    }
  }
  return layers;
}
