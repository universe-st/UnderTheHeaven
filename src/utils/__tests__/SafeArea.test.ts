import { describe, expect, it } from 'vitest';
import { SAFE_EDGE_X_BASE, SAFE_EDGE_Y_BASE, computeSafeInsets } from '../SafeArea';

describe('computeSafeInsets', () => {
  it('桌面/无安全区时回退到画布内固定安全边', () => {
    const i = computeSafeInsets({ left: 0, right: 0, top: 0, bottom: 0 }, 2400, 1080);
    expect(i).toEqual({ left: SAFE_EDGE_X_BASE, right: SAFE_EDGE_X_BASE, top: SAFE_EDGE_Y_BASE, bottom: SAFE_EDGE_Y_BASE });
  });

  it('手机有挖孔/圆角 inset 时按 FIT 缩放并放大到画布坐标', () => {
    // 800×360 视口：scale=0.3333；44 CSS px → 132 画布 px ×1.35 = 178.2
    const i = computeSafeInsets({ left: 44, right: 44, top: 0, bottom: 24 }, 800, 360);
    expect(i.left).toBeCloseTo(178.2, 1);
    expect(i.right).toBeCloseTo(178.2, 1);
    expect(i.top).toBe(SAFE_EDGE_Y_BASE);
    expect(i.bottom).toBeGreaterThan(SAFE_EDGE_Y_BASE);
  });

  it('异常巨大 inset 会被钳制，不会把 HUD 挤到画面中央', () => {
    const i = computeSafeInsets({ left: 99999, right: 99999, top: 99999, bottom: 99999 }, 400, 200);
    expect(i.left).toBeLessThanOrEqual(2400 * 0.12);
    expect(i.bottom).toBeLessThanOrEqual(1080 * 0.12);
  });

  it('无效视口尺寸不产生 NaN', () => {
    const i = computeSafeInsets({ left: 10, right: 10, top: 10, bottom: 10 }, 0, 0);
    expect(Number.isFinite(i.left)).toBe(true);
    expect(Number.isFinite(i.bottom)).toBe(true);
  });
});
