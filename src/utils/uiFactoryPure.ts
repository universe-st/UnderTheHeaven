/**
 * UIFactory 的纯布局计算（不依赖 Phaser，可在 Node 环境单测）。
 *
 * - 面板标题牌：基于实测文本宽高动态计算底板，避免固定 32px 高度裁掉 30px 字形。
 * - 禁用按钮：主文字 + 状态说明的内嵌排布（同行放不下时自动上下堆叠）。
 */

/** 面板标题牌默认参数（画布 2400×1080 坐标） */
export const TITLE_PLATE = {
  /** 30px 标题实测高约 35px，底板至少 44px 才能上下留白、不裁字形 */
  minHeight: 44,
  /** 文字左右留白 */
  paddingX: 16,
  /** 文字上下留白 */
  paddingY: 10,
  /** 标题牌左边缘距面板左边缘（与原实现 px+10 对齐） */
  edgeInset: 10,
  radius: 6,
} as const;

export interface TitlePlateOptions {
  minHeight?: number;
  paddingX?: number;
  paddingY?: number;
  edgeInset?: number;
  radius?: number;
}

export interface TitlePlateLayout {
  /** 底板左上角与尺寸 */
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  /** 标题文字左边界 x（配合 origin(0, 0.5)）与垂直中心 y */
  textX: number;
  textY: number;
}

/**
 * 计算面板标题牌布局：
 * - 高度 = max(minHeight, 实测文本高 + 上下 padding)，保证字形完整、上下留白对称；
 * - 底板垂直跨越面板上边线（中心 = panelY，与旧版视觉位置一致），文字在底板内垂直居中；
 * - 宽度 = 实测文本宽 + 左右 padding；若超过面板内宽（左右各留 edgeInset）则收缩到面板内宽，
 *   但至少保留 文字宽 + 8 —— 标题再长也只“加宽”底板，绝不裁字；
 * - 文字在底板内水平居中。
 */
export function computeTitlePlateLayout(
  panelX: number,
  panelY: number,
  panelW: number,
  titleWidth: number,
  titleHeight: number,
  options?: TitlePlateOptions,
): TitlePlateLayout {
  const minHeight = options?.minHeight ?? TITLE_PLATE.minHeight;
  const paddingX = options?.paddingX ?? TITLE_PLATE.paddingX;
  const paddingY = options?.paddingY ?? TITLE_PLATE.paddingY;
  const edgeInset = options?.edgeInset ?? TITLE_PLATE.edgeInset;
  const radius = options?.radius ?? TITLE_PLATE.radius;

  const textW = Math.max(0, titleWidth);
  const textH = Math.max(0, titleHeight);

  const height = Math.max(minHeight, Math.ceil(textH + paddingY * 2));
  const x = panelX + edgeInset;
  const idealWidth = Math.ceil(textW + paddingX * 2);
  const panelMaxWidth = Math.max(0, Math.ceil(panelW - edgeInset * 2));
  // 面板内放得下就用理想宽度；放不下则收到面板内宽，但绝不比文字本身更窄
  const width = Math.min(idealWidth, Math.max(panelMaxWidth, Math.ceil(textW + 8)));
  const y = panelY - height / 2;

  return {
    x,
    y,
    width,
    height,
    radius,
    textX: x + (width - textW) / 2,
    textY: y + height / 2,
  };
}

// ── 禁用按钮内容排布 ──────────────────────────────────────────────

export const DISABLED_BUTTON_LAYOUT = {
  /** 主文字与状态说明同排时的间距 */
  gap: 16,
  /** 底板内左右最小留白 */
  padX: 24,
  /** 底板内上下最小留白（堆叠时判定是否放得下） */
  padY: 4,
  /** 堆叠时主文字与说明之间的间距 */
  stackGap: 2,
} as const;

export interface DisabledButtonContentInput {
  buttonW: number;
  buttonH: number;
  mainW: number;
  mainH: number;
  hintW?: number;
  hintH?: number;
  gap?: number;
  padX?: number;
  padY?: number;
  stackGap?: number;
}

export interface DisabledButtonContentLayout {
  mode: 'inline' | 'stacked';
  totalWidth: number;
  totalHeight: number;
  /** 各文本左边界（origin 0, 0.5）与垂直中心相对按钮中心的偏移 */
  mainX: number;
  mainY: number;
  hintX: number;
  hintY: number;
}

/**
 * 计算禁用按钮内「主文字（图标+标签）」与「状态说明」的排布：
 * 1. 无说明：主文字居中；
 * 2. 同排放得下（总宽 ≤ 按钮宽 - 2×padX）：整体水平居中，两者垂直居中；
 * 3. 同排放不下但上下堆叠放得下：主文字在上、说明在下，整体垂直居中；
 * 4. 都放不下：退回同排（宁可横向挤出一点，也不让文字压出按钮上下边）。
 */
export function layoutDisabledButtonContent(
  input: DisabledButtonContentInput,
): DisabledButtonContentLayout {
  const gap = input.gap ?? DISABLED_BUTTON_LAYOUT.gap;
  const padX = input.padX ?? DISABLED_BUTTON_LAYOUT.padX;
  const padY = input.padY ?? DISABLED_BUTTON_LAYOUT.padY;
  const stackGap = input.stackGap ?? DISABLED_BUTTON_LAYOUT.stackGap;

  const mainW = Math.max(0, input.mainW);
  const mainH = Math.max(0, input.mainH);
  const hintW = Math.max(0, input.hintW ?? 0);
  const hintH = Math.max(0, input.hintH ?? 0);

  if (hintW <= 0) {
    return {
      mode: 'inline',
      totalWidth: mainW,
      totalHeight: mainH,
      mainX: -mainW / 2,
      mainY: 0,
      hintX: 0,
      hintY: 0,
    };
  }

  const inlineTotal = mainW + gap + hintW;
  if (inlineTotal <= input.buttonW - padX * 2) {
    const startX = -inlineTotal / 2;
    return {
      mode: 'inline',
      totalWidth: inlineTotal,
      totalHeight: Math.max(mainH, hintH),
      mainX: startX,
      mainY: 0,
      hintX: startX + mainW + gap,
      hintY: 0,
    };
  }

  const stackedTotalH = mainH + stackGap + hintH;
  if (stackedTotalH <= input.buttonH - padY * 2) {
    const top = -stackedTotalH / 2;
    return {
      mode: 'stacked',
      totalWidth: Math.max(mainW, hintW),
      totalHeight: stackedTotalH,
      mainX: -mainW / 2,
      mainY: top + mainH / 2,
      hintX: -hintW / 2,
      hintY: top + mainH + stackGap + hintH / 2,
    };
  }

  // 兜底：同一行居中（可能略微横向溢出，但上下不压边）
  const startX = -inlineTotal / 2;
  return {
    mode: 'inline',
    totalWidth: inlineTotal,
    totalHeight: Math.max(mainH, hintH),
    mainX: startX,
    mainY: 0,
    hintX: startX + mainW + gap,
    hintY: 0,
  };
}
