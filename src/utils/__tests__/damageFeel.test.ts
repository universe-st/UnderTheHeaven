import { describe, expect, it } from 'vitest';
import {
  FINAL_DAMAGE_HOLD_REAL_MS,
  LOW_HP_WARNING_RATIO,
  MAX_HITSTOP_MS,
  MAX_SHAKE_DURATION_MS,
  MAX_SHAKE_INTENSITY,
  bigPlayCallout,
  classifyDamageTier,
  finalDamageHoldSceneMs,
  sceneMsToRealMs,
  shakeProfileFor,
} from '../damageFeel';
import { divideByAnimationSpeed, realMsToSceneMs } from '../../settings/GameSettings';

describe('classifyDamageTier', () => {
  it('按伤害阈值分级（<50 轻 / ≥50 中 / ≥100 重）', () => {
    expect(classifyDamageTier(1, false, false)).toBe('light');
    expect(classifyDamageTier(49, false, false)).toBe('light');
    expect(classifyDamageTier(50, false, false)).toBe('medium');
    expect(classifyDamageTier(99, false, false)).toBe('medium');
    expect(classifyDamageTier(100, false, false)).toBe('heavy');
    expect(classifyDamageTier(999, false, false)).toBe('heavy');
  });

  it('炸弹/王炸固定为 bomb 档，清空手牌为最高档 empty_hand', () => {
    expect(classifyDamageTier(10, true, false)).toBe('bomb');
    expect(classifyDamageTier(500, true, false)).toBe('bomb');
    expect(classifyDamageTier(500, false, true)).toBe('empty_hand');
    expect(classifyDamageTier(500, true, true)).toBe('empty_hand');
  });

  it('0 / 负数 / 非数字归为 none', () => {
    expect(classifyDamageTier(0, false, false)).toBe('none');
    expect(classifyDamageTier(0, true, true)).toBe('none');
    expect(classifyDamageTier(-10, false, false)).toBe('none');
    expect(classifyDamageTier(Number.NaN, false, false)).toBe('none');
    expect(classifyDamageTier(Number.POSITIVE_INFINITY, false, false)).toBe('none');
  });
});

describe('shakeProfileFor', () => {
  it('档位越高震动越强、顿帧越久（单调递增），且 none 无任何反馈', () => {
    const none = shakeProfileFor(0, false, false);
    expect(none.durationMs).toBe(0);
    expect(none.intensity).toBe(0);
    expect(none.hitstopMs).toBe(0);

    const tiers = [
      shakeProfileFor(20, false, false),
      shakeProfileFor(60, false, false),
      shakeProfileFor(150, false, false),
      shakeProfileFor(20, true, false),
      shakeProfileFor(20, false, true),
    ];
    expect(tiers.map(t => t.tier)).toEqual(['light', 'medium', 'heavy', 'bomb', 'empty_hand']);
    for (let i = 1; i < tiers.length; i++) {
      expect(tiers[i]!.intensity).toBeGreaterThan(tiers[i - 1]!.intensity);
      expect(tiers[i]!.durationMs).toBeGreaterThan(tiers[i - 1]!.durationMs);
      expect(tiers[i]!.hitstopMs).toBeGreaterThanOrEqual(tiers[i - 1]!.hitstopMs);
      expect(tiers[i]!.flashAlpha).toBeGreaterThan(tiers[i - 1]!.flashAlpha);
    }
    expect(tiers[0]!.hitstopMs).toBe(0);
    expect(tiers[3]!.hitstopMs).toBeGreaterThan(0);
    expect(tiers[4]!.hitstopMs).toBeGreaterThan(0);
  });

  it('所有档位都受上限钳制，避免癫痫式抖动', () => {
    for (const [dmg, bomb, empty] of [[10, false, false], [60, false, false], [200, false, false], [200, true, false], [200, false, true]] as const) {
      const p = shakeProfileFor(dmg, bomb, empty);
      expect(p.intensity).toBeLessThanOrEqual(MAX_SHAKE_INTENSITY);
      expect(p.durationMs).toBeLessThanOrEqual(MAX_SHAKE_DURATION_MS);
      expect(p.hitstopMs).toBeLessThanOrEqual(MAX_HITSTOP_MS);
      expect(p.flashAlpha).toBeLessThanOrEqual(0.6);
    }
  });

  it('低血量警示阈值为 25%', () => {
    expect(LOW_HP_WARNING_RATIO).toBe(0.25);
  });
});

describe('最终伤害定格换算（真实 500ms）', () => {
  it('场景 timeScale=1/1.5/2/3 时，延迟 = 500 × speed，真实停留约 500ms', () => {
    expect(FINAL_DAMAGE_HOLD_REAL_MS).toBe(500);
    const cases = [
      { speed: 1 as const, sceneMs: 500 },
      { speed: 1.5 as const, sceneMs: 750 },
      { speed: 2 as const, sceneMs: 1000 },
      { speed: 3 as const, sceneMs: 1500 },
    ];
    for (const { speed, sceneMs } of cases) {
      const delay = finalDamageHoldSceneMs(speed);
      expect(delay).toBe(sceneMs);
      expect(delay).toBe(realMsToSceneMs(500, speed));
      // 场景延迟 ÷ 场景 timeScale = 真实时长
      expect(sceneMsToRealMs(delay, speed)).toBeCloseTo(500, 5);
      expect(sceneMsToRealMs(divideByAnimationSpeed(500, speed), speed)).toBeCloseTo(500, 5);
    }
  });

  it('回归：直接把旧版 divideByAnimationSpeed(500) 当作场景延迟会缩水', () => {
    // 旧写法把 500/speed 当延迟，真实时长只剩 500/speed²（1.5× 下约 222ms）——因此定格必须用 500 × speed。
    const oldStyleDelay = 500 / 1.5;
    expect(sceneMsToRealMs(oldStyleDelay, 1.5)).toBeCloseTo(222.22, 1);
    expect(sceneMsToRealMs(finalDamageHoldSceneMs(1.5), 1.5)).toBe(500);
  });

  it('非法倍率回退为 500ms，不产生 0 / NaN', () => {
    expect(finalDamageHoldSceneMs(0)).toBe(500);
    expect(finalDamageHoldSceneMs(-2)).toBe(500);
    expect(finalDamageHoldSceneMs(Number.NaN)).toBe(500);
    expect(sceneMsToRealMs(750, 0)).toBe(750);
  });
});

describe('bigPlayCallout', () => {
  it('清空手牌显示「清空 ×5」，炸弹/王炸显示牌型名，普通牌型不显示', () => {
    expect(bigPlayCallout(false, true)).toEqual({ title: '清空 ×5', sub: '手牌打空 · 伤害 ×5' });
    expect(bigPlayCallout(true, true, '王炸')?.title).toBe('清空 ×5');
    expect(bigPlayCallout(true, true, '王炸')?.sub).toContain('王炸清场');
    expect(bigPlayCallout(true, false, '炸弹')?.title).toBe('炸弹');
    expect(bigPlayCallout(true, false, '王炸')?.title).toBe('王炸');
    expect(bigPlayCallout(false, false)).toBeNull();
  });
});
