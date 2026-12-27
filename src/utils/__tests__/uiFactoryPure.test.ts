import { describe, it, expect } from 'vitest';
import {
  TITLE_PLATE,
  DISABLED_BUTTON_LAYOUT,
  computeTitlePlateLayout,
  layoutDisabledButtonContent,
} from '../uiFactoryPure';

describe('computeTitlePlateLayout', () => {
  it('30px 标题（实测高 35）底板高度 ≥ 42 且垂直居中于面板上边线', () => {
    const l = computeTitlePlateLayout(100, 340, 680, 92, 35);
    expect(l.height).toBeGreaterThanOrEqual(42);
    expect(l.height).toBe(35 + TITLE_PLATE.paddingY * 2);
    expect(l.y + l.height / 2).toBe(340);
    expect(l.textY).toBe(340);
  });

  it('底板宽度 = 实测文字宽 + 左右 padding，文字水平居中', () => {
    const l = computeTitlePlateLayout(100, 340, 680, 92, 35);
    expect(l.width).toBe(92 + TITLE_PLATE.paddingX * 2);
    expect(l.x).toBe(100 + TITLE_PLATE.edgeInset);
    expect(l.textX).toBeCloseTo(l.x + (l.width - 92) / 2, 5);
  });

  it('字号更大的标题按实测高度自适应（46px 高 → 66px 底板）', () => {
    const l = computeTitlePlateLayout(100, 340, 680, 150, 46);
    expect(l.height).toBe(66);
    expect(l.y).toBe(340 - 33);
  });

  it('矮标题不会低于最小高度，且文字仍居中', () => {
    const l = computeTitlePlateLayout(100, 340, 680, 20, 10);
    expect(l.height).toBe(TITLE_PLATE.minHeight);
    expect(l.textY).toBe(340);
  });

  it('标题文字超长时底板收缩到面板内宽（左右各留 edgeInset），不超出面板', () => {
    // 面板内宽 = 680 - 10*2 = 660；理想宽 = 640 + 32 = 672 > 660 → 660
    const l = computeTitlePlateLayout(100, 340, 680, 640, 35);
    expect(l.width).toBe(660);
    expect(l.x + l.width).toBe(100 + 680 - TITLE_PLATE.edgeInset);
    expect(l.textX).toBeCloseTo(l.x + (660 - 640) / 2, 5);
  });

  it('极端长标题：底板只加宽到能容纳完整文字，绝不裁字', () => {
    const l = computeTitlePlateLayout(100, 340, 680, 700, 35);
    expect(l.width).toBeGreaterThanOrEqual(700 + 8);
    expect(l.textX).toBeGreaterThanOrEqual(l.x);
    expect(l.textX + 700).toBeLessThanOrEqual(l.x + l.width);
  });

  it('可选参数覆盖 padding / 最小高度', () => {
    const l = computeTitlePlateLayout(0, 100, 500, 80, 30, {
      minHeight: 60,
      paddingX: 10,
      paddingY: 4,
      edgeInset: 4,
      radius: 12,
    });
    expect(l.height).toBe(60);
    expect(l.width).toBe(100);
    expect(l.x).toBe(4);
    expect(l.radius).toBe(12);
  });
});

describe('layoutDisabledButtonContent', () => {
  const base = { buttonW: 420, buttonH: 86, mainW: 211, mainH: 43 };

  it('无状态说明时主文字居中', () => {
    const l = layoutDisabledButtonContent(base);
    expect(l.mode).toBe('inline');
    expect(l.mainX).toBe(-211 / 2);
    expect(l.mainY).toBe(0);
    expect(l.totalWidth).toBe(211);
  });

  it('同排放得下：主文字 + 说明整体水平居中，间距 = gap，不重叠', () => {
    const l = layoutDisabledButtonContent({ ...base, hintW: 104, hintH: 30 });
    expect(l.mode).toBe('inline');
    expect(l.totalWidth).toBe(211 + DISABLED_BUTTON_LAYOUT.gap + 104);
    expect(l.mainX).toBe(-l.totalWidth / 2);
    expect(l.hintX - (l.mainX + 211)).toBe(DISABLED_BUTTON_LAYOUT.gap);
    expect(l.hintX + 104).toBe(-l.mainX);
    // 整体在按钮内（左右各留 ≥ padX）
    expect(l.totalWidth).toBeLessThanOrEqual(420 - DISABLED_BUTTON_LAYOUT.padX * 2);
    expect(l.mainY).toBe(0);
    expect(l.hintY).toBe(0);
  });

  it('同排放不下但上下堆叠放得下：切到 stacked 并整体垂直居中', () => {
    const l = layoutDisabledButtonContent({
      buttonW: 300, buttonH: 86, mainW: 180, mainH: 43, hintW: 104, hintH: 30,
    });
    expect(l.mode).toBe('stacked');
    const stackGap = DISABLED_BUTTON_LAYOUT.stackGap;
    const totalH = 43 + stackGap + 30;
    expect(l.totalHeight).toBe(totalH);
    expect(l.mainY).toBe(-totalH / 2 + 43 / 2);
    expect(l.hintY).toBe(-totalH / 2 + 43 + stackGap + 30 / 2);
    // 两行垂直不重叠
    expect(l.hintY - 30 / 2).toBeGreaterThanOrEqual(l.mainY + 43 / 2);
    // 水平各自居中
    expect(l.mainX).toBe(-90);
    expect(l.hintX).toBe(-52);
    // 堆叠总高在按钮内（上下各留 ≥ padY）
    expect(totalH).toBeLessThanOrEqual(86 - DISABLED_BUTTON_LAYOUT.padY * 2);
  });

  it('堆叠也放不下时退回同排居中，不压出按钮上下边', () => {
    const l = layoutDisabledButtonContent({
      buttonW: 300, buttonH: 60, mainW: 180, mainH: 43, hintW: 104, hintH: 30,
    });
    expect(l.mode).toBe('inline');
    expect(l.mainY).toBe(0);
    expect(l.hintY).toBe(0);
    expect(l.mainX).toBe(-(180 + DISABLED_BUTTON_LAYOUT.gap + 104) / 2);
  });

  it('支持自定义 gap / padX', () => {
    const l = layoutDisabledButtonContent({ ...base, hintW: 104, hintH: 30, gap: 10, padX: 16 });
    expect(l.mode).toBe('inline');
    expect(l.hintX - (l.mainX + 211)).toBe(10);
  });
});
