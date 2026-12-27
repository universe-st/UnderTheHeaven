/**
 * 一局结算页（RunEndScene）与名人堂（HallOfFameScene）的纯展示逻辑。
 *
 * 只做结果呈现、数值文案、收录概览与滚动条几何计算，不依赖 Phaser，
 * 便于单测与在不同场景复用。数值/存档模型不在此处改动。
 */

// ═══════════════════════════════════════════════
//  一局结算：结果类型与视觉主题
// ═══════════════════════════════════════════════

export type ResultOutcome = 'victory' | 'defeat' | 'endless';

export interface ResultVisual {
  /** 标题文本（字间留空，沿用既有展示） */
  title: string;
  /** 标题字色（沿用项目既有色板） */
  titleColor: string;
  /** 结果印章单字 */
  sealChar: string;
  /** 印章底色（深檀 / 朱红） */
  sealColor: number;
  /** 氛围光主色 */
  glowColor: number;
  /** 氛围光边缘色（朱红回光） */
  glowEdgeColor: number;
  /** 装饰线 / 角饰金色 */
  accentColor: number;
  /** 按钮上方题词 */
  flavorText: string;
}

export const RESULT_VISUALS: Record<ResultOutcome, ResultVisual> = {
  victory: {
    title: '天 下 归 一',
    titleColor: '#ffd980',
    sealChar: '胜',
    sealColor: 0x8e2f22,
    glowColor: 0xd4a843,
    glowEdgeColor: 0xc23b22,
    accentColor: 0xd4a843,
    flavorText: '征途已毕 · 英名入册',
  },
  defeat: {
    title: '天 命 已 尽',
    titleColor: '#d05050',
    sealChar: '败',
    sealColor: 0x5a1a12,
    glowColor: 0xc23b22,
    glowEdgeColor: 0x8e2f22,
    accentColor: 0xc8a050,
    flavorText: '此役虽憾 · 来日再战',
  },
  endless: {
    title: '无 尽 终 章',
    titleColor: '#e0b050',
    sealChar: '终',
    sealColor: 0x8a4a1a,
    glowColor: 0xe0b050,
    glowEdgeColor: 0x8e2f22,
    accentColor: 0xc8a050,
    flavorText: '轮回不止 · 终章已书',
  },
};

/** 无尽模式永不“通关”，结算一律按无尽终章处理；其余按胜负区分 */
export function resolveResultOutcome(victory: boolean, endless: boolean): ResultOutcome {
  if (endless) return 'endless';
  return victory ? 'victory' : 'defeat';
}

// ═══════════════════════════════════════════════
//  一局结算：6 项战绩数据
// ═══════════════════════════════════════════════

export interface ResultStatSource {
  modeName: string;
  progressText: string;
  battlesWon: number;
  bossKills: number;
  tongbao: number;
  rosterCount: number;
}

export type ResultStatKey = 'mode' | 'progress' | 'battles' | 'boss' | 'tongbao' | 'roster';

export interface ResultStatItem {
  key: ResultStatKey;
  label: string;
  value: string;
  /** 卡片右上角印章单字（装饰） */
  sealChar: string;
  /** 数值建议字号（长进度文本用小一档，场景仍按测量宽度二次收缩） */
  valueFontSize: number;
}

/** 6 项战绩与既有结算页数据一一对应，仅改变分卡片展示 */
export function buildResultStats(source: ResultStatSource): ResultStatItem[] {
  return [
    { key: 'mode', label: '征途模式', value: source.modeName, sealChar: '途', valueFontSize: 44 },
    { key: 'progress', label: '到达层数', value: source.progressText, sealChar: '层', valueFontSize: 38 },
    { key: 'battles', label: '战斗胜场', value: `${source.battlesWon}`, sealChar: '胜', valueFontSize: 46 },
    { key: 'boss', label: 'Boss 击杀', value: `${source.bossKills}`, sealChar: '首', valueFontSize: 46 },
    { key: 'tongbao', label: '剩余通宝', value: `${source.tongbao}`, sealChar: '宝', valueFontSize: 46 },
    { key: 'roster', label: '阵容角色', value: `${source.rosterCount} 名`, sealChar: '将', valueFontSize: 46 },
  ];
}

/**
 * 数值字号自适应：按在 baseSize 下测得的宽度计算能放进 maxWidth 的字号。
 * 宽度未知 / 已放得下时保持 baseSize；不缩小到 minSize 以下。
 */
export function fitFontSize(
  measuredWidth: number,
  baseSize: number,
  maxWidth: number,
  minSize: number = 24,
): number {
  if (!Number.isFinite(measuredWidth) || !Number.isFinite(maxWidth)) return baseSize;
  if (baseSize <= 0 || maxWidth <= 0 || measuredWidth <= maxWidth) return baseSize;
  const scaled = Math.floor((baseSize * maxWidth) / measuredWidth);
  return Math.max(Math.min(baseSize, minSize), scaled);
}

// ═══════════════════════════════════════════════
//  名人堂：收录概览
// ═══════════════════════════════════════════════

export interface HallOverview {
  count: number;
  dynastyCount: number;
  /** 例：已收录 63 位人杰 · 14 个朝代 */
  text: string;
}

/** 由人杰列表计算收录人数与朝代数量（空朝代不计入朝代数） */
export function buildHallOverview(characters: ReadonlyArray<{ dynasty: string }>): HallOverview {
  const dynasties = new Set<string>();
  for (const c of characters) {
    const d = (c.dynasty ?? '').trim();
    if (d.length > 0) dynasties.add(d);
  }
  const count = characters.length;
  const dynastyCount = dynasties.size;
  return { count, dynastyCount, text: `已收录 ${count} 位人杰 · ${dynastyCount} 个朝代` };
}

// ═══════════════════════════════════════════════
//  名人堂：滚动进度条几何
// ═══════════════════════════════════════════════

export interface ScrollBarGeometryInput {
  /** 卡片内容总高度（含上下留白） */
  contentHeight: number;
  /** 可视裁剪区高度 */
  viewportHeight: number;
  /** 当前滚动偏移（未钳制也安全） */
  scrollOffset: number;
  /** 轨道几何（画布坐标） */
  trackX: number;
  trackTop: number;
  trackWidth: number;
  trackHeight: number;
  /** 滑块最小高度，默认 56 */
  minThumbHeight?: number;
}

export interface ScrollBarGeometry {
  /** 内容是否超过一屏（不足一屏时进度条隐藏） */
  visible: boolean;
  trackX: number;
  trackTop: number;
  trackWidth: number;
  trackHeight: number;
  thumbX: number;
  thumbY: number;
  thumbW: number;
  thumbH: number;
  /** 0–1 的滚动进度（用于调试 / 百分比展示） */
  progress: number;
  /** 例：42% */
  percentText: string;
}

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function formatScrollPercent(progress: number): string {
  return `${Math.round(clamp01(progress) * 100)}%`;
}

/**
 * 计算滚动条轨道 / 滑块几何：
 * - 内容不足一屏：visible=false，滑块占满轨道（调用方应隐藏整个进度条）；
 * - 滑块高度按「视口 / 内容」比例，且不小于 minThumbHeight；
 * - 滑块位置按钳制后的滚动进度在轨道内线性移动。
 */
export function computeScrollBarGeometry(input: ScrollBarGeometryInput): ScrollBarGeometry {
  const viewport = Math.max(0, input.viewportHeight);
  const trackHeight = Math.max(0, input.trackHeight);
  const content = Math.max(viewport, input.contentHeight);
  const maxScroll = content - viewport;
  const scrollable = maxScroll > 0.5;
  const rawProgress = scrollable ? input.scrollOffset / maxScroll : 0;
  const progress = clamp01(rawProgress);

  const minThumb = Math.min(trackHeight, Math.max(0, input.minThumbHeight ?? 56));
  const thumbH = scrollable
    ? Math.max(minThumb, Math.min(trackHeight, (trackHeight * viewport) / content))
    : trackHeight;
  const thumbY = scrollable
    ? input.trackTop + (trackHeight - thumbH) * progress
    : input.trackTop;

  return {
    visible: scrollable,
    trackX: input.trackX,
    trackTop: input.trackTop,
    trackWidth: input.trackWidth,
    trackHeight,
    thumbX: input.trackX,
    thumbY,
    thumbW: input.trackWidth,
    thumbH,
    progress,
    percentText: formatScrollPercent(progress),
  };
}
