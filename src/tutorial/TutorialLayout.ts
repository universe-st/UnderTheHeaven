/**
 * 新手教程场景的纯布局计算（2400×1080 画布，无 Phaser 依赖，可单测）。
 *
 * 布局目标（与验收要求一致）：
 * - 安全边距 ≥ 64px：内容左右边缘取 max(100, 设备安全边距)；
 * - 顶部标题栏 y≈86，主内容面板 y≈144..898，底部导航 y≈922..1006；
 * - 左栏文字宽约 760-860，右栏插图卡 1190×686（窄屏时等比缩小并居中）；
 * - 所有可交互按钮高度 ≥ 72，圆点点击区 ≥ 48。
 */

export interface TutorialInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface TutorialRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TutorialLayout {
  headerY: number;
  header: {
    titleX: number;
    titleY: number;
    exit: TutorialRect;
    /** 页码指示文字的右对齐基准线 */
    pageRightX: number;
  };
  content: TutorialRect;
  text: {
    x: number;
    y: number;
    w: number;
    top: number;
    bottom: number;
    /** 要点正文相对文字列左缘的缩进（菱形标记占位） */
    bulletIndent: number;
    bulletGapMin: number;
    bulletGapMax: number;
  };
  illustration: {
    x: number;
    y: number;
    w: number;
    h: number;
    /** 插图按 1190×686 设计，窄屏时等比缩小 */
    scale: number;
  };
  nav: {
    centerY: number;
    prev: TutorialRect;
    next: TutorialRect;
    dotsCenterX: number;
    dotsY: number;
    dotSpacing: number;
    dotHitSize: number;
    hintY: number;
  };
  edges: TutorialInsets;
}

/** 插图设计基准尺寸（TutorialIllustrations 内部坐标即此尺寸） */
export const TUTORIAL_ILLUSTRATION_BASE_W = 1190;
export const TUTORIAL_ILLUSTRATION_BASE_H = 686;

/** 教程字号基线（px，2400×1080 画布） */
export const TUTORIAL_FONT = {
  headerTitle: 52,
  kicker: 30,
  title: 58,
  subtitle: 32,
  bullet: 31,
  bulletMin: 28,
  tip: 28,
  tipLabel: 25,
  button: 36,
  buttonSmall: 32,
  pageIndicator: 38,
  dotHint: 23,
  kickerMark: 27,
} as const;

const CANVAS_W = 2400;
const CANVAS_H = 1080;
const EDGE_X = 100;
const EDGE_Y = 40;
const HEADER_TOP_OFFSET = 46;
const HEADER_TITLE_GAP = 58;
const NAV_BOTTOM_OFFSET = 76;
const NAV_TOP_GAP = 66;
const CONTENT_PAD_X = 44;
const CONTENT_PAD_TOP = 34;
const CONTENT_PAD_BOTTOM = 30;
const COL_GAP = 48;
const LEFT_COL_MIN = 760;
const LEFT_COL_MAX = 860;
const LEFT_COL_RATIO = 0.405;
const ILLUS_PAD_Y = 40;
const PREV_W = 320;
const PREV_H = 80;
const NEXT_W = 380;
const NEXT_H = 84;
const EXIT_W = 316;
const EXIT_H = 72;
const DOT_SPACING = 56;
const DOT_HIT = 56;

function safeInset(value: number | undefined, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(Math.max(0, value), max);
}

/**
 * 计算教程布局。
 * @param insets 设备安全边距（画布像素）。水平方向最多按 300px 计，垂直方向最多按 80px 计，
 *               防止异常输入把内容区压扁；缺省/非法值按 0 处理。
 */
export function computeTutorialLayout(insets: Partial<TutorialInsets> = {}): TutorialLayout {
  const safeLeft = safeInset(insets.left, 300);
  const safeRight = safeInset(insets.right, 300);
  const safeTop = safeInset(insets.top, 80);
  const safeBottom = safeInset(insets.bottom, 80);

  const left = Math.max(EDGE_X, safeLeft);
  const right = CANVAS_W - Math.max(EDGE_X, safeRight);
  const top = Math.max(EDGE_Y, safeTop);
  const bottom = CANVAS_H - Math.max(EDGE_Y, safeBottom);

  const headerY = Math.max(86, top + HEADER_TOP_OFFSET);
  const navCenterY = bottom - NAV_BOTTOM_OFFSET;

  const contentX = left;
  const contentY = headerY + HEADER_TITLE_GAP;
  const contentW = right - left;
  const contentBottom = navCenterY - NAV_TOP_GAP;
  const contentH = contentBottom - contentY;
  const content: TutorialRect = { x: contentX, y: contentY, w: contentW, h: contentH };

  const innerX = contentX + CONTENT_PAD_X;
  const innerW = contentW - CONTENT_PAD_X * 2;
  const leftW = Math.round(Math.min(LEFT_COL_MAX, Math.max(LEFT_COL_MIN, innerW * LEFT_COL_RATIO)));
  const textTop = contentY + CONTENT_PAD_TOP;
  const textBottom = contentY + contentH - CONTENT_PAD_BOTTOM;

  const illAvailX = innerX + leftW + COL_GAP;
  const illAvailW = Math.max(1, innerX + innerW - illAvailX);
  const illAvailH = Math.max(1, contentH - ILLUS_PAD_Y);
  const scale = Math.min(1, illAvailW / TUTORIAL_ILLUSTRATION_BASE_W, illAvailH / TUTORIAL_ILLUSTRATION_BASE_H);
  const illW = TUTORIAL_ILLUSTRATION_BASE_W * scale;
  const illH = TUTORIAL_ILLUSTRATION_BASE_H * scale;
  const illustration = {
    x: Math.round(illAvailX + (illAvailW - illW) / 2),
    y: Math.round(contentY + (contentH - illH) / 2),
    w: illW,
    h: illH,
    scale,
  };

  const exit: TutorialRect = { x: right - EXIT_W, y: Math.round(headerY - EXIT_H / 2), w: EXIT_W, h: EXIT_H };
  const prev: TutorialRect = { x: left, y: Math.round(navCenterY - PREV_H / 2), w: PREV_W, h: PREV_H };
  const next: TutorialRect = { x: right - NEXT_W, y: Math.round(navCenterY - NEXT_H / 2), w: NEXT_W, h: NEXT_H };
  const dotsLeft = prev.x + prev.w + 24;
  const dotsRight = next.x - 24;

  return {
    headerY,
    header: {
      titleX: left + 4,
      titleY: headerY,
      exit,
      pageRightX: exit.x - 30,
    },
    content,
    text: {
      x: innerX,
      y: textTop,
      w: leftW,
      top: textTop,
      bottom: textBottom,
      bulletIndent: 44,
      bulletGapMin: 10,
      bulletGapMax: 24,
    },
    illustration,
    nav: {
      centerY: navCenterY,
      prev,
      next,
      dotsCenterX: (dotsLeft + dotsRight) / 2,
      dotsY: navCenterY - 8,
      dotSpacing: DOT_SPACING,
      dotHitSize: DOT_HIT,
      hintY: navCenterY + 34,
    },
    edges: { left, right, top, bottom },
  };
}

export interface NpcButtonRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 两个矩形是否相交（用于布局自检/单测） */
export function tutorialRectsOverlap(a: NpcButtonRect, b: NpcButtonRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** 矩形是否完全落在给定边界内（允许 0.01 误差） */
export function tutorialRectInside(inner: NpcButtonRect, outer: NpcButtonRect, eps = 0.01): boolean {
  return (
    inner.x >= outer.x - eps
    && inner.y >= outer.y - eps
    && inner.x + inner.w <= outer.x + outer.w + eps
    && inner.y + inner.h <= outer.y + outer.h + eps
  );
}
