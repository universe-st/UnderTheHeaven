import { describe, it, expect } from 'vitest';
import type { EnemyCharacterId } from '../../models/Character';
import type { MapNode } from '../../models/RunState';
import { generateMap, createRng, BOSS_POOL_PHASES } from '../MapGenerator';

const BOSS_FLOORS = [9, 18, 27, 36];
const BOSS_POOLS: Record<number, EnemyCharacterId[]> = {
  9: ['huangjinjun', 'nanmanjun', 'qiangdao'],
  18: ['xiliang_army', 'xiongnu_army'],
  27: ['mongol_army', 'banner_army'],
  36: ['mongol_army', 'banner_army', 'xiliang_army', 'xiongnu_army'],
};
const VALID_TYPES = new Set(['normal', 'elite', 'boss', 'shop', 'event', 'rest']);
const BATTLE_TYPES = new Set(['normal', 'elite', 'boss']);

function assertMapInvariants(layers: MapNode[][]): void {
  expect(layers).toHaveLength(36);

  layers.forEach((nodes, idx) => {
    const floor = idx + 1;

    if (BOSS_FLOORS.includes(floor)) {
      expect(nodes).toHaveLength(1);
      const boss = nodes[0]!;
      expect(boss.type).toBe('boss');
      expect(boss.enemyId).toBeDefined();
      expect(BOSS_POOLS[floor]).toContain(boss.enemyId);
      return;
    }

    expect(nodes).toHaveLength(3);

    // 每层至少 1 个战斗节点
    expect(nodes.some((n) => BATTLE_TYPES.has(n.type))).toBe(true);
    // 类型合法
    for (const n of nodes) {
      expect(VALID_TYPES.has(n.type)).toBe(true);
      expect(n.floor).toBe(floor);
      expect(n.cleared).toBe(false);
    }
    // 商店/事件每层至多各 1 个
    expect(nodes.filter((n) => n.type === 'shop').length).toBeLessThanOrEqual(1);
    expect(nodes.filter((n) => n.type === 'event').length).toBeLessThanOrEqual(1);
    expect(nodes.filter((n) => n.type === 'rest').length).toBeLessThanOrEqual(1);
    // 1-2 层无精英
    if (floor <= 2) {
      expect(nodes.some((n) => n.type === 'elite')).toBe(false);
    }
    // 每章冲刺段（Boss 前两层，floor%9 ∈ {7,8}）含 1-2 个精英
    if (floor % 9 === 7 || floor % 9 === 8) {
      const elites = nodes.filter((n) => n.type === 'elite').length;
      expect(elites).toBeGreaterThanOrEqual(1);
      expect(elites).toBeLessThanOrEqual(2);
    }
    // 战斗节点必须有 enemyId
    for (const n of nodes) {
      if (BATTLE_TYPES.has(n.type)) {
        expect(n.enemyId).toBeDefined();
      }
    }
  });
}

describe('generateMap', () => {
  it('generates a 36-floor map satisfying all invariants', () => {
    assertMapInvariants(generateMap(createRng(42)));
  });

  it('is reproducible for the same seed', () => {
    const a = generateMap(createRng(1234));
    const b = generateMap(createRng(1234));
    expect(a).toEqual(b);
  });

  it('differs across seeds', () => {
    const a = JSON.stringify(generateMap(createRng(1)));
    const b = JSON.stringify(generateMap(createRng(2)));
    expect(a).not.toBe(b);
  });

  it('satisfies invariants across 50 seeds', () => {
    for (let seed = 1; seed <= 50; seed++) {
      assertMapInvariants(generateMap(createRng(seed)));
    }
  });
});

describe('createRng', () => {
  it('produces values in [0, 1)', () => {
    const rng = createRng(7);
    for (let i = 0; i < 100; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('generateMap 模式章节 options', () => {
  const PHASE0: EnemyCharacterId[] = ['huangjinjun', 'nanmanjun', 'qiangdao'];
  const PHASE1: EnemyCharacterId[] = ['xiliang_army', 'xiongnu_army'];
  const PHASE2: EnemyCharacterId[] = ['mongol_army', 'banner_army'];
  const PHASE3: EnemyCharacterId[] = ['mongol_army', 'banner_army', 'xiliang_army', 'xiongnu_army'];

  /** 校验任意章节（startFloor 起、bossFloors 为绝对层号）的生成不变量 */
  function assertChapterInvariants(
    layers: MapNode[][],
    startFloor: number,
    bossFloors: number[],
    bossPoolByFloor: Record<number, EnemyCharacterId[]>,
  ): void {
    const bossSet = new Set(bossFloors);
    const lastBoss = Math.max(...bossFloors);
    expect(layers).toHaveLength(lastBoss - startFloor + 1);

    const seenIds = new Set<string>();
    layers.forEach((nodes, idx) => {
      const floor = startFloor + idx;
      if (bossSet.has(floor)) {
        expect(nodes).toHaveLength(1);
        const boss = nodes[0]!;
        expect(boss.type).toBe('boss');
        expect(boss.floor).toBe(floor);
        expect(boss.index).toBe(0);
        expect(boss.id).toBe(`f${floor}n0`);
        expect(boss.enemyId).toBeDefined();
        expect(bossPoolByFloor[floor]).toContain(boss.enemyId);
        expect(boss.cleared).toBe(false);
        expect(seenIds.has(boss.id)).toBe(false);
        seenIds.add(boss.id);
        return;
      }

      expect(nodes).toHaveLength(3);
      expect(nodes.some((n) => BATTLE_TYPES.has(n.type))).toBe(true);
      nodes.forEach((n, i) => {
        expect(VALID_TYPES.has(n.type)).toBe(true);
        expect(n.floor).toBe(floor);
        expect(n.index).toBe(i);
        expect(n.id).toBe(`f${floor}n${i}`);
        expect(n.cleared).toBe(false);
        expect(seenIds.has(n.id)).toBe(false);
        seenIds.add(n.id);
        if (BATTLE_TYPES.has(n.type)) {
          expect(n.enemyId).toBeDefined();
        }
      });
      expect(nodes.filter((n) => n.type === 'shop').length).toBeLessThanOrEqual(1);
      expect(nodes.filter((n) => n.type === 'event').length).toBeLessThanOrEqual(1);
      expect(nodes.filter((n) => n.type === 'rest').length).toBeLessThanOrEqual(1);

      // 章节内相对位置：每章第 1-2 层无精英；Boss 前两层（冲刺段）1-2 个精英
      const earlierBosses = bossFloors.filter((b) => b < floor);
      const chapterStart = earlierBosses.length > 0 ? Math.max(...earlierBosses) + 1 : startFloor;
      if (floor < chapterStart + 2) {
        expect(nodes.some((n) => n.type === 'elite')).toBe(false);
      }
      const chapterBoss = bossFloors.find((b) => b >= floor);
      if (chapterBoss !== undefined && floor >= chapterBoss - 2 && floor >= chapterStart + 2) {
        const elites = nodes.filter((n) => n.type === 'elite').length;
        expect(elites).toBeGreaterThanOrEqual(1);
        expect(elites).toBeLessThanOrEqual(2);
      }
    });
  }

  it('快速局：9 层、仅第 9 层 Boss、Boss 用 phase0 池（强盗仍可出现）', () => {
    const layers = generateMap(createRng(42), {
      floors: 9, startFloor: 1, bossFloors: [9], bossPoolPhase: 0,
    });
    expect(layers).toHaveLength(9);
    expect(layers[0]![0]!.floor).toBe(1);
    expect(layers[8]![0]!.floor).toBe(9);
    assertChapterInvariants(layers, 1, [9], { 9: PHASE0 });
    // 1-8 层无 Boss
    for (let i = 0; i < 8; i++) {
      expect(layers[i]!.some((n) => n.type === 'boss')).toBe(false);
    }
    // 强盗在快速局 Boss 池中仍可出现（不靠移除强盗平衡）
    const bosses = new Set<EnemyCharacterId>();
    for (let seed = 1; seed <= 60; seed++) {
      const quick = generateMap(createRng(seed), { floors: 9, startFloor: 1, bossFloors: [9], bossPoolPhase: 0 });
      bosses.add(quick[8]![0]!.enemyId!);
    }
    expect(bosses.has('qiangdao')).toBe(true);
    for (const b of bosses) expect(PHASE0).toContain(b);
  });

  it('快速局只传 floors=9 时默认在 9 的倍数层放 Boss', () => {
    const layers = generateMap(createRng(11), { floors: 9 });
    expect(layers).toHaveLength(9);
    expect(layers[8]).toHaveLength(1);
    expect(layers[8]![0]!.type).toBe('boss');
    expect(PHASE0).toContain(layers[8]![0]!.enemyId);
  });

  it('无尽第 2 轮章节 10..18：Boss 18、phase1 池、id 全局唯一、章节内精英规则', () => {
    const layers = generateMap(createRng(7), {
      floors: 9, startFloor: 10, bossFloors: [18], bossPoolPhase: 1,
    });
    expect(layers).toHaveLength(9);
    expect(layers[0]![0]!.floor).toBe(10);
    expect(layers[8]![0]!.floor).toBe(18);
    assertChapterInvariants(layers, 10, [18], { 18: PHASE1 });
    // 章节前两层（10/11）无精英；Boss 前两层（16/17）1-2 精英
    expect(layers[0]!.some((n) => n.type === 'elite')).toBe(false);
    expect(layers[1]!.some((n) => n.type === 'elite')).toBe(false);
    for (const idx of [6, 7]) {
      const elites = layers[idx]!.filter((n) => n.type === 'elite').length;
      expect(elites).toBeGreaterThanOrEqual(1);
      expect(elites).toBeLessThanOrEqual(2);
    }
    // 不会与第 1 轮（f1..f9）的节点 id 冲突
    expect(layers.flat().every((n) => /^f1[0-8]n\d+$/.test(n.id))).toBe(true);
    expect(new Set(layers.flat().map((n) => n.id)).size).toBe(layers.flat().length);
  });

  it('无尽轮次池：phase2（27）、phase3 强敌池（36）、phase0 轮回（45）', () => {
    const cycle3 = generateMap(createRng(21), { floors: 9, startFloor: 19, bossFloors: [27], bossPoolPhase: 2 });
    expect(PHASE2).toContain(cycle3[8]![0]!.enemyId);
    expect(cycle3.flat().filter((n) => n.type === 'boss')).toHaveLength(1);

    const cycle4 = generateMap(createRng(22), { floors: 9, startFloor: 28, bossFloors: [36], bossPoolPhase: 3 });
    expect(PHASE3).toContain(cycle4[8]![0]!.enemyId);

    const cycle5 = generateMap(createRng(23), { floors: 9, startFloor: 37, bossFloors: [45], bossPoolPhase: 0 });
    assertChapterInvariants(cycle5, 37, [45], { 45: PHASE0 });
    expect(cycle5.flat().every((n) => n.floor >= 37 && n.floor <= 45)).toBe(true);
  });

  it('未传 bossPoolPhase 时按绝对楼层推导轮次池（45 层回到 phase0）', () => {
    const layers = generateMap(createRng(31), { floors: 9, startFloor: 37 });
    expect(layers[8]![0]!.floor).toBe(45);
    expect(PHASE0).toContain(layers[8]![0]!.enemyId);
  });

  it('BOSS_POOL_PHASES 共 4 个阶段，内容与约定一致', () => {
    expect(BOSS_POOL_PHASES).toHaveLength(4);
    expect([...BOSS_POOL_PHASES[0]!]).toEqual(PHASE0);
    expect([...BOSS_POOL_PHASES[1]!]).toEqual(PHASE1);
    expect([...BOSS_POOL_PHASES[2]!]).toEqual(PHASE2);
    expect([...BOSS_POOL_PHASES[3]!]).toEqual(PHASE3);
  });
});

describe('驿站（rest）节点生成', () => {
  it('多随机种子下会出现驿站，且只出现在非 Boss 层、每层至多 1 个', () => {
    let restFloors = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const layers = generateMap(createRng(seed));
      for (const nodes of layers) {
        const rests = nodes.filter((n) => n.type === 'rest');
        expect(rests.length).toBeLessThanOrEqual(1);
        for (const r of rests) {
          expect(r.enemyId).toBeUndefined();
          expect(r.floor % 9).not.toBe(0);
          expect(nodes).toHaveLength(3);
          expect(nodes.some((n) => n.type === 'normal' || n.type === 'elite')).toBe(true);
          restFloors++;
        }
      }
    }
    expect(restFloors).toBeGreaterThan(0);
  });
});
