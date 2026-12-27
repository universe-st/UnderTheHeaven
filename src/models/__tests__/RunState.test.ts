import { describe, it, expect } from 'vitest';
import type { MapNode } from '../RunState';
import {
  createNewRun,
  calcDestinyLoss,
  tongbaoReward,
  interestOn,
  applyVictory,
  applyDefeat,
  isRunOver,
  isRunComplete,
  enemyVitalityFor,
  playerBaseVitality,
  runTotalFloors,
  runProgressText,
  runTopBarText,
  chapterStartFloor,
  chapterMapOptions,
  PLAYER_VITALITY,
  INITIAL_DESTINY,
  INITIAL_DESTINY_MAX,
  INITIAL_TONGBAO,
} from '../RunState';
import { createRng } from '../../engine/MapGenerator';
import type { EnemyCharacterId } from '../Character';

function makeNode(overrides: Partial<MapNode> = {}): MapNode {
  return { id: 'f1n0', floor: 1, index: 0, type: 'normal', enemyId: 'shizu', cleared: false, ...overrides };
}

describe('createNewRun', () => {
  it('initializes destiny/tongbao/floor/roster and a 36-layer map', () => {
    const run = createNewRun(createRng(1));
    expect(run.destiny).toBe(INITIAL_DESTINY);
    expect(run.destinyMax).toBe(INITIAL_DESTINY_MAX);
    expect(run.tongbao).toBe(INITIAL_TONGBAO);
    expect(run.floor).toBe(1);
    expect(run.roster).toHaveLength(1);
    expect(run.buciCards).toHaveLength(0);
    expect(run.layers).toHaveLength(36);
    expect(run.bossKills).toBe(0);
    expect(run.battlesWon).toBe(0);
    expect(run.permanentSuitBans).toEqual([]);
  });

  it('is reproducible for the same seed', () => {
    expect(createNewRun(createRng(9))).toEqual(createNewRun(createRng(9)));
  });

  it('uses the given initialCharacter as the starting roster', () => {
    const run = createNewRun(createRng(1), 'niugao');
    expect(run.roster).toEqual(['niugao']);
  });
});

describe('calcDestinyLoss', () => {
  it('computes ceil(percent / 4)', () => {
    expect(calcDestinyLoss(80, false)).toBe(20);
    expect(calcDestinyLoss(1, false)).toBe(1);
    expect(calcDestinyLoss(0, false)).toBe(0);
  });

  it('doubles for bosses', () => {
    expect(calcDestinyLoss(80, true)).toBe(40);
    expect(calcDestinyLoss(1, true)).toBe(2);
    expect(calcDestinyLoss(0, true)).toBe(0);
  });
});

describe('tongbaoReward', () => {
  it('stays within range across 100 rolls', () => {
    const ranges = {
      normal: [8, 15],
      elite: [20, 30],
      boss: [40, 60],
    } as const;
    const rng = createRng(5);
    for (let i = 0; i < 100; i++) {
      for (const [type, [min, max]] of Object.entries(ranges)) {
        const v = tongbaoReward(type as keyof typeof ranges, rng);
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(min);
        expect(v).toBeLessThanOrEqual(max);
      }
    }
  });

  it('returns 0 for shop and event', () => {
    const rng = createRng(5);
    expect(tongbaoReward('shop', rng)).toBe(0);
    expect(tongbaoReward('event', rng)).toBe(0);
  });

  it('hits both endpoints eventually', () => {
    const rng = createRng(11);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      seen.add(tongbaoReward('normal', rng));
    }
    expect(seen.has(8)).toBe(true);
    expect(seen.has(15)).toBe(true);
  });
});

describe('interestOn', () => {
  it('awards 10 interest per full 100 tongbao', () => {
    expect(interestOn(0)).toBe(0);
    expect(interestOn(99)).toBe(0);
    expect(interestOn(100)).toBe(10);
    expect(interestOn(150)).toBe(10);
    expect(interestOn(199)).toBe(10);
    expect(interestOn(200)).toBe(20);
    expect(interestOn(250)).toBe(20);
    expect(interestOn(1000)).toBe(100);
  });
});

describe('applyVictory', () => {
  it('clears the node, advances floor, adds tongbao + interest and counts battles', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 100;
    const node = run.layers[0]!.find((n) => n.type === 'normal') ?? makeNode({ floor: 1, type: 'normal' });
    const settlement = applyVictory(run, node, createRng(2));
    expect(node.cleared).toBe(true);
    expect(run.floor).toBe(2);
    // 奖励 8-15，100 + 奖励 仍处 100-199 档，利息恒为 10
    expect(settlement.reward).toBeGreaterThanOrEqual(8);
    expect(settlement.reward).toBeLessThanOrEqual(15);
    expect(settlement.interest).toBe(10);
    expect(run.tongbao).toBe(100 + settlement.reward + 10);
    expect(run.battlesWon).toBe(1);
    expect(run.bossKills).toBe(0);
  });

  it('counts boss kills', () => {
    const run = createNewRun(createRng(1));
    run.floor = 9;
    const boss = run.layers[8]![0]!;
    expect(boss.type).toBe('boss');
    applyVictory(run, boss, createRng(3));
    expect(run.bossKills).toBe(1);
    expect(run.battlesWon).toBe(1);
    expect(run.floor).toBe(10);
  });

  it('does not advance floor when clearing a non-current floor node', () => {
    const run = createNewRun(createRng(1));
    run.floor = 5;
    const node = makeNode({ floor: 2, type: 'normal' });
    applyVictory(run, node, createRng(4));
    expect(run.floor).toBe(5);
  });
});

describe('applyDefeat', () => {
  it('deducts destiny by remaining enemy vitality percent', () => {
    const run = createNewRun(createRng(1));
    run.destiny = 100; // 扣减测试用足额天命，避免初始 40 天命不足以覆盖多次扣减
    applyDefeat(run, 80, false);
    expect(run.destiny).toBe(80);
  });

  it('floors destiny at 0', () => {
    const run = createNewRun(createRng(1));
    run.destiny = 100;
    applyDefeat(run, 100, true);
    expect(run.destiny).toBe(50);
    applyDefeat(run, 100, true);
    expect(run.destiny).toBe(0);
    applyDefeat(run, 100, true);
    expect(run.destiny).toBe(0);
  });

  it('does not change floor', () => {
    const run = createNewRun(createRng(1));
    applyDefeat(run, 40, false);
    expect(run.floor).toBe(1);
  });
});

describe('isRunOver / isRunComplete', () => {
  it('isRunOver when destiny reaches 0', () => {
    const run = createNewRun(createRng(1));
    expect(isRunOver(run)).toBe(false);
    run.destiny = 0;
    expect(isRunOver(run)).toBe(true);
  });

  it('isRunComplete when floor-36 boss is cleared', () => {
    const run = createNewRun(createRng(1));
    expect(isRunComplete(run)).toBe(false);
    run.layers[35]![0]!.cleared = true;
    expect(isRunComplete(run)).toBe(true);
  });
});

describe('enemyVitalityFor', () => {
  it('follows the floor curve', () => {
    expect(enemyVitalityFor(makeNode({ floor: 1, type: 'normal' }))).toBe(100);
    expect(enemyVitalityFor(makeNode({ floor: 5, type: 'normal' }))).toBe(500);
    expect(enemyVitalityFor(makeNode({ floor: 4, type: 'elite' }))).toBe(600);
    expect(enemyVitalityFor(makeNode({ floor: 6, type: 'boss' }))).toBe(900);
  });

  it('applies the 1.2x bonus to the floor-36 boss', () => {
    expect(enemyVitalityFor(makeNode({ floor: 36, type: 'boss' }))).toBe(6480);
  });

  it('returns 0 for non-battle nodes', () => {
    expect(enemyVitalityFor(makeNode({ floor: 3, type: 'shop', enemyId: undefined }))).toBe(0);
    expect(enemyVitalityFor(makeNode({ floor: 3, type: 'event', enemyId: undefined }))).toBe(0);
  });
});

describe('PLAYER_VITALITY', () => {
  it('is 500', () => {
    expect(PLAYER_VITALITY).toBe(500);
  });
});

describe('模式初始值（createNewRun）', () => {
  it('缺省 mode 保持标准局：36 层、天命 40/80、cycle 1', () => {
    const run = createNewRun(createRng(1));
    expect(run.mode).toBe('standard');
    expect(run.cycle).toBe(1);
    expect(run.destiny).toBe(40);
    expect(run.destinyMax).toBe(80);
    expect(run.layers).toHaveLength(36);
    expect(run.layers[8]![0]!.type).toBe('boss');
    expect(run.layers[17]![0]!.type).toBe('boss');
    expect(run.layers[26]![0]!.type).toBe('boss');
    expect(run.layers[35]![0]!.type).toBe('boss');
  });

  it('快速局：9 层、初始天命 60/100、cycle 1、仅第 9 层 Boss', () => {
    const run = createNewRun(createRng(1), 'hanxin', 'quick');
    expect(run.mode).toBe('quick');
    expect(run.cycle).toBe(1);
    expect(run.destiny).toBe(60);
    expect(run.destinyMax).toBe(100);
    expect(run.tongbao).toBe(INITIAL_TONGBAO);
    expect(run.floor).toBe(1);
    expect(run.layers).toHaveLength(9);
    for (let i = 0; i < 8; i++) {
      expect(run.layers[i]!.some((n) => n.type === 'boss')).toBe(false);
    }
    expect(run.layers[8]).toHaveLength(1);
    expect(run.layers[8]![0]!.type).toBe('boss');
    expect(['huangjinjun', 'nanmanjun', 'qiangdao']).toContain(run.layers[8]![0]!.enemyId);
    expect(playerBaseVitality(run)).toBe(600);
  });

  it('无尽模式：首轮 9 层、天命 40/80、cycle 1、Boss 在第 9 层（phase0）', () => {
    const run = createNewRun(createRng(1), 'hanxin', 'endless');
    expect(run.mode).toBe('endless');
    expect(run.cycle).toBe(1);
    expect(run.destiny).toBe(40);
    expect(run.destinyMax).toBe(80);
    expect(run.layers).toHaveLength(9);
    expect(run.layers[8]![0]!.type).toBe('boss');
    expect(['huangjinjun', 'nanmanjun', 'qiangdao']).toContain(run.layers[8]![0]!.enemyId);
    expect(playerBaseVitality(run)).toBe(500);
  });

  it('未知模式回退标准局', () => {
    const run = createNewRun(createRng(1), undefined, 'bogus' as unknown as 'quick');
    expect(run.mode).toBe('standard');
    expect(run.layers).toHaveLength(36);
    expect(run.destiny).toBe(40);
  });
});

describe('模式辅助函数', () => {
  it('playerBaseVitality：标准 500 / 快速 600（+100）/ 无尽 500', () => {
    expect(playerBaseVitality(createNewRun(createRng(1), undefined, 'standard'))).toBe(500);
    expect(playerBaseVitality(createNewRun(createRng(1), undefined, 'quick'))).toBe(600);
    expect(playerBaseVitality(createNewRun(createRng(1), undefined, 'endless'))).toBe(500);
  });

  it('runTotalFloors：quick 9 / standard 36 / endless null', () => {
    expect(runTotalFloors(createNewRun(createRng(1), undefined, 'quick'))).toBe(9);
    expect(runTotalFloors(createNewRun(createRng(1), undefined, 'standard'))).toBe(36);
    expect(runTotalFloors(createNewRun(createRng(1), undefined, 'endless'))).toBeNull();
  });

  it('chapterStartFloor 与 chapterMapOptions 对齐', () => {
    const quick = createNewRun(createRng(1), undefined, 'quick');
    expect(chapterStartFloor(quick)).toBe(1);
    const standard = createNewRun(createRng(1), undefined, 'standard');
    expect(chapterStartFloor(standard)).toBe(1);
    expect(chapterMapOptions('standard', 1)).toEqual({
      floors: 36, startFloor: 1, bossFloors: [9, 18, 27, 36], bossPoolPhase: 0,
    });
    expect(chapterMapOptions('quick', 1)).toEqual({
      floors: 9, startFloor: 1, bossFloors: [9], bossPoolPhase: 0,
    });
    expect(chapterMapOptions('endless', 2)).toEqual({
      floors: 9, startFloor: 10, bossFloors: [18], bossPoolPhase: 1,
    });
  });

  it('runProgressText：快速 第 x / 9 层；标准 第 x / 36 层；无尽 第 x 层 · 第 y 轮', () => {
    const quick = createNewRun(createRng(1), undefined, 'quick');
    quick.floor = 3;
    expect(runProgressText(quick)).toBe('第 3 / 9 层');
    quick.floor = 10; // 通关后层数越界显示钳制
    expect(runProgressText(quick)).toBe('第 9 / 9 层');

    const standard = createNewRun(createRng(1), undefined, 'standard');
    standard.floor = 3;
    expect(runProgressText(standard)).toBe('第 3 / 36 层');

    const endless = createNewRun(createRng(1), undefined, 'endless');
    endless.floor = 13;
    endless.cycle = 2;
    expect(runProgressText(endless)).toBe('第 13 层 · 第 2 轮');
  });

  it('runTopBarText：快速/标准带模式名与 N/总 层；无尽带轮次括号', () => {
    const quick = createNewRun(createRng(1), undefined, 'quick');
    quick.floor = 3;
    expect(runTopBarText(quick)).toBe('快速局 · 第 3/9 层');
    const standard = createNewRun(createRng(1), undefined, 'standard');
    standard.floor = 3;
    expect(runTopBarText(standard)).toBe('标准局 · 第 3/36 层');
    const endless = createNewRun(createRng(1), undefined, 'endless');
    endless.floor = 13;
    endless.cycle = 2;
    expect(runTopBarText(endless)).toBe('无尽 · 第 13 层（第 2 轮）');
  });
});

describe('isRunComplete 模式差异', () => {
  it('快速局：击败第 9 层 Boss 才通关，与 MAP_FLOORS 无关', () => {
    const run = createNewRun(createRng(1), undefined, 'quick');
    expect(isRunComplete(run)).toBe(false);
    // 清掉第 1 层节点不算通关
    const first = run.layers[0]![0]!;
    applyVictory(run, first, createRng(2));
    expect(isRunComplete(run)).toBe(false);
    // 清掉第 9 层 Boss → 通关
    run.floor = 9;
    applyVictory(run, run.layers[8]![0]!, createRng(2));
    expect(isRunComplete(run)).toBe(true);
  });

  it('无尽模式：即使清了本轮 Boss 也永远不算“通关”', () => {
    const run = createNewRun(createRng(1), undefined, 'endless');
    run.layers[8]![0]!.cleared = true;
    expect(isRunComplete(run)).toBe(false);
  });

  it('标准局：仍以第 36 层 Boss 是否通过判定', () => {
    const run = createNewRun(createRng(1), undefined, 'standard');
    run.floor = 36;
    applyVictory(run, run.layers[35]![0]!, createRng(2));
    expect(isRunComplete(run)).toBe(true);
  });
});

describe('applyVictory 无尽循环', () => {
  const PHASE_POOLS: Record<number, EnemyCharacterId[]> = {
    0: ['huangjinjun', 'nanmanjun', 'qiangdao'],
    1: ['xiliang_army', 'xiongnu_army'],
    2: ['mongol_army', 'banner_army'],
    3: ['mongol_army', 'banner_army', 'xiliang_army', 'xiongnu_army'],
  };

  it('击败第 1 轮 Boss：自动生成第 2 轮 9 层（10..18，Boss 18 用 phase1），floor 站上 10', () => {
    const run = createNewRun(createRng(3), 'hanxin', 'endless');
    const oldLayers = run.layers;
    run.floor = 9;
    const boss = run.layers[8]![0]!;
    expect(boss.id).toBe('f9n0');
    expect(boss.type).toBe('boss');

    const settlement = applyVictory(run, boss, createRng(4), 50);

    expect(boss.cleared).toBe(true);
    expect(run.cycle).toBe(2);
    expect(run.floor).toBe(10);
    expect(run.layers).not.toBe(oldLayers);
    expect(run.layers).toHaveLength(9);
    expect(run.layers[0]![0]!.floor).toBe(10);
    expect(run.layers[8]).toHaveLength(1);
    const nextBoss = run.layers[8]![0]!;
    expect(nextBoss.type).toBe('boss');
    expect(nextBoss.floor).toBe(18);
    expect(nextBoss.id).toBe('f18n0');
    expect(PHASE_POOLS[1]).toContain(nextBoss.enemyId);
    expect(run.layers.flat().every((n) => n.floor >= 10 && n.floor <= 18)).toBe(true);
    expect(new Set(run.layers.flat().map((n) => n.id)).size).toBe(run.layers.flat().length);
    // 新一轮地图节点全部未通过
    expect(run.layers.flat().every((n) => !n.cleared)).toBe(true);
    expect(run.bossKills).toBe(1);
    expect(run.battlesWon).toBe(1);
    expect(isRunComplete(run)).toBe(false);
    expect(chapterStartFloor(run)).toBe(10);
    // 结算结构不变
    expect(settlement).toEqual({ reward: 50, interest: interestOn(INITIAL_TONGBAO + 50) });
  });

  it('连续三轮 Boss：轮次池 phase2 → phase3 → phase0，层号 19/28/37', () => {
    const run = createNewRun(createRng(5), 'hanxin', 'endless');
    const expected = [
      { cycle: 2, bossFloor: 18, startFloor: 10, pool: 1 },
      { cycle: 3, bossFloor: 27, startFloor: 19, pool: 2 },
      { cycle: 4, bossFloor: 36, startFloor: 28, pool: 3 },
      { cycle: 5, bossFloor: 45, startFloor: 37, pool: 0 },
    ];
    for (const step of expected) {
      const currentBossFloor = run.layers[run.layers.length - 1]![0]!.floor;
      run.floor = currentBossFloor;
      const boss = run.layers[run.layers.length - 1]![0]!;
      applyVictory(run, boss, createRng(100 + step.cycle), 40);
      expect(run.cycle).toBe(step.cycle);
      expect(run.floor).toBe(step.startFloor);
      expect(run.layers).toHaveLength(9);
      expect(run.layers[8]![0]!.floor).toBe(step.bossFloor);
      expect(PHASE_POOLS[step.pool]).toContain(run.layers[8]![0]!.enemyId);
      expect(run.bossKills).toBe(step.cycle - 1);
      expect(isRunComplete(run)).toBe(false);
    }
  });

  it('在 Boss 层之前清普通节点只推进层数，不触发下一轮', () => {
    const run = createNewRun(createRng(6), 'hanxin', 'endless');
    run.floor = 8;
    const layersBefore = run.layers;
    applyVictory(run, run.layers[7]![0]!, createRng(7));
    expect(run.floor).toBe(9);
    expect(run.cycle).toBe(1);
    expect(run.layers).toBe(layersBefore);
  });
});

describe('enemyVitalityFor 模式/轮次倍率', () => {
  it('快速局：敌人 ×0.9，第 9 层 Boss 1215（无 ×1.2 终章加成）', () => {
    const run = createNewRun(createRng(1), undefined, 'quick');
    expect(enemyVitalityFor(makeNode({ floor: 1, type: 'normal' }), run)).toBe(90);
    expect(enemyVitalityFor(makeNode({ floor: 4, type: 'elite' }), run)).toBe(540);
    expect(enemyVitalityFor(makeNode({ floor: 9, type: 'boss' }), run)).toBe(1215);
    expect(enemyVitalityFor(makeNode({ floor: 3, type: 'shop' }), run)).toBe(0);
  });

  it('标准局（有 run）：与旧单参曲线一致，第 36 层 Boss 仍为 6480', () => {
    const run = createNewRun(createRng(1), undefined, 'standard');
    expect(enemyVitalityFor(makeNode({ floor: 1, type: 'normal' }), run)).toBe(100);
    expect(enemyVitalityFor(makeNode({ floor: 36, type: 'boss' }), run)).toBe(6480);
    expect(enemyVitalityFor(makeNode({ floor: 36, type: 'elite' }), run)).toBe(5400);
    // 无 run 的旧调用默认标准局
    expect(enemyVitalityFor(makeNode({ floor: 36, type: 'boss' }))).toBe(6480);
  });

  it('无尽模式：每轮敌人倍率 ×(1 + 0.15 × (cycle - 1)) 四舍五入', () => {
    const run = createNewRun(createRng(1), undefined, 'endless');
    expect(enemyVitalityFor(makeNode({ floor: 9, type: 'boss' }), run)).toBe(1350);
    expect(enemyVitalityFor(makeNode({ floor: 5, type: 'normal' }), run)).toBe(500);

    run.cycle = 2;
    expect(enemyVitalityFor(makeNode({ floor: 10, type: 'normal' }), run)).toBe(1150); // 1000 × 1.15
    expect(enemyVitalityFor(makeNode({ floor: 12, type: 'elite' }), run)).toBe(2070); // 1800 × 1.15
    expect(enemyVitalityFor(makeNode({ floor: 18, type: 'boss' }), run)).toBe(3105); // 2700 × 1.15

    run.cycle = 3;
    expect(enemyVitalityFor(makeNode({ floor: 19, type: 'normal' }), run)).toBe(2470); // 1900 × 1.3
    expect(enemyVitalityFor(makeNode({ floor: 27, type: 'boss' }), run)).toBe(5265); // 4050 × 1.3

    run.cycle = 4;
    // 无尽第 4 轮 Boss 36 只吃轮次倍率 1.45，不吃标准局终章 ×1.2
    expect(enemyVitalityFor(makeNode({ floor: 36, type: 'boss' }), run)).toBe(7830); // 5400 × 1.45
  });
});
