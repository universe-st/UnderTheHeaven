import type { AnimationSpeed } from '../settings/GameSettings';

/**
 * 全局字号 / 触控尺寸基线（画布 2400×1080，Phaser.Scale.FIT 等比缩放）。
 *
 * 可读性基线（GitHub issue #3）：
 * - 标题 42–60px；主按钮 36–38px；正文 28–32px；真正的辅助小字 ≥ 26px。
 * - 所有可点击目标（含透明热区）≥ 72px（2400 画布坐标）。
 * 新增 UI 优先使用这里的常量，不要各自写更小的魔法数字。
 */
export const FONT_SIZE = {
  hero: 100,
  sceneTitle: 54,
  modalTitle: 46,
  sectionTitle: 42,
  button: 38,
  buttonCompact: 34,
  body: 32,
  label: 30,
  bodySmall: 28,
  caption: 26,
} as const;

/** 正文最小字号：辅助说明 / 角标也不得低于此值 */
export const MIN_READABLE_FONT_PX = FONT_SIZE.caption;
/** 触控目标最小边长（2400 画布坐标，等效手机 44pt 以上） */
export const MIN_TOUCH_TARGET_PX = 72;

export const TOUCH_TARGET = {
  min: MIN_TOUCH_TARGET_PX,
  comfortable: 80,
} as const;

/** 动画速度显示文本：1 → '1×'，1.5 → '1.5×' */
export function formatAnimationSpeed(speed: AnimationSpeed): string {
  return `${speed}×`;
}

/** 战斗内设置面板的循环切换项文案 */
export function animationSpeedRowLabel(speed: AnimationSpeed): string {
  return `动画速度：${formatAnimationSpeed(speed)}`;
}

/** 主菜单设置面板的档位按钮文案 */
export function animationSpeedOptionLabel(speed: AnimationSpeed): string {
  return formatAnimationSpeed(speed);
}
