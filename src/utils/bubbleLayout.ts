/**
 * 战斗台词气泡的纯排版 / 几何工具（无 Phaser 依赖，可单测）。
 *
 * - wrapDialogText：均衡分行 + 禁止行首标点（避头点）+ 禁止 ≤2 字孤行；
 * - computeBubbleSize：由实测文字宽高 + padding/tail 推导气泡尺寸；
 * - computeBubbleGeometry：把气泡整体钳制在安全区内，并保证尾部三角只占空白 padding 区域。
 */

export const DIALOG_BUBBLE_DEFAULTS = {
  /** 单行最多字符数（28px 字号、中文全角约 18 字 ≈ 504px） */
  maxChars: 18,
  padX: 24,
  padY: 18,
  tailSize: 10,
  minBoxW: 96,
  minBoxH: 56,
  /** 左右安全边距（画布像素） */
  marginX: 64,
  /** 上下安全边距（画布像素，至少 36） */
  safeTop: 36,
  safeBottom: 36,
} as const;

/** 不能出现在行首的标点（避头点）。空格也禁止出现在行首。 */
const FORBIDDEN_LINE_START = new Set(Array.from('，。！？；：、）》】」』”’…—～·,.!?;:)]}%‰℃ \t　'));
/** 不能出现在行尾的标点（避尾点：开引号 / 开括号）。 */
const FORBIDDEN_LINE_END = new Set(Array.from('（《【「『“‘([{ \t　'));

function isForbiddenLineStart(ch: string | undefined): boolean {
  return ch !== undefined && FORBIDDEN_LINE_START.has(ch);
}

function isForbiddenLineEnd(ch: string | undefined): boolean {
  return ch !== undefined && FORBIDDEN_LINE_END.has(ch);
}

/**
 * 用动态规划为一整段文字挑选换行点：
 * - 每行长度 ∈ [1, maxChars]，行数从 ceil(n/maxChars) 起逐步尝试；
 * - 目标是各行长度尽量接近理想宽度（平方误差最小）；
 * - 行首/行尾禁则作为硬约束；若当前行数在禁则下无解，自动增加行数再试；
 * - 最后一行 ≤2 字加极大惩罚，保证短句不会出现孤行。
 * 返回各行的结束下标（exclusive），无解返回 null。
 */
function findBalancedBreaks(chars: string[], maxChars: number): number[] | null {
  const n = chars.length;
  if (n === 0) return [];
  const minLines = Math.ceil(n / maxChars);
  for (let lineCount = minLines; lineCount <= n; lineCount++) {
    const ideal = n / lineCount;
    const dp: number[][] = Array.from({ length: lineCount + 1 }, () => new Array<number>(n + 1).fill(Infinity));
    const prevStart: number[][] = Array.from({ length: lineCount + 1 }, () => new Array<number>(n + 1).fill(-1));
    dp[0]![0] = 0;

    for (let line = 1; line <= lineCount; line++) {
      // 当前是第 line 行（1-based），它覆盖 [start, end)。
      const remainingAfter = lineCount - line;
      for (let end = 1; end <= n; end++) {
        // 必须给后面的行各留至少 1 个字符；最后一行必须恰好结束于 n。
        if (line === lineCount && end !== n) continue;
        if (end > n - remainingAfter) continue;
        const startMin = Math.max(0, end - maxChars);
        const startFloor = line === 1 ? 0 : line - 1;
        for (let start = Math.max(startMin, startFloor); start <= end - 1; start++) {
          const prevCost = dp[line - 1]![start]!;
          if (prevCost === Infinity) continue;
          const length = end - start;
          if (length <= 0 || length > maxChars) continue;
          if (start > 0) {
            // 行首禁则 + 上一行行尾不能是开引号/开括号
            if (isForbiddenLineStart(chars[start])) continue;
            if (isForbiddenLineEnd(chars[start - 1])) continue;
          }
          if (end < n && isForbiddenLineEnd(chars[end - 1])) continue;

          let cost = (length - ideal) * (length - ideal);
          if (length === 1) cost += 500;
          if (line === lineCount && lineCount > 1 && length < 3) cost += 1_000_000;
          const candidate = prevCost + cost;
          if (candidate < dp[line]![end]!) {
            dp[line]![end] = candidate;
            prevStart[line]![end] = start;
          }
        }
      }
    }

    if (dp[lineCount]![n] === Infinity) continue;

    const ends: number[] = new Array<number>(lineCount);
    let end = n;
    for (let line = lineCount; line >= 1; line--) {
      ends[line - 1] = end;
      end = prevStart[line]![end]!;
    }
    return ends;
  }
  return null;
}

/**
 * 台词换行：均衡分行，避免出现 1–2 字孤行和行首标点。
 * 显式换行符会保留为段间换行；空文本返回 ['']。
 */
export function wrapDialogText(
  text: string,
  maxChars: number = DIALOG_BUBBLE_DEFAULTS.maxChars,
): string[] {
  const raw = (text ?? '').replace(/\r\n?/g, '\n');
  const limit = Math.max(1, Math.floor(maxChars));
  const paragraphs = raw
    .split('\n')
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
  if (paragraphs.length === 0) return [''];

  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const chars = Array.from(paragraph);
    if (chars.length <= limit) {
      lines.push(paragraph);
      continue;
    }
    const ends = findBalancedBreaks(chars, limit);
    if (!ends) {
      // 兜底：极端标点串在禁则下无解时，退回按 limit 硬切，保证不丢字。
      for (let i = 0; i < chars.length; i += limit) {
        lines.push(chars.slice(i, i + limit).join(''));
      }
      continue;
    }
    let start = 0;
    for (const end of ends) {
      lines.push(chars.slice(start, end).join(''));
      start = end;
    }
  }
  return lines.length > 0 ? lines : [''];
}

export interface BubbleSizeOptions {
  padX?: number;
  padY?: number;
  tailSize?: number;
  minBoxW?: number;
  minBoxH?: number;
  /** 可选的盒宽上限（通常为 screenWidth - 2 * marginX） */
  maxBoxW?: number;
}

export interface BubbleSize {
  boxW: number;
  boxH: number;
  /** 盒子高度 + 尾部三角高度（尾部永远画在盒子外侧的空白区） */
  totalH: number;
  padX: number;
  padY: number;
  tailSize: number;
}

/**
 * 由实测文字宽高计算气泡尺寸。文字宽高应包含字体实际渲染的行高与 lineSpacing，
 * 盒子四周至少保留 padX / padY（默认 24 / 18px）空白。
 */
export function computeBubbleSize(
  textWidth: number,
  textHeight: number,
  options: BubbleSizeOptions = {},
): BubbleSize {
  const padX = Math.max(0, options.padX ?? DIALOG_BUBBLE_DEFAULTS.padX);
  const padY = Math.max(0, options.padY ?? DIALOG_BUBBLE_DEFAULTS.padY);
  const tailSize = Math.max(0, options.tailSize ?? DIALOG_BUBBLE_DEFAULTS.tailSize);
  const minBoxW = Math.max(0, options.minBoxW ?? DIALOG_BUBBLE_DEFAULTS.minBoxW);
  const minBoxH = Math.max(0, options.minBoxH ?? DIALOG_BUBBLE_DEFAULTS.minBoxH);

  let boxW = Math.max(Math.max(0, textWidth) + padX * 2, minBoxW);
  if (options.maxBoxW !== undefined) {
    const maxBoxW = Math.max(minBoxW, options.maxBoxW);
    boxW = Math.min(boxW, Math.max(minBoxW, maxBoxW));
  }
  const boxH = Math.max(Math.max(0, textHeight) + padY * 2, minBoxH);
  return { boxW, boxH, totalH: boxH + tailSize, padX, padY, tailSize };
}

export interface BubbleGeometryInput {
  /** 三角尖端指向的锚点 x（世界坐标） */
  anchorX: number;
  /** 三角尖端指向的锚点 y（世界坐标）；up 时气泡向下生长，down 时气泡向上生长 */
  anchorY: number;
  textWidth: number;
  textHeight: number;
  screenWidth: number;
  screenHeight: number;
  /** up：三角朝上（敌方，气泡在锚点下方）；down：三角朝下（己方，气泡在锚点上方） */
  tailDir?: 'up' | 'down';
  marginX?: number;
  minY?: number;
  maxY?: number;
  padX?: number;
  padY?: number;
  tailSize?: number;
  minBoxW?: number;
  minBoxH?: number;
}

export interface BubbleGeometry {
  /** 盒子中心 x（世界坐标），也是容器原点 x */
  centerX: number;
  /** 气泡整体最高点 y（世界坐标），即容器原点 y */
  totalTop: number;
  /** 气泡整体最低点 y（世界坐标，含尾部三角） */
  totalBottom: number;
  boxW: number;
  boxH: number;
  totalH: number;
  /** 盒子顶部 y（世界坐标） */
  boxTop: number;
  boxBottom: number;
  boxLeft: number;
  boxRight: number;
  /** 文字顶部中心（origin 0.5, 0）的世界坐标 */
  textX: number;
  textY: number;
  padX: number;
  padY: number;
  /** 尾部三角在盒内绘制时的水平偏移（相对盒子中心） */
  tailX: number;
  tailSize: number;
  tailDir: 'up' | 'down';
  /** 是否因安全区上限而横向压缩了盒子（正常 18 字台词不会触发） */
  boxWidthClamped: boolean;
}

/**
 * 计算气泡完整几何：横向按安全边距 clamp，纵向整体（含尾部）按 [minY, maxY] clamp。
 * 尾部三角只画在盒子外侧的 tailSize 区域上；文字上下各留 padY（默认 18px）空白，
 * 因此三角不可能压到文字。
 */
export function computeBubbleGeometry(input: BubbleGeometryInput): BubbleGeometry {
  const tailDir = input.tailDir ?? 'up';
  const marginX = Math.max(0, input.marginX ?? DIALOG_BUBBLE_DEFAULTS.marginX);
  const minY = Math.max(0, input.minY ?? DIALOG_BUBBLE_DEFAULTS.safeTop);
  const maxY = Math.min(
    input.screenHeight,
    input.maxY ?? input.screenHeight - DIALOG_BUBBLE_DEFAULTS.safeBottom,
  );
  const maxBoxW = Math.max(0, input.screenWidth - marginX * 2);
  const requestedSize = computeBubbleSize(input.textWidth, input.textHeight, {
    padX: input.padX,
    padY: input.padY,
    tailSize: input.tailSize,
    minBoxW: input.minBoxW,
    minBoxH: input.minBoxH,
  });
  const size = computeBubbleSize(input.textWidth, input.textHeight, {
    padX: input.padX,
    padY: input.padY,
    tailSize: input.tailSize,
    minBoxW: input.minBoxW,
    minBoxH: input.minBoxH,
    maxBoxW,
  });

  const centerX = clampBubbleCenterX(input.anchorX, size.boxW, input.screenWidth, marginX);
  const tailX = clampBubbleTailX(input.anchorX - centerX, size.boxW);
  const rawTop = tailDir === 'down' ? input.anchorY - size.totalH : input.anchorY;
  const maxTop = Math.max(minY, maxY - size.totalH);
  const totalTop = Math.min(Math.max(rawTop, minY), maxTop);
  const boxTop = totalTop + (tailDir === 'down' ? 0 : size.tailSize);
  const boxBottom = boxTop + size.boxH;

  return {
    centerX,
    totalTop,
    totalBottom: totalTop + size.totalH,
    boxW: size.boxW,
    boxH: size.boxH,
    totalH: size.totalH,
    boxTop,
    boxBottom,
    boxLeft: centerX - size.boxW / 2,
    boxRight: centerX + size.boxW / 2,
    textX: centerX,
    textY: boxTop + size.padY,
    padX: size.padX,
    padY: size.padY,
    tailX,
    tailSize: size.tailSize,
    tailDir,
    boxWidthClamped: size.boxW < requestedSize.boxW,
  };
}

export function clampBubbleCenterX(
  anchorX: number,
  boxW: number,
  screenWidth: number,
  margin: number,
): number {
  const half = boxW / 2;
  return Math.min(Math.max(anchorX, margin + half), screenWidth - margin - half);
}

export function clampBubbleTailX(offsetX: number, boxW: number): number {
  const limit = boxW / 2 - 24;
  return Math.min(Math.max(offsetX, -limit), limit);
}
