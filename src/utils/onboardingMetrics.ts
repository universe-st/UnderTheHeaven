/**
 * 开局流程（模式选择 / 开局三选一 / 新手教程）的纯布局度量（无 Phaser 依赖，可单测）。
 *
 * 本模块只做「数字预算」：圆点分页热区排布、开局卡技能描述的行数估算与纵向预算。
 * 场景只负责按这里算出的几何摆放对象，避免魔法数字散落。
 */

// ═══════════════════════════ 教程分页圆点 ═══════════════════════════

/** 圆点热区最小边长（2400 画布等效 44pt 触摸目标） */
export const DOT_MIN_HIT_SIZE = 66;
/** 圆点热区默认边长 */
export const DOT_DEFAULT_HIT_SIZE = 68;
/** 圆点默认步距（> 热区边长，相邻热区留 8px 间隙） */
export const DOT_DEFAULT_SPACING = 76;
/** 圆点区与左右「上一页 / 下一页」按钮的最小水平间隙 */
export const DOT_BUTTON_GAP = 12;

export interface DotPaginationInput {
  /** 页数 / 圆点数（至少 1） */
  count: number;
  /** 圆点区期望中心 x */
  centerX: number;
  /** 圆点中心 y */
  centerY: number;
  /** 圆点区左界（上一页按钮右缘 + 间距） */
  leftBound: number;
  /** 圆点区右界（下一页按钮左缘 - 间距） */
  rightBound: number;
  /** 期望热区边长，默认 68；低于 66 会被抬到 66 */
  hitSize?: number;
  /** 期望步距，默认 76；小于热区边长时按热区边长 */
  spacing?: number;
  /** 允许的最小热区边长，默认 66 */
  minHitSize?: number;
}

export interface DotPaginationRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DotPagination {
  /** 各圆点中心 x（顺序即页码顺序） */
  centers: number[];
  /** 每个圆点的实际热区（左上角 + 宽高，y 为热区中心） */
  rects: DotPaginationRect[];
  hitSize: number;
  spacing: number;
  y: number;
  /** 整体左缘 / 右缘 */
  left: number;
  right: number;
  /** 整体宽度（含热区） */
  width: number;
  /** 可用区间不足以在 minHitSize 下无重叠排布时为 true（此时热区保持最小边长、可能越界/重叠） */
  overflow: boolean;
}

/**
 * 计算分页圆点的热区排布：
 * - 热区边长 ≥ 66（默认 68），步距默认 76，保证相邻热区不相交；
 * - 整体以期望中心居中，但会被夹在 [leftBound, rightBound] 区间内；
 * - 空间不足时先压缩步距到热区边长，再在 ≥ minHitSize 的前提下压缩热区。
 */
export function computeDotPagination(input: DotPaginationInput): DotPagination {
  const count = Math.max(1, Math.floor(Number.isFinite(input.count) ? input.count : 1));
  const minHit = Math.max(1, input.minHitSize ?? DOT_MIN_HIT_SIZE);
  let hitSize = Math.max(minHit, input.hitSize ?? DOT_DEFAULT_HIT_SIZE);
  let spacing = Math.max(hitSize, input.spacing ?? DOT_DEFAULT_SPACING);

  const leftBound = Math.min(input.leftBound, input.rightBound);
  const rightBound = Math.max(input.leftBound, input.rightBound);
  const available = Math.max(0, rightBound - leftBound);

  let width = hitSize + (count - 1) * spacing;
  if (width > available && count > 1) {
    // 第一步：压步距（不低于热区边长，避免热区相交）
    spacing = Math.max(hitSize, Math.floor((available - hitSize) / (count - 1)));
    width = hitSize + (count - 1) * spacing;
  }
  if (width > available) {
    // 第二步：在 ≥ minHit 的前提下压热区，步距同步压到热区边长
    hitSize = Math.max(minHit, Math.floor(available / count));
    spacing = hitSize;
    width = hitSize + (count - 1) * spacing;
  }
  const overflow = width > available;

  // 居中并夹在可用区间内（区间本身放不下时优先靠左界）
  const minCenter = leftBound + width / 2;
  const maxCenter = rightBound - width / 2;
  const centerX = maxCenter < minCenter
    ? minCenter
    : Math.min(maxCenter, Math.max(minCenter, input.centerX));
  const left = centerX - width / 2;
  const centers: number[] = [];
  for (let i = 0; i < count; i++) {
    centers.push(left + hitSize / 2 + i * spacing);
  }
  const rects: DotPaginationRect[] = centers.map((cx) => ({
    x: cx - hitSize / 2,
    y: input.centerY - hitSize / 2,
    w: hitSize,
    h: hitSize,
  }));

  return {
    centers,
    rects,
    hitSize,
    spacing,
    y: input.centerY,
    left,
    right: left + width,
    width,
    overflow,
  };
}

// ═══════════════════════════ 开局三选一卡片 ═══════════════════════════

/**
 * 开局三选一卡片纵向预算（相对卡中心 ccy 的偏移，单位 px）。
 *
 * 实测（2400×1080 画布，LXGWWenKai）：
 * - 26px 描述每行高约 28px（含 stroke 1 时整块高度 = 行数×28 + 1）；
 * - 候选池（最便宜档 22 位人杰）最长的技能描述 84 字，wrap 400px 约 6 行。
 *
 * 纵向区间自检：
 * - 头像框底 -91 → 姓名 [-79,-31]（gap 12）
 * - 姓名底 -31 → 朝代 [-19,11]（gap 12）
 * - 朝代底 11 → 技能名 [25,57]（gap 14）
 * - 技能名底 57 → 描述 [69, 69 + 行数×28]（gap 12，6 行时底 237）
 * - 描述底 237 → 招募价 [252,288]（gap 15）；价格底 288 ≤ 卡底 300（留 22）
 */
export const START_SELECT_METRICS = {
  cardW: 460,
  cardH: 620,
  cardGap: 80,
  cardTopRatio: 0.305,
  descFontSize: 26,
  descLineHeight: 28,
  /** UIFactory.wrappedText 的换行宽度（卡宽 - 60） */
  descWrapWidth: 400,
  /** 候选池最坏行数（实测蓝玉 84 字 = 6 行） */
  descMaxLines: 6,
  /** 描述顶部相对卡中心的偏移 */
  descTopOffset: 69,
  /** 招募价文字中心相对卡中心的偏移 */
  priceCenterOffset: 270,
  /** 招募价文字高度（32px 字号实测） */
  priceTextHeight: 36,
  /** 描述底与招募价顶的最小安全间距 */
  minDescPriceGap: 12,
  /** 价格底与卡底的最小安全间距 */
  minPriceCardGap: 10,
  /** 文字/卡片的半高 */
  cardHalfHeight: 310,
  /** 姓名 / 朝代 / 技能名 相对卡中心的 y 偏移 */
  nameOffset: -55,
  dynastyOffset: -4,
  skillNameOffset: 41,
} as const;

/**
 * 估算中文混排文本在给定字号、换行宽度下的行数（贪心按字符宽度累计）。
 * 全角/CJK 按字号宽度计，ASCII 按 0.58 倍、空格按 0.35 倍近似；
 * 与 Phaser advanced wrap 的实测结果一致（84 字 → 6 行）。
 */
export function estimateWrappedLineCount(text: string, wrapWidth: number, fontSize: number): number {
  if (!text) return 1;
  const limit = Math.max(1, wrapWidth);
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    let current = 0;
    let paragraphLines = 1;
    for (const ch of paragraph) {
      const w = charAdvance(ch, fontSize);
      if (paragraphLines > 0 && current + w > limit + 0.01) {
        paragraphLines += 1;
        current = w;
      } else {
        current += w;
      }
    }
    lines += paragraphLines;
  }
  return Math.max(1, lines);
}

/** 单字符宽度估算：全角/CJK 按字号，ASCII 按 0.58 倍，空格按 0.35 倍 */
function charAdvance(ch: string, fontSize: number): number {
  const code = ch.codePointAt(0) ?? 0;
  if (ch === ' ') return fontSize * 0.35;
  if (code >= 0x2e80) return fontSize;
  return fontSize * 0.58;
}

/** 行首禁则标点（不能出现在行首） */
const CLOSING_PUNCTUATION = new Set(Array.from('，。、；：！？）】》」』”’…'));
/** 行末禁则标点（不能出现在行末） */
const OPENING_PUNCTUATION = new Set(Array.from('（【《「『“‘'));

/**
 * 中文混排的显式换行（交给 UIFactory.wrappedText 时配合换行宽度使用）：
 * - 使用与 estimateWrappedLineCount 相同的字符宽度估算，并预留 reserve 像素安全量，
 *   保证每行实际宽度不超过 wrapWidth（Phaser 不会二次折行）；
 * - 行首禁则：标点不单独掉到下一行，而是把上一行末字一起带下来；
 * - 行末禁则：开括号/开引号不留在行尾，随下一字一起换行。
 */
export function wrapCjkText(text: string, wrapWidth: number, fontSize: number, reserve = 6): string {
  if (!text) return text;
  const limit = Math.max(fontSize * 2, wrapWidth - reserve);
  const outLines: string[] = [];
  for (const paragraph of text.split('\n')) {
    const chars = Array.from(paragraph);
    let line: string[] = [];
    let width = 0;
    const flush = (): void => {
      outLines.push(line.join(''));
      line = [];
      width = 0;
    };
    const carryLastChar = (): void => {
      // 把当前行末字带到下一行（行首禁则/行末禁则共用）
      const carry = line.length > 1 ? line.pop() : undefined;
      if (carry !== undefined) width -= charAdvance(carry, fontSize);
      flush();
      if (carry !== undefined) {
        line.push(carry);
        width += charAdvance(carry, fontSize);
      }
    };
    for (const ch of chars) {
      const w = charAdvance(ch, fontSize);
      if (line.length > 0 && width + w > limit + 0.01) {
        if (CLOSING_PUNCTUATION.has(ch)) {
          // 标点不能孤独成行：带上一字一起换行
          // 若上一行末尾本身也是连续收尾标点（如「）。」），一并带到下一行
          const trailing: string[] = [];
          while (line.length > 1 && CLOSING_PUNCTUATION.has(line[line.length - 1]!)) {
            const c = line.pop()!;
            width -= charAdvance(c, fontSize);
            trailing.unshift(c);
          }
          carryLastChar();
          for (const c of trailing) {
            line.push(c);
            width += charAdvance(c, fontSize);
          }
        } else if (OPENING_PUNCTUATION.has(line[line.length - 1]!)) {
          // 开括号/开引号不能留在行尾：带上一字一起换行
          carryLastChar();
        } else {
          flush();
        }
      }
      line.push(ch);
      width += w;
    }
    if (line.length > 0) outLines.push(line.join(''));
  }
  return outLines.join('\n');
}

export interface StartSelectDescBudget {
  fontSize: number;
  lines: number;
  lineHeight: number;
  /** 描述顶部（相对卡中心） */
  top: number;
  /** 描述底部（相对卡中心） */
  bottom: number;
  /** 招募价顶部（相对卡中心） */
  priceTop: number;
  /** 招募价底部（相对卡中心） */
  priceBottom: number;
  /** 描述底 → 价格顶的实际间距 */
  descPriceGap: number;
  /** 价格底 → 卡底的实际间距 */
  priceCardGap: number;
  /** 在最大行数内且各间距达标 */
  fits: boolean;
}

/** 按行数计算描述区纵向预算（行数先夹到 [1, descMaxLines] 之外仍按实际值判断 fits） */
export function startSelectDescriptionBudget(lines: number): StartSelectDescBudget {
  const m = START_SELECT_METRICS;
  const safeLines = Math.max(1, Math.ceil(Number.isFinite(lines) ? lines : 1));
  const top = m.descTopOffset;
  const bottom = top + safeLines * m.descLineHeight;
  const priceTop = m.priceCenterOffset - m.priceTextHeight / 2;
  const priceBottom = m.priceCenterOffset + m.priceTextHeight / 2;
  const descPriceGap = priceTop - bottom;
  const priceCardGap = m.cardHalfHeight - priceBottom;
  return {
    fontSize: m.descFontSize,
    lines: safeLines,
    lineHeight: m.descLineHeight,
    top,
    bottom,
    priceTop,
    priceBottom,
    descPriceGap,
    priceCardGap,
    fits: safeLines <= m.descMaxLines
      && descPriceGap >= m.minDescPriceGap
      && priceCardGap >= m.minPriceCardGap,
  };
}

/** 对一段技能描述文本给出预算结果 */
export function startSelectTextBudget(text: string): StartSelectDescBudget {
  const m = START_SELECT_METRICS;
  const lines = wrapCjkText(text, m.descWrapWidth, m.descFontSize).split('\n').length;
  return startSelectDescriptionBudget(lines);
}

// ═══════════════════════════ 模式选择卡片 ═══════════════════════════

/**
 * 模式选择卡片顶部布局（相对卡片左上角）与三卡横向布局常量，供场景与单测共用。
 * 卡宽 620、卡高 650、间距 40；2400 画布下三卡总宽 1940、左缘 230、卡底 876。
 */
export const MODE_CARD_METRICS = {
  cardW: 620,
  cardH: 650,
  cardGap: 40,
  cardTop: 226,
  /** 左上主题印章：中心 (left+72, top+50)，边长 68 → [left+38,left+106] × [top+16,top+84] */
  sealCenterXFromLeft: 72,
  sealCenterYFromTop: 50,
  sealSize: 68,
  /** 右上角标签（上次选择 / 推荐）：右缘 left+cardW-24，中心 y top+36，高约 44 */
  tagRightMargin: 24,
  tagCenterYFromTop: 36,
  tagMaxHeight: 46,
  /** 模式名中心 y top+76（52px，实测高约 60） */
  nameCenterYFromTop: 76,
  nameFontSize: 52,
  nameHeight: 60,
} as const;

export interface ModeCardTopRects {
  seal: DotPaginationRect;
  tag: DotPaginationRect;
  name: DotPaginationRect;
}

/** 模式卡顶部三元素边界（相对卡片左上角），用于重叠自检 */
export function modeCardTopRects(tagWidth: number): ModeCardTopRects {
  const m = MODE_CARD_METRICS;
  const seal: DotPaginationRect = {
    x: m.sealCenterXFromLeft - m.sealSize / 2,
    y: m.sealCenterYFromTop - m.sealSize / 2,
    w: m.sealSize,
    h: m.sealSize,
  };
  const tag: DotPaginationRect = {
    x: m.cardW - m.tagRightMargin - tagWidth,
    y: m.tagCenterYFromTop - m.tagMaxHeight / 2,
    w: tagWidth,
    h: m.tagMaxHeight,
  };
  // 模式名按 4 个字（最长「无尽模式」）估算宽度
  const nameW = m.nameFontSize * 4;
  const name: DotPaginationRect = {
    x: m.cardW / 2 - nameW / 2,
    y: m.nameCenterYFromTop - m.nameHeight / 2,
    w: nameW,
    h: m.nameHeight,
  };
  return { seal, tag, name };
}

/** 两个矩形是否相交（严格内部相交；边贴边不算） */
export function onboardingRectsOverlap(a: DotPaginationRect, b: DotPaginationRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
