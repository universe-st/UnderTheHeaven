import { describe, expect, it } from 'vitest';
import {
  DOT_BUTTON_GAP,
  DOT_DEFAULT_HIT_SIZE,
  DOT_DEFAULT_SPACING,
  DOT_MIN_HIT_SIZE,
  MODE_CARD_METRICS,
  START_SELECT_METRICS,
  computeDotPagination,
  estimateWrappedLineCount,
  modeCardTopRects,
  onboardingRectsOverlap,
  startSelectDescriptionBudget,
  startSelectTextBudget,
  wrapCjkText,
} from '../onboardingMetrics';
import { PLAYER_CHARACTERS } from '../../models/Character';
import { cheapestTierCharacterIds } from '../../models/Shop';

function rectsOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('教程分页圆点排布', () => {
  const nav = { prevRight: 420, nextLeft: 1920, centerX: (420 + 1920) / 2 };

  it('8 个圆点：热区 68、步距 76，整体居中且左右对称', () => {
    const dots = computeDotPagination({
      count: 8,
      centerX: nav.centerX,
      centerY: 948,
      leftBound: nav.prevRight + DOT_BUTTON_GAP,
      rightBound: nav.nextLeft - DOT_BUTTON_GAP,
    });
    expect(dots.hitSize).toBe(DOT_DEFAULT_HIT_SIZE);
    expect(dots.spacing).toBe(DOT_DEFAULT_SPACING);
    expect(dots.centers).toHaveLength(8);
    // 跨度 = 68 + 7 * 76 = 600
    expect(dots.width).toBe(600);
    expect(dots.left).toBeCloseTo(870);
    expect(dots.right).toBeCloseTo(1470);
    expect((dots.left + dots.right) / 2).toBeCloseTo(nav.centerX);
    expect(dots.overflow).toBe(false);
  });

  it('每个热区 ≥ 66 且相邻热区互不相交', () => {
    const dots = computeDotPagination({
      count: 8,
      centerX: nav.centerX,
      centerY: 948,
      leftBound: nav.prevRight + DOT_BUTTON_GAP,
      rightBound: nav.nextLeft - DOT_BUTTON_GAP,
    });
    for (const rect of dots.rects) {
      expect(rect.w).toBeGreaterThanOrEqual(DOT_MIN_HIT_SIZE);
      expect(rect.h).toBeGreaterThanOrEqual(DOT_MIN_HIT_SIZE);
      expect(rect.x).toBeGreaterThanOrEqual(nav.prevRight + DOT_BUTTON_GAP);
      expect(rect.x + rect.w).toBeLessThanOrEqual(nav.nextLeft - DOT_BUTTON_GAP);
    }
    for (let i = 1; i < dots.rects.length; i++) {
      expect(rectsOverlap(dots.rects[i - 1]!, dots.rects[i]!)).toBe(false);
      expect(dots.rects[i]!.x - (dots.rects[i - 1]!.x + dots.rects[i - 1]!.w)).toBeGreaterThanOrEqual(0);
    }
  });

  it('传入低于 66 的热区会被抬到最小值', () => {
    const dots = computeDotPagination({
      count: 4,
      centerX: 1200,
      centerY: 948,
      leftBound: 0,
      rightBound: 2400,
      hitSize: 40,
      spacing: 40,
    });
    expect(dots.hitSize).toBe(DOT_MIN_HIT_SIZE);
    expect(dots.spacing).toBeGreaterThanOrEqual(dots.hitSize);
  });

  it('可用区间变窄时先压步距、仍保持热区 ≥ 66 且不相交', () => {
    const dots = computeDotPagination({
      count: 8,
      centerX: 500,
      centerY: 948,
      leftBound: 210,
      rightBound: 790,
    });
    expect(dots.overflow).toBe(false);
    expect(dots.hitSize).toBe(DOT_DEFAULT_HIT_SIZE);
    expect(dots.spacing).toBeLessThan(DOT_DEFAULT_SPACING);
    expect(dots.rects.every((r) => r.w >= DOT_MIN_HIT_SIZE)).toBe(true);
    for (let i = 1; i < dots.rects.length; i++) {
      expect(rectsOverlap(dots.rects[i - 1]!, dots.rects[i]!)).toBe(false);
    }
    // 期望中心 500 在区间 [210,790] 内，对称居中且不越界
    expect(dots.left).toBeGreaterThanOrEqual(210);
    expect(dots.right).toBeLessThanOrEqual(790);
    expect((dots.left + dots.right) / 2).toBeCloseTo(500);
  });

  it('圆点超出可用区间时退回最小热区并标记 overflow', () => {
    const dots = computeDotPagination({
      count: 8,
      centerX: 300,
      centerY: 948,
      leftBound: 100,
      rightBound: 500,
    });
    expect(dots.hitSize).toBe(DOT_MIN_HIT_SIZE);
    expect(dots.spacing).toBe(DOT_MIN_HIT_SIZE);
    expect(dots.overflow).toBe(true);
  });

  it('单页只有 1 个圆点，居中于可用区间', () => {
    const dots = computeDotPagination({
      count: 1,
      centerX: 1200,
      centerY: 948,
      leftBound: 0,
      rightBound: 2400,
    });
    expect(dots.centers).toEqual([1200]);
    expect(dots.width).toBe(DOT_DEFAULT_HIT_SIZE);
  });

  it('1280×600 视口只是 FIT 缩放画布，布局仍按 2400 画布计算', () => {
    // 缩放系数 1280/2400 = 0.5333，圆点热区的屏幕等效尺寸仍 ≥ 66 * 0.5333 ≈ 35px CSS（等效 44pt 逻辑像素）
    const dots = computeDotPagination({
      count: 8,
      centerX: 1170,
      centerY: 948,
      leftBound: 432,
      rightBound: 1908,
    });
    expect(dots.width).toBe(600);
    expect(dots.right - dots.left).toBeCloseTo(600);
  });
});

describe('开局三选一描述预算', () => {
  it('最坏 6 行时描述底部不压招募价，价格不压卡底', () => {
    const budget = startSelectDescriptionBudget(START_SELECT_METRICS.descMaxLines);
    expect(budget.fits).toBe(true);
    expect(budget.descPriceGap).toBeGreaterThanOrEqual(START_SELECT_METRICS.minDescPriceGap);
    expect(budget.priceCardGap).toBeGreaterThanOrEqual(START_SELECT_METRICS.minPriceCardGap);
    expect(budget.bottom).toBeLessThanOrEqual(budget.priceTop - START_SELECT_METRICS.minDescPriceGap);
  });

  it('超过 6 行会被预算判定为放不下', () => {
    expect(startSelectDescriptionBudget(7).fits).toBe(false);
  });

  it('换行估算与实际测量一致：84 字最长技能描述为 6 行', () => {
    // 候选池最长描述（蓝玉·桀骜 84 字），2400 画布下 Phaser 实测 6 行 / 169px
    const lanyu = PLAYER_CHARACTERS.lanyu;
    const desc = lanyu.abilities.filter((a) => !a.hidden).map((a) => a.description).join(' ');
    expect(desc.length).toBe(84);
    expect(estimateWrappedLineCount(desc, START_SELECT_METRICS.descWrapWidth, START_SELECT_METRICS.descFontSize)).toBe(6);
    const budget = startSelectTextBudget(desc);
    expect(budget.lines).toBe(6);
    expect(budget.fits).toBe(true);
    // 6 行 * 28px = 168；实测 169（含 1px stroke），仍在 15px 安全间距内
    expect(budget.bottom - budget.top).toBe(168);
    expect(budget.descPriceGap).toBeGreaterThanOrEqual(14);
  });

  it('候选池全部人杰的技能描述都落在预算内', () => {
    for (const id of cheapestTierCharacterIds()) {
      const char = PLAYER_CHARACTERS[id];
      const desc = char.abilities.filter((a) => !a.hidden).map((a) => a.description).join(' ');
      const budget = startSelectTextBudget(desc);
      expect(budget.fits, `${id}(${char.name}) 描述 ${budget.lines} 行超出预算`).toBe(true);
      expect(budget.lines).toBeLessThanOrEqual(START_SELECT_METRICS.descMaxLines);
      // 显式换行后：每行都不超宽、不以禁则标点开头
      const wrapped = wrapCjkText(desc, START_SELECT_METRICS.descWrapWidth, START_SELECT_METRICS.descFontSize);
      for (const line of wrapped.split('\n')) {
        expect(estimateWrappedLineCount(line, START_SELECT_METRICS.descWrapWidth, START_SELECT_METRICS.descFontSize), `${id} 行超宽: ${line}`).toBe(1);
        expect('，。、；：！？）】》」』”’…'.includes(line[0]!), `${id} 行首标点: ${line}`).toBe(false);
      }
    }
  });

  it('行首禁则：31 字「直谏」不会让句号孤独成行，每行仍不超宽', () => {
    const desc = PLAYER_CHARACTERS.weizheng.abilities[0]!.description;
    expect(desc.length).toBe(31);
    const lines = wrapCjkText(desc, START_SELECT_METRICS.descWrapWidth, START_SELECT_METRICS.descFontSize).split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines[lines.length - 1]!.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(estimateWrappedLineCount(line, START_SELECT_METRICS.descWrapWidth, START_SELECT_METRICS.descFontSize)).toBe(1);
      expect(['。', '，', '）', '」'].includes(line[0]!)).toBe(false);
    }
    expect(lines.join('')).toBe(desc);
  });

  it('显式换行保留原文（去掉换行后与原文一致）', () => {
    for (const id of cheapestTierCharacterIds()) {
      const char = PLAYER_CHARACTERS[id];
      const desc = char.abilities.filter((a) => !a.hidden).map((a) => a.description).join(' ');
      expect(wrapCjkText(desc, START_SELECT_METRICS.descWrapWidth, START_SELECT_METRICS.descFontSize).replace(/\n/g, '')).toBe(desc);
    }
  });

  it('描述字号提升到 26px 且卡片尺寸/间距未变', () => {
    expect(START_SELECT_METRICS.descFontSize).toBe(26);
    expect(START_SELECT_METRICS.cardW).toBe(460);
    expect(START_SELECT_METRICS.cardH).toBe(620);
    expect(START_SELECT_METRICS.cardGap).toBe(80);
    expect(START_SELECT_METRICS.descWrapWidth).toBe(START_SELECT_METRICS.cardW - 60);
  });
});

describe('模式选择卡顶部元素不重叠', () => {
  it('印章 / 模式名 / 右上标签 两两不相交且不越出卡片顶部区域', () => {
    const rects = modeCardTopRects(132);
    expect(onboardingRectsOverlap(rects.seal, rects.name)).toBe(false);
    expect(onboardingRectsOverlap(rects.seal, rects.tag)).toBe(false);
    expect(onboardingRectsOverlap(rects.name, rects.tag)).toBe(false);
    expect(rects.seal.x).toBeGreaterThanOrEqual(10);
    expect(rects.tag.x + rects.tag.w).toBeLessThanOrEqual(MODE_CARD_METRICS.cardW - 10);
    // 顶部元素都在难度行（top+130 起）之上留出间距
    expect(Math.max(rects.seal.y + rects.seal.h, rects.tag.y + rects.tag.h, rects.name.y + rects.name.h))
      .toBeLessThan(130);
  });

  it('三卡总宽 1940、左缘 230、底 876', () => {
    const m = MODE_CARD_METRICS;
    const total = m.cardW * 3 + m.cardGap * 2;
    expect(total).toBe(1940);
    expect((2400 - total) / 2).toBe(230);
    expect(m.cardTop + m.cardH).toBe(876);
  });
});
