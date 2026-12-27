import { describe, it, expect } from 'vitest';
import {
  DIALOG_BUBBLE_DEFAULTS,
  clampBubbleCenterX,
  clampBubbleTailX,
  computeBubbleGeometry,
  computeBubbleSize,
  wrapDialogText,
} from '../bubbleLayout';

/** 与 bubbleLayout 内部保持一致的避头点集合（测试用） */
const FORBIDDEN_START = /[，。！？；：、）》】」』”’…—～·,.!?;:)\]}]/;

describe('clampBubbleCenterX', () => {
  it('居中锚点：不钳制', () => {
    expect(clampBubbleCenterX(1200, 300, 2400, 16)).toBe(1200);
  });

  it('左边缘锚点：气泡右移，左边距 = margin', () => {
    expect(clampBubbleCenterX(54, 300, 2400, 16)).toBe(166);
  });

  it('右边缘锚点：气泡左移，右边距 = margin', () => {
    expect(clampBubbleCenterX(2380, 300, 2400, 16)).toBe(2234);
  });
});

describe('clampBubbleTailX', () => {
  it('偏移在框内：原样返回', () => {
    expect(clampBubbleTailX(-112, 300)).toBe(-112);
  });

  it('偏移超出框宽一半：钳制到 boxW/2 - 24', () => {
    expect(clampBubbleTailX(-500, 300)).toBe(-126);
    expect(clampBubbleTailX(500, 300)).toBe(126);
  });
});

describe('wrapDialogText', () => {
  it('16 字台词默认单行，不再被 14 字硬切出“之。”孤行', () => {
    const text = '算尽天下何须问，先机一步自得之。';
    expect(Array.from(text)).toHaveLength(16);
    expect(wrapDialogText(text)).toEqual([text]);
  });

  it('16 字台词限制 14 字/行时均衡分为 8+8，不出现 ≤2 字孤行', () => {
    const lines = wrapDialogText('算尽天下何须问，先机一步自得之。', 14);
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => Array.from(line).length)).toEqual([8, 8]);
    expect(lines.join('')).toBe('算尽天下何须问，先机一步自得之。');
  });

  it('中等长句（约 40 字）均衡分为 3 行，每行受控且末行不孤', () => {
    const text = '天下大势分久必合合久必分，英雄豪杰各领风骚数十年。棋盘之上风云变幻，一着不慎满盘皆输。';
    const lines = wrapDialogText(text, 18);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(lines.join('')).toBe(text);
    for (const line of lines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(18);
      expect(Array.from(line).length).toBeGreaterThanOrEqual(3);
    }
    for (const line of lines.slice(1)) {
      expect(FORBIDDEN_START.test(Array.from(line)[0] ?? '')).toBe(false);
    }
  });

  it('60 字级长句分为 3–4 行，完整容纳无丢字、无行首标点', () => {
    const text = '天下大势，分久必合，合久必分。英雄豪杰，各领风骚数十年。棋盘之上，风云变幻，一着不慎，满盘皆输。唯有审时度势，方能立于不败之地。';
    const lines = wrapDialogText(text, 18);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(lines.join('')).toBe(text);
    for (const line of lines.slice(1)) {
      expect(FORBIDDEN_START.test(Array.from(line)[0] ?? '')).toBe(false);
    }
    const lastLen = Array.from(lines[lines.length - 1] ?? '').length;
    expect(lastLen).toBeGreaterThanOrEqual(3);
  });

  it('打破 “4+4” 时强制避开行首逗号，且每行 ≤ maxChars', () => {
    // ‘，’ 位于下标 4，若均衡 4+4 会让第二行以逗号开头；必须换一种分法。
    const lines = wrapDialogText('一二三四，五六七', 4);
    expect(lines.join('')).toBe('一二三四，五六七');
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(4);
      expect(Array.from(line).length).toBeGreaterThanOrEqual(2);
      expect(FORBIDDEN_START.test(Array.from(line)[0] ?? '')).toBe(false);
    }
    const lastLen = Array.from(lines[lines.length - 1] ?? '').length;
    expect(lastLen).toBeGreaterThanOrEqual(3);
  });

  it('连续标点不会产生行首标点，也不会丢字', () => {
    const text = '一二三四五六七八九十，。！？';
    const lines = wrapDialogText(text, 8);
    expect(lines.join('')).toBe(text);
    for (const line of lines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(8);
    }
    for (const line of lines.slice(1)) {
      expect(FORBIDDEN_START.test(Array.from(line)[0] ?? '')).toBe(false);
    }
  });

  it('行尾不留下开引号/开括号', () => {
    const text = '他说：「天下英雄，唯使君与操耳。」然后大笑而去。';
    const lines = wrapDialogText(text, 9);
    expect(lines.join('')).toBe(text);
    for (const line of lines.slice(0, -1)) {
      expect(/[（《【「『“‘([{]$/.test(line)).toBe(false);
    }
  });

  it('保留显式换行，跳过空段', () => {
    expect(wrapDialogText('甲\n\n乙', 18)).toEqual(['甲', '乙']);
  });

  it('空文本返回单空行', () => {
    expect(wrapDialogText('', 18)).toEqual(['']);
    expect(wrapDialogText('   ', 18)).toEqual(['']);
  });

  it('maxChars 非法（0/小数）时仍能安全分行', () => {
    expect(wrapDialogText('一二三四', 0)).toEqual(['一', '二', '三', '四']);
    expect(wrapDialogText('一二三四', 2.9)).toEqual(['一二', '三四']);
  });

  it('默认行宽为 18 字', () => {
    expect(DIALOG_BUBBLE_DEFAULTS.maxChars).toBe(18);
  });
});

describe('computeBubbleSize', () => {
  it('按实测文字宽高 + padding 计算，并计入尾部高度', () => {
    const size = computeBubbleSize(448, 38);
    expect(size.boxW).toBe(448 + DIALOG_BUBBLE_DEFAULTS.padX * 2);
    expect(size.boxH).toBe(38 + DIALOG_BUBBLE_DEFAULTS.padY * 2);
    expect(size.totalH).toBe(size.boxH + DIALOG_BUBBLE_DEFAULTS.tailSize);
    expect(size.padY).toBeGreaterThanOrEqual(12);
  });

  it('极小文字仍满足最小盒尺寸', () => {
    const size = computeBubbleSize(10, 8);
    expect(size.boxW).toBe(DIALOG_BUBBLE_DEFAULTS.minBoxW);
    expect(size.boxH).toBe(DIALOG_BUBBLE_DEFAULTS.minBoxH);
    expect(size.totalH).toBe(DIALOG_BUBBLE_DEFAULTS.minBoxH + DIALOG_BUBBLE_DEFAULTS.tailSize);
  });

  it('maxBoxW 限制最大宽度但不会小于 minBoxW', () => {
    expect(computeBubbleSize(1000, 40, { maxBoxW: 600 }).boxW).toBe(600);
    expect(computeBubbleSize(1000, 40, { maxBoxW: 20 }).boxW).toBe(DIALOG_BUBBLE_DEFAULTS.minBoxW);
  });

  it('支持自定义 padding / tailSize', () => {
    const size = computeBubbleSize(100, 50, { padX: 10, padY: 12, tailSize: 6, minBoxW: 0, minBoxH: 0 });
    expect(size).toMatchObject({ boxW: 120, boxH: 74, totalH: 80, padX: 10, padY: 12, tailSize: 6 });
  });

  it('负文字尺寸按 0 处理', () => {
    const size = computeBubbleSize(-100, -50);
    expect(size.boxW).toBe(DIALOG_BUBBLE_DEFAULTS.minBoxW);
    expect(size.boxH).toBe(DIALOG_BUBBLE_DEFAULTS.minBoxH);
  });
});

describe('computeBubbleGeometry', () => {
  const base = {
    screenWidth: 2400,
    screenHeight: 1080,
    textWidth: 448,
    textHeight: 38,
  } as const;

  it('己方（tail down）：气泡在锚点上方生长，三角在盒外下方，文字四边留白', () => {
    const geo = computeBubbleGeometry({ ...base, anchorX: 1650, anchorY: 592, tailDir: 'down' });
    expect(geo.centerX).toBe(1650);
    expect(geo.boxW).toBe(496);
    expect(geo.boxH).toBe(74);
    expect(geo.tailX).toBe(0);
    expect(geo.totalTop).toBe(592 - geo.totalH);
    expect(geo.totalBottom).toBe(592);
    // 三角只占盒外 tailSize 区域：盒底 = 整体底 - tailSize
    expect(geo.boxBottom).toBe(geo.totalBottom - geo.tailSize);
    // 文字上下留白 ≥ 12px（默认 18px）
    expect(geo.textY - geo.boxTop).toBeGreaterThanOrEqual(12);
    expect(geo.boxBottom - (geo.textY + base.textHeight)).toBeGreaterThanOrEqual(12);
    // 不遮挡角色头像：角色槽顶 y=600，气泡整体底（含尾部）≤ 592
    expect(geo.totalBottom).toBeLessThanOrEqual(592);
  });

  it('敌方（tail up）：三角在盒外上方，水平钳制到左安全边距', () => {
    const geo = computeBubbleGeometry({ ...base, anchorX: 104, anchorY: 160, tailDir: 'up' });
    expect(geo.centerX).toBeGreaterThan(104); // 被安全区右推
    expect(geo.boxLeft).toBeGreaterThanOrEqual(64);
    expect(geo.tailX).toBe(104 - geo.centerX);
    expect(geo.totalTop).toBe(160);
    expect(geo.boxTop).toBe(160 + geo.tailSize);
    expect(geo.boxBottom).toBe(geo.boxTop + geo.boxH);
    expect(geo.totalBottom).toBe(geo.boxBottom);
    // 敌方头像区域 y ∈ [6, 86]，气泡顶 160 在其下方
    expect(geo.totalTop).toBeGreaterThan(86);
  });

  it('左右边缘锚点：整体保持在安全边距内，尾部偏移被钳制', () => {
    const left = computeBubbleGeometry({
      ...base,
      anchorX: 0,
      anchorY: 500,
      tailDir: 'down',
      textWidth: 250,
      textHeight: 38,
    });
    expect(left.boxLeft).toBeGreaterThanOrEqual(64);
    expect(left.tailX).toBeGreaterThanOrEqual(-left.boxW / 2 + 24);

    const right = computeBubbleGeometry({
      ...base,
      anchorX: 2400,
      anchorY: 500,
      tailDir: 'down',
      textWidth: 250,
      textHeight: 38,
    });
    expect(right.boxRight).toBeLessThanOrEqual(2400 - 64);
    expect(right.tailX).toBeLessThanOrEqual(right.boxW / 2 - 24);
  });

  it('纵向 clamp：靠近底部/顶部时不越出安全区', () => {
    const nearBottom = computeBubbleGeometry({ ...base, anchorX: 1200, anchorY: 1070, tailDir: 'up' });
    expect(nearBottom.totalBottom).toBeLessThanOrEqual(1080 - 36);
    expect(nearBottom.totalTop).toBeGreaterThanOrEqual(36);

    const nearTop = computeBubbleGeometry({ ...base, anchorX: 1200, anchorY: 10, tailDir: 'down' });
    expect(nearTop.totalTop).toBeGreaterThanOrEqual(36);
    expect(nearTop.totalBottom).toBeLessThanOrEqual(1080 - 36);
  });

  it('4 行长台词（约 60 字）完整位于 2400×1080，且不压敌方手牌底（y=346）与角色头像顶（y=600）', () => {
    const textHeight = 178; // 4 行：4 × 39 + 3 × 8 ≈ 180
    const textWidth = 18 * 28;
    const geo = computeBubbleGeometry({
      ...base,
      anchorX: 1650,
      anchorY: 592,
      tailDir: 'down',
      textWidth,
      textHeight,
    });
    expect(geo.boxWidthClamped).toBe(false);
    expect(geo.textY - geo.boxTop).toBeGreaterThanOrEqual(12);
    expect(geo.boxBottom - (geo.textY + textHeight)).toBeGreaterThanOrEqual(12);
    expect(geo.totalTop).toBeGreaterThan(346);
    expect(geo.totalBottom).toBeLessThanOrEqual(600);
    expect(geo.boxLeft).toBeGreaterThanOrEqual(64);
    expect(geo.boxRight).toBeLessThanOrEqual(2400 - 64);
  });

  it('行数 1–4、宽高组合下底部留白始终 ≥12px，尾部不侵入文字区', () => {
    for (const tailDir of ['up', 'down'] as const) {
      for (let lines = 1; lines <= 4; lines++) {
        for (const textWidth of [28, 200, 448, 504]) {
          const textHeight = lines * 39 + (lines - 1) * 8;
          const geo = computeBubbleGeometry({
            ...base,
            anchorX: 1200,
            anchorY: 540,
            tailDir,
            textWidth,
            textHeight,
          });
          const topPad = geo.textY - geo.boxTop;
          const bottomPad = geo.boxBottom - (geo.textY + textHeight);
          expect(topPad).toBeGreaterThanOrEqual(12);
          expect(bottomPad).toBeGreaterThanOrEqual(12);
          if (tailDir === 'up') {
            expect(geo.boxTop).toBe(geo.totalTop + geo.tailSize);
          } else {
            expect(geo.boxBottom).toBe(geo.totalBottom - geo.tailSize);
          }
        }
      }
    }
  });

  it('画布过窄时压缩盒宽并标记 boxWidthClamped，同时仍保持在安全区内', () => {
    const geo = computeBubbleGeometry({
      ...base,
      screenWidth: 600,
      anchorX: 300,
      anchorY: 300,
      tailDir: 'down',
    });
    expect(geo.boxWidthClamped).toBe(true);
    expect(geo.boxW).toBe(600 - 64 * 2);
    expect(geo.boxLeft).toBeGreaterThanOrEqual(64);
    expect(geo.boxRight).toBeLessThanOrEqual(600 - 64);
  });
});
