/**
 * 地图（MapScene）与阵容弹窗的纯几何/布局计算（无 Phaser 依赖，可单测）。
 *
 * 画布 2400×1080（FIT 缩放）。本文件里的坐标都是「画布坐标」，
 * 滚动由 MapScene 的 mapContainer.y 负责，这里只算每层/每节点的局部几何。
 *
 * 节点竖直节奏（相对节点中心 y，LAYER_STRIDE = 210）：
 *   节点圆         y ∈ [-46, +46]
 *   可前往光环     r+10 = 56 → y ∈ [-56, +56]
 *   节点标签中心   y = +80（26px，半高约 20）→ y ∈ [+60, +100]
 *   可前往标签     y ∈ [+110, +146]（高 36，与标签底 gap 10）
 *   下一层节点圆顶 y = +210 - 46 = +164（与可前往标签底 gap 18）
 *   当前层横带     y ∈ [-92, +50]（与标签顶 gap 10）
 *
 * 由此保证：
 *   - 节点标签与当前层横带 gap = (80-20) - 50 = 10px ✅
 *   - 节点标签与下一层节点 gap = (210-46) - (80+20) = 64px ✅
 *   - 节点热区（132×202）不缩小，中心 y=+45，底边 +146 与下一层节点圆顶 gap 18px ✅
 *   - 连线在节点圆/标签的排除区外绘制，不穿过图标与文字。
 */

/** 节点圆半径 */
export const MAP_NODE_RADIUS = 46;
/** 相邻层竖直间距 */
export const MAP_LAYER_STRIDE = 210;
/** 顶栏高度（MapScene.TOP_BAR_H 的同源常量） */
export const MAP_TOP_BAR_H = 96;
/** 卷轴底板最大宽度（2400 画布下取 1480，左右各留 460） */
export const MAP_SCROLL_MAX_W = 1480;
/** 卷轴底板两侧最小留白 */
export const MAP_SCROLL_SIDE_MIN = 40;
/** 卷轴顶/底与画布/顶栏的留缝 */
export const MAP_SCROLL_TOP_GAP = 8;
export const MAP_SCROLL_BOTTOM_GAP = 8;
/** 当前层横带：相对当前层 y 的上下边界 */
export const MAP_BAND_ABOVE = 92;
export const MAP_BAND_BELOW = 50;
/** 节点标签（26px）：中心相对节点 y 的偏移与半宽/半高（含描边） */
export const MAP_LABEL_FONT_SIZE = 26;
export const MAP_LABEL_OFFSET_Y = 80;
export const MAP_LABEL_HALF_W = 100;
export const MAP_LABEL_HALF_H = 20;
/** 标签顶/底（相对节点中心） */
export const MAP_LABEL_TOP = MAP_LABEL_OFFSET_Y - MAP_LABEL_HALF_H; // 60
export const MAP_LABEL_BOTTOM = MAP_LABEL_OFFSET_Y + MAP_LABEL_HALF_H; // 100
/** 「可前往」标签（位于节点标签下方） */
export const MAP_READY_LABEL = '可前往';
export const MAP_READY_PILL_H = 36;
export const MAP_READY_PILL_GAP = 10;
export const MAP_READY_PILL_CENTER_Y = MAP_LABEL_BOTTOM + MAP_READY_PILL_GAP + MAP_READY_PILL_H / 2; // 128
/** 节点连线：从下层节点圆外 clearance 处起笔，上层节点在「节点+标签」排除矩形外收笔 */
export const MAP_LINK_START_CLEARANCE = MAP_NODE_RADIUS + 10; // 56
export const MAP_LINK_END_TOP = -(MAP_NODE_RADIUS + 12); // -58
export const MAP_LINK_END_BOTTOM = MAP_LABEL_BOTTOM + 10; // 110
export const MAP_LINK_END_HALF_W = MAP_LABEL_HALF_W + 10; // 110
/** 未来层整体透明度（≥0.55 可读，节点标签保持 0.72） */
export const MAP_FUTURE_ALPHA = 0.72;
/** 已走过但未清理的岔路节点透明度 */
export const MAP_MISSED_ALPHA = 0.6;
/** 拖动提示字号 */
export const MAP_HINT_FONT_SIZE = 26;
/** 拖动提示（两行，固定在卷轴左侧留白区的底部） */
export const MAP_HINT_W = 252;
export const MAP_HINT_H = 96;
export const MAP_HINT_LINE_OFFSET = 22;
export const MAP_HINT_MARGIN_X = 24;

// ──────────────────────────── 卷轴 / 层带 ────────────────────────────

export interface ScrollPanelGeometry {
  left: number;
  width: number;
  top: number;
  bottom: number;
  height: number;
}

/** 居中的纵向卷轴底板：顶栏下方 → 画布底部；2400 画布下宽 1480，窄画布左右各留 40 */
export function computeScrollPanel(width: number, height: number, topBarH: number = MAP_TOP_BAR_H): ScrollPanelGeometry {
  const maxByWidth = Math.max(200, width - MAP_SCROLL_SIDE_MIN * 2);
  const w = Math.min(MAP_SCROLL_MAX_W, maxByWidth);
  const left = (width - w) / 2;
  const top = topBarH + MAP_SCROLL_TOP_GAP;
  const bottom = height - MAP_SCROLL_BOTTOM_GAP;
  return { left, width: w, top, bottom, height: Math.max(0, bottom - top) };
}

export interface LayerBandGeometry {
  /** 左上角 */
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  bottom: number;
  /** 当前层节点中心 y */
  centerY: number;
}

/** 当前层横向金带（卷轴内缩 24；上方 92 / 下方 50），不压节点标签 */
export function computeLayerBandGeometry(layerY: number, scrollLeft: number, scrollWidth: number): LayerBandGeometry {
  const x = scrollLeft + 24;
  const width = Math.max(0, scrollWidth - 48);
  const top = layerY - MAP_BAND_ABOVE;
  const bottom = layerY + MAP_BAND_BELOW;
  return { x, y: top, width, height: bottom - top, top, bottom, centerY: layerY };
}

/** 只有内容高度超过一屏（可拖动）时才显示固定拖动提示 */
export function shouldShowDragHint(contentHeight: number, viewportHeight: number): boolean {
  return contentHeight > viewportHeight + 1;
}

/**
 * 拖动提示中心坐标（左下安全位）：
 * 2400×1080 下卷轴左缘 460，提示占 x ∈ [24, 276]、y ∈ [936, 1032]，
 * 与卷轴内节点/标签/热区（最左热区 x=734）零相交，与顶栏底 96、卜辞栏底 208 零相交；
 * 左侧留白不够（人工窄画布）时回退到底部居中。
 */
export function computeDragHintPosition(
  width: number,
  height: number,
  bottomInset: number,
  scrollLeft: number = 0,
): { x: number; y: number; width: number; height: number } {
  const bottomMargin = Math.max(24, bottomInset + 12);
  const y = height - bottomMargin - MAP_HINT_H / 2;
  const leftRoom = scrollLeft - MAP_HINT_MARGIN_X * 2;
  const x = leftRoom >= MAP_HINT_W ? MAP_HINT_MARGIN_X + MAP_HINT_W / 2 : width / 2;
  return { x, y, width: MAP_HINT_W, height: MAP_HINT_H };
}

// ──────────────────────────── 连线 ────────────────────────────

export type MapLinkKind = 'path' | 'ready' | 'current' | 'dim';

export interface MapLinkStyle {
  color: number;
  width: number;
  alpha: number;
}

/** 连线权重：已走过(最亮最粗) > 通往当前层 > 当前可前往→上层 > 其余暗线 */
export const MAP_LINK_STYLES: Record<MapLinkKind, MapLinkStyle> = {
  path: { color: 0xe8bf62, width: 5, alpha: 0.95 },
  ready: { color: 0xcf9f4a, width: 3, alpha: 0.72 },
  current: { color: 0xb08a44, width: 2.6, alpha: 0.62 },
  dim: { color: 0x8a6830, width: 1.5, alpha: 0.26 },
};

export interface LinkNodeState {
  floor: number;
  cleared: boolean;
}

/**
 * 相邻两层（下层 lower → 上层 upper）的连线类型：
 * - path：下层已清理且上层已清理（走通过的路径）
 * - ready：下层已清理、上层正是当前层（当前可选择的分支）
 * - current：下层是当前层可前往节点、上层是下一层（预览接下来可走的方向）
 * - dim：其余未来/岔路暗线
 */
export function classifyMapLink(lower: LinkNodeState, upper: LinkNodeState, runFloor: number): MapLinkKind {
  if (lower.cleared && upper.cleared) return 'path';
  if (lower.cleared && upper.floor === runFloor && upper.floor === lower.floor + 1) return 'ready';
  if (!lower.cleared && lower.floor === runFloor && upper.floor === runFloor + 1) return 'current';
  return 'dim';
}

export interface LinkGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LinkTrimOptions {
  /** 下层节点起笔前要离开圆心多远 */
  startClearance?: number;
  /** 上层节点排除矩形半宽（覆盖节点圆 + 标签） */
  endHalfWidth?: number;
  /** 上层节点排除矩形相对节点的上/下边界（y 向下为正） */
  endTop?: number;
  endBottom?: number;
}

interface Interval {
  t0: number;
  t1: number;
}

function slabInterval(origin: number, delta: number, min: number, max: number): Interval | null {
  if (Math.abs(delta) < 1e-9) {
    return origin >= min && origin <= max ? { t0: -Infinity, t1: Infinity } : null;
  }
  let a = (min - origin) / delta;
  let b = (max - origin) / delta;
  if (a > b) [a, b] = [b, a];
  return { t0: a, t1: b };
}

/**
 * 计算一段不穿过节点图标/标签的连线（去掉两端被遮挡部分）。
 * 以 (x0,y0) 为下层节点（较低、y 更大），(x1,y1) 为上层节点（较高、y 更小）。
 * 返回 null 表示两点太近（修剪后无可见线段）。
 */
export function computeLinkGeometry(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  options: LinkTrimOptions = {},
): LinkGeometry | null {
  const startClearance = options.startClearance ?? MAP_LINK_START_CLEARANCE;
  const endHalfWidth = options.endHalfWidth ?? MAP_LINK_END_HALF_W;
  const endTop = options.endTop ?? MAP_LINK_END_TOP;
  const endBottom = options.endBottom ?? MAP_LINK_END_BOTTOM;

  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;

  // 下层：离开圆（startClearance）之后才起笔
  const tStart = Math.max(0, startClearance / len);

  // 上层：节点圆 + 下方标签合并为一个排除矩形（节点中心在其中）
  const ix = slabInterval(x0, dx, x1 - endHalfWidth, x1 + endHalfWidth);
  const iy = slabInterval(y0, dy, y1 + endTop, y1 + endBottom);
  if (!ix || !iy) return null;
  const tEnter = Math.max(ix.t0, iy.t0);
  const tLeave = Math.min(ix.t1, iy.t1);
  // 终点（上层节点中心）必须落在排除矩形内
  if (tLeave < 1 - 1e-9) return null;
  // 从进入排除矩形的位置收笔（t=1 在矩形内，故取进入点）
  const tEnd = Math.min(Math.max(tEnter, 0), 1);
  if (tStart >= tEnd - 1e-6) return null;

  return {
    x1: x0 + dx * tStart,
    y1: y0 + dy * tStart,
    x2: x0 + dx * tEnd,
    y2: y0 + dy * tEnd,
  };
}

// ──────────────────────────── 阵容弹窗 ────────────────────────────

export const ROSTER_PANEL_W = 1060;
export const ROSTER_COLS = 5;
export const ROSTER_MAX_SLOTS = 10;
export const ROSTER_CARD_W = 176;
export const ROSTER_CARD_H = 186;
export const ROSTER_CARD_GAP_X = 25;
export const ROSTER_CARD_GAP_Y = 18;
export const ROSTER_AVATAR_SIZE = 96;
/** 头像中心 / 名字中心相对卡片顶部的偏移 */
export const ROSTER_CARD_AVATAR_CENTER_Y = 62;
export const ROSTER_CARD_NAME_CENTER_Y = 142;
/** 标题/徽标中心相对面板顶部的偏移 */
export const ROSTER_TITLE_Y = 54;
export const ROSTER_BADGE_Y = 54;
export const ROSTER_BADGE_LEFT_PAD = 48;
/** 正文（头像网格 + 卜辞）起点相对面板顶部的偏移；标题区（含关闭热区）在其上方 */
export const ROSTER_CONTENT_TOP = 112;
export const ROSTER_BOTTOM_PAD = 44;
/** 头像网格底 → 卜辞标题顶；卜辞标题高；卜辞标题底 → 条目顶 */
export const ROSTER_BUCI_TITLE_GAP = 36;
export const ROSTER_BUCI_TITLE_H = 42;
export const ROSTER_BUCI_ENTRY_GAP = 14;
export const ROSTER_ROW_GAP = 18;
export const ROSTER_EMPTY_BUCI_H = 36;
/** 内容超出一屏时的底部滚动提示条高度 */
export const ROSTER_SCROLL_FOOTER_H = 56;
/** 弹窗与画布上下边缘的最小安全余量 */
export const ROSTER_SAFE_MARGIN = 24;
/** 卜辞两列的左右内边距与列间距 */
export const ROSTER_BUCI_SIDE_PAD = 80;
export const ROSTER_BUCI_COL_GAP = 30;
export const ROSTER_BUCI_MAX_COL_W = 450;

export interface RosterLayoutInput {
  width: number;
  height: number;
  rosterCount: number;
  buciCount: number;
  /** 每行（两列）卜辞按实际测量得到的最大高度 */
  buciRowHeights: number[];
}

export interface RosterLayout {
  panelW: number;
  panelH: number;
  /** 面板左上角 */
  px: number;
  py: number;
  rows: number;
  slots: number;
  cardW: number;
  cardH: number;
  cardGapX: number;
  cardGapY: number;
  /** 网格左上角（首张卡片左上角） */
  gridLeft: number;
  gridTop: number;
  titleY: number;
  badgeY: number;
  scrollable: boolean;
  /** 正文可视区（固定坐标） */
  viewportTop: number;
  viewportH: number;
  scrollMax: number;
  /** 正文内容总高（滚动容器内部坐标） */
  bodyContentH: number;
  /** 以下为正文容器内局部坐标（y 从 0 起） */
  localGridTop: number;
  localGridBottom: number;
  localBuciTitleY: number;
  localBuciTop: number;
  buciColX: [number, number];
  buciWrapW: number;
  buciRowGap: number;
  /** 滚动提示中心 y（仅 scrollable 时有效） */
  footerY: number;
}

/**
 * 阵容弹窗动态布局：
 * - 1–5 人仅 1 行（5 个卡位）；6–10 人 2 行（10 个卡位）
 * - 高度按内容计算并垂直居中；内容超过画布安全高度时封顶并转为可滚动
 */
export function computeRosterLayout(input: RosterLayoutInput): RosterLayout {
  const { width, height, buciCount, buciRowHeights } = input;
  const rosterCount = Math.max(1, Math.min(ROSTER_MAX_SLOTS, Math.floor(input.rosterCount)));
  const rows = rosterCount <= ROSTER_COLS ? 1 : Math.ceil(rosterCount / ROSTER_COLS);
  const slots = rows * ROSTER_COLS;

  const maxByWidth = Math.max(320, width - 80);
  const panelW = Math.min(ROSTER_PANEL_W, maxByWidth);

  const cardW = ROSTER_CARD_W;
  const cardH = ROSTER_CARD_H;
  const gridW = ROSTER_COLS * cardW + (ROSTER_COLS - 1) * ROSTER_CARD_GAP_X;

  const localGridTop = 0;
  const localGridBottom = rows * cardH + (rows - 1) * ROSTER_CARD_GAP_Y;
  const localBuciTitleTop = localGridBottom + ROSTER_BUCI_TITLE_GAP;
  const localBuciTitleY = localBuciTitleTop + ROSTER_BUCI_TITLE_H / 2;
  const localBuciTop = localBuciTitleTop + ROSTER_BUCI_TITLE_H + ROSTER_BUCI_ENTRY_GAP;

  const heights = buciRowHeights.length > 0 ? buciRowHeights : [];
  const buciContentH = buciCount > 0
    ? heights.reduce((sum, h) => sum + h, 0) + ROSTER_ROW_GAP * Math.max(0, heights.length - 1)
    : ROSTER_EMPTY_BUCI_H;
  const bodyContentH = localBuciTop + buciContentH;

  const naturalPanelH = ROSTER_CONTENT_TOP + bodyContentH + ROSTER_BOTTOM_PAD;
  const maxPanelH = Math.max(240, height - ROSTER_SAFE_MARGIN * 2);
  const scrollable = naturalPanelH > maxPanelH;
  const panelH = scrollable ? maxPanelH : naturalPanelH;
  const px = Math.round((width - panelW) / 2);
  const py = Math.round((height - panelH) / 2);
  const viewportTop = py + ROSTER_CONTENT_TOP;
  const viewportH = scrollable
    ? Math.max(0, panelH - ROSTER_CONTENT_TOP - ROSTER_SCROLL_FOOTER_H)
    : bodyContentH;
  const scrollMax = scrollable ? Math.max(0, bodyContentH - viewportH) : 0;

  const colW = Math.min(
    ROSTER_BUCI_MAX_COL_W,
    Math.max(160, Math.floor((panelW - ROSTER_BUCI_SIDE_PAD * 2 - ROSTER_BUCI_COL_GAP) / 2)),
  );
  const colX0 = px + ROSTER_BUCI_SIDE_PAD;
  const colX1 = colX0 + colW + ROSTER_BUCI_COL_GAP;

  return {
    panelW,
    panelH,
    px,
    py,
    rows,
    slots,
    cardW,
    cardH,
    cardGapX: ROSTER_CARD_GAP_X,
    cardGapY: ROSTER_CARD_GAP_Y,
    gridLeft: px + Math.round((panelW - gridW) / 2),
    gridTop: py + ROSTER_CONTENT_TOP,
    titleY: py + ROSTER_TITLE_Y,
    badgeY: py + ROSTER_BADGE_Y,
    scrollable,
    viewportTop,
    viewportH,
    scrollMax,
    bodyContentH,
    localGridTop,
    localGridBottom,
    localBuciTitleY,
    localBuciTop,
    buciColX: [colX0, colX1],
    buciWrapW: colW,
    buciRowGap: ROSTER_ROW_GAP,
    footerY: py + panelH - ROSTER_SCROLL_FOOTER_H / 2,
  };
}
