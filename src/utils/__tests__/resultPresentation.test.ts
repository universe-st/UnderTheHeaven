import { describe, expect, it } from 'vitest';
import {
  RESULT_VISUALS,
  buildHallOverview,
  buildResultStats,
  clamp01,
  computeScrollBarGeometry,
  fitFontSize,
  formatScrollPercent,
  resolveResultOutcome,
} from '../resultPresentation';

describe('resolveResultOutcome 结算结果类型', () => {
  it('标准/快速胜利为 victory，失败为 defeat', () => {
    expect(resolveResultOutcome(true, false)).toBe('victory');
    expect(resolveResultOutcome(false, false)).toBe('defeat');
  });

  it('无尽模式无论 victory 标记如何都归为 endless', () => {
    expect(resolveResultOutcome(true, true)).toBe('endless');
    expect(resolveResultOutcome(false, true)).toBe('endless');
  });
});

describe('RESULT_VISUALS 三种结果的主题', () => {
  it('保留既有的三个标题文本（含字间留空）', () => {
    expect(RESULT_VISUALS.victory.title).toBe('天 下 归 一');
    expect(RESULT_VISUALS.defeat.title).toBe('天 命 已 尽');
    expect(RESULT_VISUALS.endless.title).toBe('无 尽 终 章');
  });

  it('每种结果的印章字与题词都不为空且各不相同', () => {
    const chars = new Set(Object.values(RESULT_VISUALS).map(v => v.sealChar));
    expect(chars.size).toBe(3);
    for (const v of Object.values(RESULT_VISUALS)) {
      expect(v.flavorText.length).toBeGreaterThan(0);
      expect(v.titleColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(Number.isFinite(v.glowColor)).toBe(true);
    }
  });
});

describe('buildResultStats 6 项战绩文案', () => {
  const base = {
    modeName: '标准局',
    progressText: '第 18 / 36 层',
    battlesWon: 17,
    bossKills: 2,
    tongbao: 340,
    rosterCount: 5,
  };

  it('输出 6 项，顺序与既有结算页一致', () => {
    const stats = buildResultStats(base);
    expect(stats.map(s => s.key)).toEqual(['mode', 'progress', 'battles', 'boss', 'tongbao', 'roster']);
    expect(stats.map(s => s.label)).toEqual(['征途模式', '到达层数', '战斗胜场', 'Boss 击杀', '剩余通宝', '阵容角色']);
    expect(stats.map(s => s.value)).toEqual(['标准局', '第 18 / 36 层', '17', '2', '340', '5 名']);
  });

  it('空数据 / 默认值稳定输出（0 层、0 胜场、0 通宝、0 名）', () => {
    const stats = buildResultStats({
      modeName: '标准局', progressText: '第 0 / 36 层', battlesWon: 0, bossKills: 0, tongbao: 0, rosterCount: 0,
    });
    expect(stats.find(s => s.key === 'battles')?.value).toBe('0');
    expect(stats.find(s => s.key === 'boss')?.value).toBe('0');
    expect(stats.find(s => s.key === 'tongbao')?.value).toBe('0');
    expect(stats.find(s => s.key === 'roster')?.value).toBe('0 名');
  });

  it('无尽模式的层数文案原样保留（第 x 层 · 第 y 轮）', () => {
    const stats = buildResultStats({ ...base, modeName: '无尽模式', progressText: '第 12 层 · 第 3 轮' });
    const progress = stats.find(s => s.key === 'progress');
    expect(progress?.value).toBe('第 12 层 · 第 3 轮');
  });

  it('大数值不丢精度', () => {
    const stats = buildResultStats({ ...base, battlesWon: 999, bossKills: 12, tongbao: 123456 });
    expect(stats.find(s => s.key === 'battles')?.value).toBe('999');
    expect(stats.find(s => s.key === 'tongbao')?.value).toBe('123456');
  });
});

describe('fitFontSize 数值字号自适应', () => {
  it('宽度已放得下时保持基准字号', () => {
    expect(fitFontSize(200, 46, 316)).toBe(46);
    expect(fitFontSize(316, 46, 316)).toBe(46);
  });

  it('超宽时按比例缩小', () => {
    expect(fitFontSize(460, 46, 300)).toBe(30);
    expect(fitFontSize(632, 46, 316)).toBe(24);
  });

  it('不低于 minSize', () => {
    expect(fitFontSize(5000, 46, 316, 24)).toBe(24);
  });

  it('异常输入回退基准字号', () => {
    expect(fitFontSize(NaN, 46, 316)).toBe(46);
    expect(fitFontSize(100, 46, Infinity)).toBe(46);
    expect(fitFontSize(100, 0, 316)).toBe(0);
  });
});

describe('buildHallOverview 名人堂收录概览', () => {
  it('人数与去重朝代正确', () => {
    const o = buildHallOverview([
      { dynasty: '商' }, { dynasty: '周' }, { dynasty: '周' }, { dynasty: '三国' }, { dynasty: '宋' },
    ]);
    expect(o.count).toBe(5);
    expect(o.dynastyCount).toBe(4);
    expect(o.text).toBe('已收录 5 位人杰 · 4 个朝代');
  });

  it('空列表输出 0 / 0 且不抛错', () => {
    const o = buildHallOverview([]);
    expect(o).toEqual({ count: 0, dynastyCount: 0, text: '已收录 0 位人杰 · 0 个朝代' });
  });

  it('空白朝代的条目计入人数但不计入朝代', () => {
    const o = buildHallOverview([{ dynasty: '' }, { dynasty: '  ' }, { dynasty: ' 明 ' }]);
    expect(o.count).toBe(3);
    expect(o.dynastyCount).toBe(1);
  });
});

describe('scrollbar 百分比格式化', () => {
  it('钳制到 0–100 并四舍五入', () => {
    expect(formatScrollPercent(0)).toBe('0%');
    expect(formatScrollPercent(0.424)).toBe('42%');
    expect(formatScrollPercent(0.5)).toBe('50%');
    expect(formatScrollPercent(1)).toBe('100%');
    expect(formatScrollPercent(1.8)).toBe('100%');
    expect(formatScrollPercent(-0.3)).toBe('0%');
    expect(formatScrollPercent(NaN)).toBe('0%');
  });

  it('clamp01 处理边界与非法值', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(0.25)).toBe(0.25);
    expect(clamp01(Infinity)).toBe(1);
  });
});

describe('computeScrollBarGeometry 滚动条几何', () => {
  const track = { trackX: 2314, trackTop: 204, trackWidth: 10, trackHeight: 832 };

  it('内容不足一屏：隐藏进度条，滑块占满轨道', () => {
    const g = computeScrollBarGeometry({
      ...track, contentHeight: 500, viewportHeight: 840, scrollOffset: 0,
    });
    expect(g.visible).toBe(false);
    expect(g.progress).toBe(0);
    expect(g.thumbY).toBe(track.trackTop);
    expect(g.thumbH).toBe(track.trackHeight);
    expect(g.percentText).toBe('0%');
  });

  it('内容等于视口高度也视为不可滚动', () => {
    const g = computeScrollBarGeometry({ ...track, contentHeight: 840, viewportHeight: 840, scrollOffset: 0 });
    expect(g.visible).toBe(false);
  });

  it('内容为两屏：滑块半高，顶部 0% / 中部 50% / 底部 100%', () => {
    const top = computeScrollBarGeometry({ ...track, contentHeight: 1680, viewportHeight: 840, scrollOffset: 0 });
    expect(top.visible).toBe(true);
    expect(top.thumbH).toBe(416);
    expect(top.thumbY).toBe(track.trackTop);
    expect(top.progress).toBe(0);
    expect(top.percentText).toBe('0%');

    const mid = computeScrollBarGeometry({ ...track, contentHeight: 1680, viewportHeight: 840, scrollOffset: 420 });
    expect(mid.progress).toBeCloseTo(0.5, 5);
    expect(mid.thumbY).toBeCloseTo(track.trackTop + (track.trackHeight - 416) * 0.5, 5);
    expect(mid.percentText).toBe('50%');

    const end = computeScrollBarGeometry({ ...track, contentHeight: 1680, viewportHeight: 840, scrollOffset: 840 });
    expect(end.progress).toBe(1);
    expect(end.thumbY + end.thumbH).toBeCloseTo(track.trackTop + track.trackHeight, 5);
    expect(end.percentText).toBe('100%');
  });

  it('滚动偏移越界时按边界钳制，不滑出轨道', () => {
    const over = computeScrollBarGeometry({ ...track, contentHeight: 1680, viewportHeight: 840, scrollOffset: 99999 });
    expect(over.progress).toBe(1);
    expect(over.thumbY + over.thumbH).toBeCloseTo(track.trackTop + track.trackHeight, 5);
    const under = computeScrollBarGeometry({ ...track, contentHeight: 1680, viewportHeight: 840, scrollOffset: -200 });
    expect(under.progress).toBe(0);
    expect(under.thumbY).toBe(track.trackTop);
  });

  it('内容极长时滑块不低于最小高度，且仍能到达轨道底部', () => {
    const g = computeScrollBarGeometry({
      ...track, contentHeight: 840 * 100, viewportHeight: 840, scrollOffset: 840 * 99, minThumbHeight: 56,
    });
    expect(g.thumbH).toBe(56);
    expect(g.thumbY + g.thumbH).toBeCloseTo(track.trackTop + track.trackHeight, 5);
  });

  it('不同百分比下的滑块位置单调递增（0/10/25/62/100%）', () => {
    const contentHeight = 840 * 4; // maxScroll = 2520
    const offsets = [0, 0.1, 0.25, 0.62, 1].map(p => p * 2520);
    const ys = offsets.map(scrollOffset =>
      computeScrollBarGeometry({ ...track, contentHeight, viewportHeight: 840, scrollOffset }).thumbY);
    for (let i = 1; i < ys.length; i++) expect(ys[i]!).toBeGreaterThanOrEqual(ys[i - 1]!);
    const p62 = computeScrollBarGeometry({ ...track, contentHeight, viewportHeight: 840, scrollOffset: 0.62 * 2520 });
    expect(p62.percentText).toBe('62%');
  });

  it('原样带回轨道坐标，不修改输入', () => {
    const input = { ...track, contentHeight: 2000, viewportHeight: 840, scrollOffset: 100 };
    const snapshot = { ...input };
    const g = computeScrollBarGeometry(input);
    expect(input).toEqual(snapshot);
    expect(g.trackX).toBe(track.trackX);
    expect(g.trackTop).toBe(track.trackTop);
    expect(g.trackWidth).toBe(track.trackWidth);
    expect(g.trackHeight).toBe(track.trackHeight);
  });

  it('视口为 0 / 内容为 0 时不产生 NaN', () => {
    const g = computeScrollBarGeometry({
      ...track, contentHeight: 0, viewportHeight: 0, scrollOffset: 0,
    });
    expect(g.visible).toBe(false);
    for (const v of [g.thumbY, g.thumbH, g.progress]) expect(Number.isFinite(v)).toBe(true);
  });
});
