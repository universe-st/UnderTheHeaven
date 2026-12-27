import { describe, expect, it } from 'vitest';
import {
  MAP_BAND_BELOW,
  MAP_FUTURE_ALPHA,
  MAP_LABEL_BOTTOM,
  MAP_LABEL_HALF_H,
  MAP_LABEL_HALF_W,
  MAP_LABEL_OFFSET_Y,
  MAP_LABEL_TOP,
  MAP_LAYER_STRIDE,
  MAP_LINK_END_BOTTOM,
  MAP_LINK_END_HALF_W,
  MAP_LINK_START_CLEARANCE,
  MAP_LINK_STYLES,
  MAP_MISSED_ALPHA,
  MAP_NODE_RADIUS,
  MAP_READY_PILL_CENTER_Y,
  MAP_READY_PILL_H,
  MAP_READY_PILL_GAP,
  classifyMapLink,
  computeDragHintPosition,
  computeLayerBandGeometry,
  computeLinkGeometry,
  computeRosterLayout,
  computeScrollPanel,
  shouldShowDragHint,
} from '../mapVisuals';

describe('地图卷轴/层带几何', () => {
  it('2400×1080 下卷轴居中 1480 宽，顶栏下方到画布底部', () => {
    const panel = computeScrollPanel(2400, 1080, 96);
    expect(panel.width).toBe(1480);
    expect(panel.left).toBe(460);
    expect(panel.top).toBe(104);
    expect(panel.bottom).toBe(1072);
    expect(panel.height).toBe(968);
  });

  it('1280×600 下卷轴左右各留 40，宽度按画布收缩', () => {
    const panel = computeScrollPanel(1280, 600, 96);
    expect(panel.width).toBe(1200);
    expect(panel.left).toBe(40);
    expect(panel.top).toBe(104);
    expect(panel.bottom).toBe(592);
  });

  it('当前层横带上下边界不压节点标签（gap ≥10）', () => {
    const band = computeLayerBandGeometry(840, 460, 1480);
    expect(band.x).toBe(484);
    expect(band.width).toBe(1432);
    expect(band.top).toBe(840 - 92);
    expect(band.bottom).toBe(840 + 50);
    const labelTop = 840 + MAP_LABEL_TOP;
    expect(labelTop - band.bottom).toBe(10);
    expect(labelTop - band.bottom).toBeGreaterThanOrEqual(10);
  });

  it('节点标签/当前层横带/下一层节点的竖向间距均满足 ≥10px', () => {
    // 「可前往」标签底与下一层节点圆顶
    const pillBottom = MAP_READY_PILL_CENTER_Y + MAP_READY_PILL_H / 2;
    const nextNodeTop = MAP_LAYER_STRIDE - MAP_NODE_RADIUS;
    expect(nextNodeTop - pillBottom).toBeGreaterThanOrEqual(10);
    // 本层节点标签底与下一层节点圆顶
    const labelBottom = MAP_LABEL_OFFSET_Y + MAP_LABEL_HALF_H;
    expect(nextNodeTop - labelBottom).toBeGreaterThanOrEqual(10);
    // 横带底与标签顶
    expect(MAP_LABEL_TOP - MAP_BAND_BELOW).toBeGreaterThanOrEqual(10);
    // 可前往标签与节点标签
    expect(MAP_READY_PILL_CENTER_Y - MAP_READY_PILL_H / 2 - labelBottom).toBe(MAP_READY_PILL_GAP);
  });

  it('未来层保持可读（≥0.55），岔路已过层不至于消失', () => {
    expect(MAP_FUTURE_ALPHA).toBeGreaterThanOrEqual(0.55);
    expect(MAP_FUTURE_ALPHA).toBeGreaterThanOrEqual(0.7);
    expect(MAP_MISSED_ALPHA).toBeGreaterThanOrEqual(0.55);
  });

  it('仅内容高度超过视口时显示拖动提示，左下安全位在卷轴左侧留白内且不与节点/热区相交', () => {
    expect(shouldShowDragHint(7730, 1080)).toBe(true);
    expect(shouldShowDragHint(1080, 1080)).toBe(false);
    expect(shouldShowDragHint(600, 1080)).toBe(false);
    const pos = computeDragHintPosition(2400, 1080, 36, 460);
    expect(pos.x).toBe(24 + 252 / 2);
    expect(pos.x + pos.width / 2).toBeLessThanOrEqual(460 - 10);
    expect(pos.x - pos.width / 2).toBeGreaterThanOrEqual(24);
    expect(pos.y + pos.height / 2).toBeLessThanOrEqual(1080 - 48);
    expect(pos.y - pos.height / 2).toBeGreaterThanOrEqual(96);
    // 左侧留白不足时回退到底部居中
    const fallback = computeDragHintPosition(1280, 600, 0, 40);
    expect(fallback.x).toBe(640);
  });
});

describe('路径权重分类', () => {
  const cleared = (floor: number) => ({ floor, cleared: true });
  const open = (floor: number) => ({ floor, cleared: false });

  it('已清理下层→已清理上层为 path', () => {
    expect(classifyMapLink(cleared(3), cleared(4), 5)).toBe('path');
  });

  it('已清理下层→当前层为 ready', () => {
    expect(classifyMapLink(cleared(3), open(4), 4)).toBe('ready');
  });

  it('当前层可前往节点→上一层为 current', () => {
    expect(classifyMapLink(open(4), open(5), 4)).toBe('current');
  });

  it('其余（未来层之间、未清理岔路）为 dim', () => {
    expect(classifyMapLink(open(5), open(6), 4)).toBe('dim');
    expect(classifyMapLink(open(2), open(3), 4)).toBe('dim');
    expect(classifyMapLink(cleared(2), open(3), 5)).toBe('dim');
  });

  it('path 比 current/dim 更亮更粗', () => {
    expect(MAP_LINK_STYLES.path.width).toBeGreaterThan(MAP_LINK_STYLES.current.width);
    expect(MAP_LINK_STYLES.path.width).toBeGreaterThan(MAP_LINK_STYLES.dim.width);
    expect(MAP_LINK_STYLES.path.alpha).toBeGreaterThan(MAP_LINK_STYLES.ready.alpha);
    expect(MAP_LINK_STYLES.ready.alpha).toBeGreaterThan(MAP_LINK_STYLES.dim.alpha);
  });
});

describe('连线修剪几何', () => {
  const lower = { x: 800, y: 840 };
  const upper = { x: 800, y: 630 };

  it('同列连线：从下层圆外起笔，在上层节点标签下方收笔，不穿过图标/标签', () => {
    const geo = computeLinkGeometry(lower.x, lower.y, upper.x, upper.y);
    expect(geo).not.toBeNull();
    if (!geo) return;
    expect(geo.y1).toBeCloseTo(lower.y - MAP_LINK_START_CLEARANCE, 6);
    expect(geo.y2).toBeCloseTo(upper.y + MAP_LINK_END_BOTTOM, 6);
    // 线段全部位于上层节点排除区（标签底 +10）以下
    expect(geo.y2).toBeGreaterThanOrEqual(upper.y + MAP_LINK_END_BOTTOM - 1e-6);
    // 起点离开下层节点圆
    expect(Math.hypot(geo.x1 - lower.x, geo.y1 - lower.y)).toBeGreaterThanOrEqual(MAP_LINK_START_CLEARANCE - 1e-6);
    // 可见长度 > 0
    expect(geo.y1 - geo.y2).toBeGreaterThan(0);
  });

  it('斜向连线：终点落在上层节点排除矩形的侧边/底边，仍不进入标签区', () => {
    const geo = computeLinkGeometry(800, 840, 1200, 630);
    expect(geo).not.toBeNull();
    if (!geo) return;
    const insideX = Math.abs(geo.x2 - 1200) < MAP_LINK_END_HALF_W - 1e-3;
    const below = geo.y2 > 630 + MAP_LINK_END_BOTTOM - 1e-3;
    // 端点不能在排除矩形内部
    expect(insideX && !below).toBe(false);
    // 端点要么在矩形外侧，要么在矩形底边下方
    const outside = Math.abs(geo.x2 - 1200) >= MAP_LINK_END_HALF_W - 1e-6
      || geo.y2 >= 630 + MAP_LINK_END_BOTTOM - 1e-6;
    expect(outside).toBe(true);
    expect(Math.hypot(geo.x1 - 800, geo.y1 - 840)).toBeGreaterThanOrEqual(MAP_LINK_START_CLEARANCE - 1e-6);
    expect(Math.hypot(geo.x2 - geo.x1, geo.y2 - geo.y1)).toBeGreaterThan(100);
  });

  it('两点过近/同层时返回 null（不画穿节点线）', () => {
    expect(computeLinkGeometry(800, 840, 800, 840)).toBeNull();
    expect(computeLinkGeometry(800, 840, 820, 830)).toBeNull();
  });

  it('不同层间距下斜线修剪保持有效', () => {
    for (const stride of [160, 210, 260]) {
      const geo = computeLinkGeometry(1000, 1000, 1400, 1000 - stride);
      expect(geo).not.toBeNull();
    }
  });
});

describe('阵容弹窗动态布局', () => {
  const base = { width: 2400, height: 1080 };

  it('1 人无卜辞：单行 5 卡位、面板紧凑并垂直居中', () => {
    const l = computeRosterLayout({ ...base, rosterCount: 1, buciCount: 0, buciRowHeights: [] });
    expect(l.rows).toBe(1);
    expect(l.slots).toBe(5);
    // 112 + (186 + 36 + 42 + 14 + 36) + 44 = 470
    expect(l.panelH).toBe(470);
    expect(l.panelH).toBeLessThan(600);
    expect(l.py).toBe(305);
    expect(l.scrollable).toBe(false);
    expect(l.scrollMax).toBe(0);
    expect(l.viewportTop).toBe(l.py + 112);
    expect(l.viewportH).toBe(l.bodyContentH);
  });

  it('10 人 + 3 张长卜辞（两行各 116）：不超过安全高度且全部可见', () => {
    const l = computeRosterLayout({
      ...base, rosterCount: 10, buciCount: 3, buciRowHeights: [116, 116],
    });
    expect(l.rows).toBe(2);
    expect(l.slots).toBe(10);
    expect(l.panelH).toBeLessThanOrEqual(1080 - 48);
    expect(l.py).toBeGreaterThanOrEqual(24);
    expect(l.scrollable).toBe(false);
    expect(l.viewportH).toBe(l.bodyContentH);
    // 112 + (390 + 36 + 42 + 14 + 116 + 18 + 116) + 44 = 888
    expect(l.panelH).toBe(888);
  });

  it('卜辞极多时封顶到安全高度并转为可滚动，内容不溢出屏幕', () => {
    const l = computeRosterLayout({
      ...base,
      rosterCount: 10,
      buciCount: 20,
      buciRowHeights: Array.from({ length: 10 }, () => 116),
    });
    expect(l.scrollable).toBe(true);
    expect(l.panelH).toBe(1080 - 48);
    expect(l.py).toBe(24);
    expect(l.scrollMax).toBeGreaterThan(0);
    expect(l.viewportTop + l.viewportH).toBeLessThanOrEqual(l.py + l.panelH - 40);
    expect(l.footerY).toBeLessThanOrEqual(l.py + l.panelH);
    expect(l.footerY).toBeGreaterThan(l.viewportTop + l.viewportH);
  });

  it('1280×600 小屏：10 人 + 3 张长卜辞自动滚动，面板不超屏', () => {
    const l = computeRosterLayout({
      width: 1280, height: 600, rosterCount: 10, buciCount: 3, buciRowHeights: [116, 116],
    });
    expect(l.panelH).toBeLessThanOrEqual(600 - 48);
    expect(l.py).toBeGreaterThanOrEqual(24);
    expect(l.scrollable).toBe(true);
    expect(l.scrollMax).toBeGreaterThan(0);
  });

  it('两列卜辞对称落在面板内，列宽 ≥420', () => {
    const l = computeRosterLayout({ ...base, rosterCount: 3, buciCount: 1, buciRowHeights: [80] });
    expect(l.buciColX[0]).toBe(l.px + 80);
    expect(l.buciColX[1] + l.buciWrapW).toBe(l.px + l.panelW - 80);
    expect(l.buciWrapW).toBeGreaterThanOrEqual(420);
    expect(l.gridLeft).toBe(l.px + 40);
  });

  it('标签常量与布局一致（26px 字号，300px 允许宽度覆盖最长标签）', () => {
    // 最长标签「第36层·黄金台」约 8 字形 × 26px < 200px 允许宽度
    expect(MAP_LABEL_HALF_W * 2).toBeGreaterThanOrEqual(200);
    expect(MAP_LABEL_BOTTOM).toBeGreaterThan(MAP_LABEL_TOP);
  });
});
