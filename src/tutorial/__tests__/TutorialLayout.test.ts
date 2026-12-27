import { describe, expect, it } from 'vitest';
import {
  TUTORIAL_FONT,
  TUTORIAL_ILLUSTRATION_BASE_H,
  TUTORIAL_ILLUSTRATION_BASE_W,
  computeTutorialLayout,
  tutorialRectInside,
  tutorialRectsOverlap,
} from '../TutorialLayout';
import type { TutorialInsets, TutorialLayout } from '../TutorialLayout';

const CANVAS = { x: 0, y: 0, w: 2400, h: 1080 };
const SAFE_BASE: TutorialInsets = { left: 64, right: 64, top: 36, bottom: 36 };
const NOTCH: TutorialInsets = { left: 180, right: 180, top: 24, bottom: 24 };
const EXTREME: TutorialInsets = { left: 300, right: 300, top: 80, bottom: 80 };
const INVALID: Partial<TutorialInsets> = { left: Number.NaN, right: -50, top: Number.POSITIVE_INFINITY, bottom: 0 };

function assertCommonInvariants(layout: TutorialLayout): void {
  const { content, text, illustration, nav, header, edges } = layout;

  // 内容不越出画布，并保留 ≥64px 的左右安全边距
  expect(edges.left).toBeGreaterThanOrEqual(64);
  expect(edges.right).toBeLessThanOrEqual(2400 - 64);
  expect(tutorialRectInside(content, CANVAS)).toBe(true);
  expect(tutorialRectInside(illustration, CANVAS)).toBe(true);
  expect(tutorialRectInside(header.exit, CANVAS)).toBe(true);
  expect(tutorialRectInside(nav.prev, CANVAS)).toBe(true);
  expect(tutorialRectInside(nav.next, CANVAS)).toBe(true);
  const textRect = { x: text.x, y: text.top, w: text.w, h: text.bottom - text.top };
  expect(tutorialRectInside(textRect, content)).toBe(true);
  expect(tutorialRectInside(illustration, content)).toBe(true);

  // 标题栏、主内容、底部导航纵向互不重叠
  expect(header.exit.y + header.exit.h).toBeLessThanOrEqual(content.y);
  expect(content.y + content.h).toBeLessThanOrEqual(nav.prev.y);
  expect(content.y + content.h).toBeLessThanOrEqual(nav.next.y);

  // 左栏文字与右栏插图不相交
  expect(text.x + text.w).toBeLessThanOrEqual(illustration.x);

  // 底部按钮尺寸与点击区要求
  expect(nav.prev.h).toBeGreaterThanOrEqual(76);
  expect(nav.prev.w).toBeGreaterThanOrEqual(300);
  expect(nav.next.h).toBeGreaterThanOrEqual(80);
  expect(nav.next.w).toBeGreaterThanOrEqual(360);
  expect(nav.dotHitSize).toBeGreaterThanOrEqual(48);
  expect(header.exit.h).toBeGreaterThanOrEqual(72);
  expect(header.exit.w).toBeGreaterThanOrEqual(300);

  // 按钮互不重叠，圆点区域夹在上一页/下一页按钮之间
  expect(tutorialRectsOverlap(nav.prev, nav.next)).toBe(false);
  expect(tutorialRectsOverlap(header.exit, content)).toBe(false);
  expect(nav.dotsCenterX - 4 * nav.dotSpacing).toBeGreaterThan(nav.prev.x + nav.prev.w);
  expect(nav.dotsCenterX + 4 * nav.dotSpacing).toBeLessThan(nav.next.x);

  // 正文/按钮字号达到大字号要求
  expect(TUTORIAL_FONT.subtitle).toBeGreaterThanOrEqual(30);
  expect(TUTORIAL_FONT.bullet).toBeGreaterThanOrEqual(30);
  expect(TUTORIAL_FONT.bulletMin).toBeGreaterThanOrEqual(28);
  expect(TUTORIAL_FONT.title).toBeGreaterThanOrEqual(54);
  expect(TUTORIAL_FONT.title).toBeLessThanOrEqual(62);
  expect(TUTORIAL_FONT.button).toBeGreaterThanOrEqual(32);

  // 插图保持 1190:686 比例，且不会超出设计基准
  expect(illustration.w / illustration.h).toBeCloseTo(TUTORIAL_ILLUSTRATION_BASE_W / TUTORIAL_ILLUSTRATION_BASE_H, 5);
  expect(illustration.scale).toBeGreaterThan(0);
  expect(illustration.scale).toBeLessThanOrEqual(1);
}

describe('TutorialLayout', () => {
  it('默认 2400×1080（安全边距 64/36）落在设计位置', () => {
    const layout = computeTutorialLayout(SAFE_BASE);
    assertCommonInvariants(layout);
    expect(layout.headerY).toBe(86);
    expect(layout.content.x).toBe(100);
    expect(layout.content.y).toBe(144);
    expect(layout.content.x + layout.content.w).toBe(2300);
    expect(layout.content.y + layout.content.h).toBe(898);
    expect(layout.illustration.x).toBeGreaterThanOrEqual(1000);
    expect(layout.illustration.x + layout.illustration.w).toBeLessThanOrEqual(2300);
    expect(layout.illustration.scale).toBe(1);
    expect(layout.text.w).toBeGreaterThanOrEqual(840);
    expect(layout.text.w).toBeLessThanOrEqual(860);
    expect(layout.nav.prev.y).toBe(924);
    expect(layout.nav.next.y).toBe(922);
    expect(layout.nav.dotsCenterX).toBeGreaterThan(layout.nav.prev.x + layout.nav.prev.w);
  });

  it('未提供安全边距时与 0 边距一致', () => {
    const a = computeTutorialLayout();
    const b = computeTutorialLayout({ left: 0, right: 0, top: 0, bottom: 0 });
    expect(a).toEqual(b);
    assertCommonInvariants(a);
  });

  it('刘海屏（左右 180）下插图等比缩小并保持在安全区内', () => {
    const layout = computeTutorialLayout(NOTCH);
    assertCommonInvariants(layout);
    expect(layout.edges.left).toBe(180);
    expect(layout.edges.right).toBe(2400 - 180);
    expect(layout.content.x).toBe(180);
    expect(layout.illustration.scale).toBeLessThan(1);
    expect(layout.illustration.x).toBeGreaterThanOrEqual(layout.text.x + layout.text.w);
    expect(layout.text.w).toBeGreaterThanOrEqual(760);
  });

  it('极端安全边距（300/80）下所有元素仍在画布内且区域不重叠', () => {
    const layout = computeTutorialLayout(EXTREME);
    assertCommonInvariants(layout);
    expect(layout.content.x).toBe(300);
    expect(layout.content.y + layout.content.h).toBeLessThanOrEqual(layout.nav.next.y);
    expect(layout.text.w).toBeGreaterThanOrEqual(760);
  });

  it('非法安全边距输入被安全夹取，不产生 NaN', () => {
    const layout = computeTutorialLayout(INVALID);
    assertCommonInvariants(layout);
    for (const value of [
      layout.content.x, layout.content.y, layout.content.w, layout.content.h,
      layout.illustration.x, layout.illustration.y, layout.illustration.w, layout.illustration.h, layout.illustration.scale,
      layout.text.x, layout.text.w, layout.text.top, layout.text.bottom,
      layout.nav.prev.x, layout.nav.next.x, layout.nav.dotsCenterX, layout.nav.hintY,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('安全边距越大，内容左右边缘越向内收（至少不越过 64px 基线）', () => {
    const small = computeTutorialLayout({ left: 20, right: 20, top: 0, bottom: 0 });
    const large = computeTutorialLayout({ left: 220, right: 220, top: 0, bottom: 0 });
    expect(small.content.x).toBe(100);
    expect(large.content.x).toBe(220);
    expect(large.content.w).toBeLessThan(small.content.w);
  });
});
