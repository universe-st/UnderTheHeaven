import { describe, expect, it } from 'vitest';
import {
  FONT_SIZE,
  MIN_READABLE_FONT_PX,
  MIN_TOUCH_TARGET_PX,
  TOUCH_TARGET,
  animationSpeedOptionLabel,
  animationSpeedRowLabel,
  formatAnimationSpeed,
} from '../typography';

describe('typography 可读性与触控基线', () => {
  it('正文/辅助字号不低于 26px，按钮与标题满足可读性档位', () => {
    expect(MIN_READABLE_FONT_PX).toBe(26);
    expect(FONT_SIZE.caption).toBeGreaterThanOrEqual(26);
    expect(FONT_SIZE.bodySmall).toBeGreaterThanOrEqual(28);
    expect(FONT_SIZE.body).toBeGreaterThanOrEqual(30);
    expect(FONT_SIZE.button).toBeGreaterThanOrEqual(36);
    expect(FONT_SIZE.modalTitle).toBeGreaterThanOrEqual(42);
    expect(FONT_SIZE.hero).toBeGreaterThanOrEqual(60);
  });

  it('字号档位严格递增', () => {
    const ordered = [
      FONT_SIZE.caption,
      FONT_SIZE.bodySmall,
      FONT_SIZE.label,
      FONT_SIZE.body,
      FONT_SIZE.buttonCompact,
      FONT_SIZE.button,
      FONT_SIZE.sectionTitle,
      FONT_SIZE.modalTitle,
      FONT_SIZE.sceneTitle,
      FONT_SIZE.hero,
    ];
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i]).toBeGreaterThan(ordered[i - 1]!);
    }
  });

  it('触控目标最小尺寸 ≥ 72px', () => {
    expect(MIN_TOUCH_TARGET_PX).toBeGreaterThanOrEqual(72);
    expect(TOUCH_TARGET.min).toBeGreaterThanOrEqual(72);
    expect(TOUCH_TARGET.comfortable).toBeGreaterThanOrEqual(TOUCH_TARGET.min);
  });

  it('动画速度文案：1× / 1.5× / 2× / 3×', () => {
    expect(formatAnimationSpeed(1)).toBe('1×');
    expect(formatAnimationSpeed(1.5)).toBe('1.5×');
    expect(formatAnimationSpeed(2)).toBe('2×');
    expect(formatAnimationSpeed(3)).toBe('3×');
    expect(animationSpeedRowLabel(1.5)).toBe('动画速度：1.5×');
    expect(animationSpeedOptionLabel(3)).toBe('3×');
  });
});
