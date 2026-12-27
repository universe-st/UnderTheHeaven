import { getAnimationSpeed, realMsToSceneMs, type AnimationSpeed } from '../settings/GameSettings';

/**
 * 伤害结算打击感（纯函数，无 Phaser 依赖）。
 *
 * 时间换算说明：
 * - Phaser 的 Clock.update 会对帧 delta 乘以 `time.timeScale`，Tween.update 会对帧 delta 乘以
 *   `tweens.timeScale`。场景通过 `applyAnimationSpeed(scene)` 把两者都设为玩家选择的动画速度后，
 *   `scene.time.delayedCall(D)` 的真实时长 = D / speed。
 * - 因此「最终伤害定格 0.5 秒真实时间」要把延迟设为 `realMsToSceneMs(500) = 500 × speed`
 *   （1×=500、1.5×=750、2×=1000、3×=1500 场景毫秒），真实时长恒为约 500ms。
 */

/** 最终伤害数字的真实停留时长（ms，真实时间；不受动画速度倍率影响） */
export const FINAL_DAMAGE_HOLD_REAL_MS = 500;

/** 顿帧期间 tween 时间倍率相对动画速度的系数（0.15 = 当前动画速度的 15%） */
export const HITSTOP_SPEED_FACTOR = 0.15;

/** 相机震动强度上限（视口占比）：避免超大伤害/连续命中造成剧烈抖动 */
export const MAX_SHAKE_INTENSITY = 0.016;
/** 相机震动时长上限（ms，真实时间） */
export const MAX_SHAKE_DURATION_MS = 460;
/** 单次顿帧时长上限（ms，真实时间） */
export const MAX_HITSTOP_MS = 130;

/** 低血量警示阈值：气数比例 ≤ 25% 时亮起克制的红色呼吸光 */
export const LOW_HP_WARNING_RATIO = 0.25;

export type DamageTier = 'none' | 'light' | 'medium' | 'heavy' | 'bomb' | 'empty_hand';

export interface ShakeProfile {
  tier: DamageTier;
  /** 相机震动持续时间（ms，真实时间；Camera Shake 不随 tween/time 的 timeScale 缩放） */
  durationMs: number;
  /** 相机震动强度（占视口比例） */
  intensity: number;
  /** 命中瞬间的顿帧时长（ms，真实时间）；0 表示不顿帧 */
  hitstopMs: number;
  /** 受击方侧边闪光强度（alpha 上限 0.6） */
  flashAlpha: number;
  /** 冲击环相对缩放系数 */
  ringScale: number;
  /** 命中火花数量（逐张牌命中时由调用方另传更少数量） */
  sparkCount: number;
}

const SHAKE_PROFILES: Record<DamageTier, ShakeProfile> = {
  none: { tier: 'none', durationMs: 0, intensity: 0, hitstopMs: 0, flashAlpha: 0, ringScale: 0, sparkCount: 0 },
  light: { tier: 'light', durationMs: 110, intensity: 0.004, hitstopMs: 0, flashAlpha: 0.16, ringScale: 0.85, sparkCount: 3 },
  medium: { tier: 'medium', durationMs: 180, intensity: 0.007, hitstopMs: 45, flashAlpha: 0.26, ringScale: 1.15, sparkCount: 5 },
  heavy: { tier: 'heavy', durationMs: 260, intensity: 0.0105, hitstopMs: 70, flashAlpha: 0.36, ringScale: 1.5, sparkCount: 8 },
  bomb: { tier: 'bomb', durationMs: 360, intensity: 0.014, hitstopMs: 95, flashAlpha: 0.48, ringScale: 1.9, sparkCount: 11 },
  empty_hand: { tier: 'empty_hand', durationMs: 430, intensity: 0.016, hitstopMs: 110, flashAlpha: 0.56, ringScale: 2.1, sparkCount: 13 },
};

/**
 * 伤害分级：
 * - 0 / 非法伤害 → none（不震屏、不出特效）
 * - 清空手牌（×5）→ empty_hand（最高档，凌驾于炸弹之上）
 * - 炸弹/王炸 → bomb
 * - ≥100 → heavy，≥50 → medium，其余 → light
 */
export function classifyDamageTier(damage: number, isBomb: boolean, isEmptyHand: boolean): DamageTier {
  if (!Number.isFinite(damage) || damage <= 0) return 'none';
  if (isEmptyHand) return 'empty_hand';
  if (isBomb) return 'bomb';
  if (damage >= 100) return 'heavy';
  if (damage >= 50) return 'medium';
  return 'light';
}

/** 按伤害档位返回相机震动/顿帧/闪光/冲击环参数（已套用上限钳制） */
export function shakeProfileFor(damage: number, isBomb: boolean, isEmptyHand: boolean = false): ShakeProfile {
  const base = SHAKE_PROFILES[classifyDamageTier(damage, isBomb, isEmptyHand)];
  return {
    ...base,
    durationMs: Math.min(base.durationMs, MAX_SHAKE_DURATION_MS),
    intensity: Math.min(base.intensity, MAX_SHAKE_INTENSITY),
    hitstopMs: Math.min(base.hitstopMs, MAX_HITSTOP_MS),
    flashAlpha: Math.min(base.flashAlpha, 0.6),
  };
}

/**
 * 最终伤害定格时长：传给 `scene.time.delayedCall` / tween `duration` 的「场景毫秒」数值。
 *
 * 场景 `time.timeScale = tweens.timeScale = speed` 时，返回 `500 × speed`，实际停留 ≈ 500ms 真实时间：
 * 1× → 500，1.5× → 750，2× → 1000，3× → 1500。
 */
export function finalDamageHoldSceneMs(
  speed: number = getAnimationSpeed(),
  realMs: number = FINAL_DAMAGE_HOLD_REAL_MS,
): number {
  if (!Number.isFinite(speed) || speed <= 0) return realMs;
  return realMsToSceneMs(realMs, speed as AnimationSpeed);
}

/** 把场景延迟换算回真实时长（ms）——用于单测/调试验证真实定格是否保持 500ms */
export function sceneMsToRealMs(sceneMs: number, speed: number = getAnimationSpeed()): number {
  if (!Number.isFinite(speed) || speed <= 0) return sceneMs;
  return sceneMs / speed;
}

export interface BigPlayCallout {
  title: string;
  sub: string;
}

/**
 * 大牌型横幅文案：
 * - 清空手牌（含炸弹/王炸清空）→ 「清空 ×5」
 * - 炸弹/王炸 → 对应牌型名
 * - 普通牌型 → null（不显示横幅）
 */
export function bigPlayCallout(
  isBomb: boolean,
  isEmptyHand: boolean,
  bombLabel: string = '炸弹',
): BigPlayCallout | null {
  const label = bombLabel === '王炸' ? '王炸' : '炸弹';
  if (isEmptyHand && isBomb) {
    return { title: '清空 ×5', sub: `${label}清场 · 手牌打空` };
  }
  if (isEmptyHand) {
    return { title: '清空 ×5', sub: '手牌打空 · 伤害 ×5' };
  }
  if (isBomb) {
    return {
      title: label,
      sub: label === '王炸' ? '天下无双 · 一击定音' : '震天撼地 · 一击定音',
    };
  }
  return null;
}
