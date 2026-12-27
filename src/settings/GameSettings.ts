/**
 * 全局游戏体验设置（与音频设置分开存储）：
 * - animationSpeed：战斗/技能/界面动画速度倍率（1 / 1.5 / 2 / 3）
 *
 * 场景在 create() 开头调用 applyAnimationSpeed(this)，Phaser 的 TweenManager 与
 * Time.Clock 会统一按倍率加速；需要单独展示的停顿（如最终伤害定格）使用
 * `realMsToSceneMs(ms)` 把“希望玩家感知到的真实毫秒数”换算为场景内时长
 * （Phaser 的 Clock/TweenManager 已按 timeScale 加速，因此需要乘以倍率）。
 */

const STORAGE_KEY = 'uth_game_settings';

export type AnimationSpeed = 1 | 1.5 | 2 | 3;

export const ANIMATION_SPEED_OPTIONS: readonly AnimationSpeed[] = [1, 1.5, 2, 3];

export interface GameSettingsData {
  animationSpeed: AnimationSpeed;
}

export const DEFAULT_GAME_SETTINGS: GameSettingsData = {
  animationSpeed: 1.5,
};

function isAnimationSpeed(value: unknown): value is AnimationSpeed {
  return typeof value === 'number' && (ANIMATION_SPEED_OPTIONS as readonly number[]).includes(value);
}

function readStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.getItem(STORAGE_KEY);
      return localStorage;
    }
  } catch {
    // 隐私模式/沙箱环境不可用
  }
  return null;
}

export function loadGameSettings(): GameSettingsData {
  try {
    const raw = readStorage()?.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GameSettingsData>;
      if (isAnimationSpeed(parsed.animationSpeed)) {
        return { animationSpeed: parsed.animationSpeed };
      }
    }
  } catch {
    // 损坏数据回退默认值
  }
  return { ...DEFAULT_GAME_SETTINGS };
}

export function saveGameSettings(settings: GameSettingsData): void {
  try {
    const safe: GameSettingsData = {
      animationSpeed: isAnimationSpeed(settings.animationSpeed)
        ? settings.animationSpeed
        : DEFAULT_GAME_SETTINGS.animationSpeed,
    };
    readStorage()?.setItem(STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // 存储不可用时静默失败
  }
}

export function getAnimationSpeed(): AnimationSpeed {
  return loadGameSettings().animationSpeed;
}

export function setAnimationSpeed(speed: AnimationSpeed): void {
  saveGameSettings({ animationSpeed: speed });
}

/**
 * 把希望玩家感知到的真实时长换算为场景内延迟/补间时长。
 * 例：场景 timeScale=1.5 时，delayedCall(750) 的真实时长约为 500ms；
 * 因此 fixed-hold 应传 realMsToSceneMs(500) = 750。
 */
export function realMsToSceneMs(ms: number, speed: AnimationSpeed = getAnimationSpeed()): number {
  if (ms <= 0) return 0;
  return Math.max(1, Math.round(ms * speed));
}

/** @deprecated 语义易混淆；请改用 realMsToSceneMs */
export function divideByAnimationSpeed(ms: number, speed: AnimationSpeed = getAnimationSpeed()): number {
  return realMsToSceneMs(ms, speed);
}

/**
 * 在场景 create()/reset 时调用：把 Phaser 的补间与计时器统一设为玩家选择的动画速度。
 * 只影响视觉节奏，不影响战斗数值或回合顺序。
 */
export function applyAnimationSpeed(scene: {
  tweens: { timeScale: number };
  time: { timeScale: number };
}): AnimationSpeed {
  const speed = getAnimationSpeed();
  scene.tweens.timeScale = speed;
  scene.time.timeScale = speed;
  return speed;
}

/** 下一次动画速度档位（用于设置面板里的循环切换按钮） */
export function nextAnimationSpeed(current: AnimationSpeed): AnimationSpeed {
  const idx = ANIMATION_SPEED_OPTIONS.indexOf(current);
  return ANIMATION_SPEED_OPTIONS[(idx + 1) % ANIMATION_SPEED_OPTIONS.length]!;
}
