import { describe, it, expect } from 'vitest';
import {
  GAME_MODES,
  getGameMode,
  defaultGameMode,
  modeTotalFloors,
  bossPoolPhaseForFloor,
  nextBossPoolPhase,
  BOSS_POOL_PHASE_COUNT,
  DEFAULT_GAME_MODE_ID,
} from '../GameModes';

describe('GAME_MODES 配置', () => {
  it('按 quick → standard → endless 有序导出三个模式', () => {
    expect(GAME_MODES.map((m) => m.id)).toEqual(['quick', 'standard', 'endless']);
  });

  it('快速局：9 层 1 个 Boss，初始天命 60/100，气数 +100，敌人 ×0.9', () => {
    const quick = getGameMode('quick');
    expect(quick.name).toBe('快速局');
    expect(quick.chapterFloors).toBe(9);
    expect(quick.initialFloors).toBe(9);
    expect(quick.bossEvery).toBe(9);
    expect(quick.initialDestiny).toBe(60);
    expect(quick.initialDestinyMax).toBe(100);
    expect(quick.playerVitalityBonus).toBe(100);
    expect(quick.enemyVitalityScale).toBe(0.9);
    expect(quick.enemyScalePerCycle).toBe(0);
    expect(quick.endless).toBe(false);
    expect(quick.difficulty).toBeGreaterThanOrEqual(1);
    expect(quick.difficulty).toBeLessThanOrEqual(3);
  });

  it('标准局：36 层 4 个 Boss，初始天命 40/80，气数 500，敌人 ×1', () => {
    const standard = getGameMode('standard');
    expect(standard.name).toBe('标准局');
    expect(standard.chapterFloors).toBe(9);
    expect(standard.initialFloors).toBe(36);
    expect(standard.bossEvery).toBe(9);
    expect(standard.initialDestiny).toBe(40);
    expect(standard.initialDestinyMax).toBe(80);
    expect(standard.playerVitalityBonus).toBe(0);
    expect(standard.enemyVitalityScale).toBe(1);
    expect(standard.enemyScalePerCycle).toBe(0);
    expect(standard.endless).toBe(false);
    expect(standard.difficulty).toBeGreaterThanOrEqual(1);
    expect(standard.difficulty).toBeLessThanOrEqual(3);
  });

  it('无尽模式：每轮 9 层，初始天命 40/80，敌人每轮 +15%，永不通关', () => {
    const endless = getGameMode('endless');
    expect(endless.name).toBe('无尽模式');
    expect(endless.chapterFloors).toBe(9);
    expect(endless.initialFloors).toBe(9);
    expect(endless.bossEvery).toBe(9);
    expect(endless.initialDestiny).toBe(40);
    expect(endless.initialDestinyMax).toBe(80);
    expect(endless.playerVitalityBonus).toBe(0);
    expect(endless.enemyVitalityScale).toBe(1);
    expect(endless.enemyScalePerCycle).toBeCloseTo(0.15);
    expect(endless.endless).toBe(true);
    expect(endless.difficulty).toBeGreaterThanOrEqual(1);
    expect(endless.difficulty).toBeLessThanOrEqual(3);
  });

  it('每个模式都有展示用的名称、副标题与描述', () => {
    for (const mode of GAME_MODES) {
      expect(mode.name.length).toBeGreaterThan(0);
      expect(mode.subtitle.length).toBeGreaterThan(0);
      expect(mode.description.length).toBeGreaterThan(10);
    }
  });
});

describe('getGameMode / defaultGameMode', () => {
  it('已知 id 返回对应配置对象', () => {
    expect(getGameMode('quick')).toBe(GAME_MODES[0]);
    expect(getGameMode('standard')).toBe(GAME_MODES[1]);
    expect(getGameMode('endless')).toBe(GAME_MODES[2]);
  });

  it('未知 id 回退标准局', () => {
    expect(getGameMode('unknown-mode' as unknown as 'quick').id).toBe('standard');
    expect(getGameMode('' as unknown as 'quick').id).toBe('standard');
    expect(getGameMode(undefined).id).toBe('standard');
    expect(getGameMode(null).id).toBe('standard');
  });

  it('defaultGameMode 为标准局', () => {
    expect(DEFAULT_GAME_MODE_ID).toBe('standard');
    expect(defaultGameMode().id).toBe('standard');
  });

  it('modeTotalFloors：quick 9 / standard 36 / endless null', () => {
    expect(modeTotalFloors('quick')).toBe(9);
    expect(modeTotalFloors('standard')).toBe(36);
    expect(modeTotalFloors('endless')).toBeNull();
    expect(modeTotalFloors(getGameMode('quick'))).toBe(9);
  });
});

describe('Boss 池阶段', () => {
  it('4 个阶段一轮回：9/18/27/36 → 0/1/2/3，45 → 0', () => {
    expect(BOSS_POOL_PHASE_COUNT).toBe(4);
    expect(bossPoolPhaseForFloor(9)).toBe(0);
    expect(bossPoolPhaseForFloor(18)).toBe(1);
    expect(bossPoolPhaseForFloor(27)).toBe(2);
    expect(bossPoolPhaseForFloor(36)).toBe(3);
    expect(bossPoolPhaseForFloor(45)).toBe(0);
    expect(bossPoolPhaseForFloor(54)).toBe(1);
  });

  it('nextBossPoolPhase 返回下一个 Boss 的阶段并循环', () => {
    expect(nextBossPoolPhase(9)).toBe(1);
    expect(nextBossPoolPhase(18)).toBe(2);
    expect(nextBossPoolPhase(27)).toBe(3);
    expect(nextBossPoolPhase(36)).toBe(0);
  });
});
