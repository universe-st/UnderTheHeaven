/**
 * 新手教程右栏的程序化插图（全部在 1190×686 的本地坐标内绘制，不依赖网络资源）。
 *
 * 每个插图函数返回一个 Container：内部先画「深檀底 + 金边 + 圆角 + 四角回纹」的卡片底板，
 * 再按主题摆放真实素材（扑克牌 / 角色头像 / 卦象图 / 地图节点图标 / 铜钱）与说明标签。
 * 内容安全区：x ∈ [68, 1122]，y ∈ [62, 624]（四角回纹占 30..64）。
 */
import Phaser from 'phaser';
import type { Card } from '../models/Card';
import { rankToLabel } from '../models/Card';
import { hexagramImageKey } from '../models/RunState';
import type { Trigram } from '../models/RunState';
import type { TutorialIllustration } from './TutorialData';
import { createPokerCardVisual } from '../utils/CardVisual';
import { UIFactory } from '../utils/UIFactory';
import { wrapCjkText } from '../utils/onboardingMetrics';
import { CARD_W, FONT_FAMILY } from '../constants/Layout';

export const ILLUSTRATION_W = 1190;
export const ILLUSTRATION_H = 686;

/** 内容安全区（避开四角回纹） */
const SAFE = { left: 68, right: 1122, top: 62, bottom: 624, cx: 595 } as const;

const GOLD = 0xe0b050;
const GOLD_BRIGHT_TEXT = '#ffe08a';
const GOLD_DIM = 0xb89040;
const LINE = 0x8a6830;
const CARD_BG = 0x150c07;
const PAPER = '#f5e7c6';
const MUTED = '#cdb894';
const HILITE = '#ffdf90';

type Parent = Phaser.GameObjects.Container;

interface TextOpts {
  size: number;
  color: string;
  bold?: boolean;
  stroke?: string;
  strokeThickness?: number;
  originX?: number;
  originY?: number;
  wrap?: number;
  align?: 'left' | 'center' | 'right';
  lineSpacing?: number;
  shadow?: boolean;
}

function txt(scene: Phaser.Scene, parent: Parent, x: number, y: number, content: string, o: TextOpts): Phaser.GameObjects.Text {
  const strokeThickness = o.strokeThickness ?? Math.max(2, Math.round(o.size / 10));
  const style: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: FONT_FAMILY,
    fontSize: `${o.size}px`,
    fontStyle: o.bold === false ? 'normal' : 'bold',
    color: o.color,
    stroke: o.stroke ?? '#170b05',
    strokeThickness,
  };
  if (o.shadow !== false && strokeThickness > 0) {
    style.shadow = { offsetX: 0, offsetY: 2, color: 'rgba(0, 0, 0, 0.6)', blur: 4, fill: true, stroke: false };
  }
  if (o.align) style.align = o.align;
  if (o.lineSpacing !== undefined) style.lineSpacing = o.lineSpacing;
  // 中文换行先经 wrapCjkText 处理行首/行末禁则（避免「，」「。」掉到行首），再交给 wrappedText
  const text = o.wrap !== undefined
    ? UIFactory.wrappedText(scene, x, y, wrapCjkText(content, o.wrap, o.size), style, o.wrap)
    : scene.add.text(x, y, content, style);
  text.setOrigin(o.originX ?? 0.5, o.originY ?? 0.5);
  parent.add(text);
  return text;
}

function gfx(scene: Phaser.Scene, parent: Parent): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  parent.add(g);
  return g;
}

function roundRect(
  g: Phaser.GameObjects.Graphics,
  x: number, y: number, w: number, h: number, r: number,
  fill?: number, fillAlpha = 1, stroke?: number, strokeAlpha = 1, lineWidth = 0,
): void {
  if (fill !== undefined) {
    g.fillStyle(fill, fillAlpha);
    g.fillRoundedRect(x, y, w, h, r);
  }
  if (stroke !== undefined && lineWidth > 0) {
    g.lineStyle(lineWidth, stroke, strokeAlpha);
    g.strokeRoundedRect(x, y, w, h, r);
  }
}

interface PillOpts {
  fill: number;
  fillAlpha?: number;
  border?: number;
  borderAlpha?: number;
  color: string;
  size: number;
  bold?: boolean;
  radius?: number;
  lineWidth?: number;
  /** 覆盖文字描边（默认深色小描边；金色底用 0 并关闭阴影） */
  textStrokeThickness?: number;
  textShadow?: boolean;
}

function pill(scene: Phaser.Scene, parent: Parent, cx: number, cy: number, w: number, h: number, label: string, o: PillOpts): Phaser.GameObjects.Text {
  const g = gfx(scene, parent);
  roundRect(g, cx - w / 2, cy - h / 2, w, h, o.radius ?? h / 2, o.fill, o.fillAlpha ?? 1, o.border, o.borderAlpha ?? 1, o.border !== undefined ? (o.lineWidth ?? 2) : 0);
  return txt(scene, parent, cx, cy, label, {
    size: o.size,
    color: o.color,
    bold: o.bold,
    strokeThickness: o.textStrokeThickness,
    shadow: o.textShadow,
  });
}

function addImage(
  scene: Phaser.Scene, parent: Parent, x: number, y: number, key: string, size?: number,
): Phaser.GameObjects.Image | null {
  if (!scene.textures.exists(key)) return null;
  const img = scene.add.image(x, y, key);
  if (size !== undefined) img.setScale(size / Math.max(1, img.width));
  parent.add(img);
  return img;
}

function addCoin(scene: Phaser.Scene, parent: Parent, x: number, y: number, size: number): void {
  const coin = addImage(scene, parent, x, y, 'node_tongbao', size);
  if (!coin) {
    // 素材缺失时的兜底：手绘铜钱
    const g = gfx(scene, parent);
    g.fillStyle(0xd9a441, 1);
    g.fillCircle(x, y, size / 2);
    g.fillStyle(0x5a3018, 1);
    g.fillRect(x - size / 8, y - size / 8, size / 4, size / 4);
  }
}

function diamond(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, color: number, alpha = 1): void {
  g.fillStyle(color, alpha);
  g.fillPoints([
    new Phaser.Math.Vector2(x, y - r),
    new Phaser.Math.Vector2(x + r, y),
    new Phaser.Math.Vector2(x, y + r),
    new Phaser.Math.Vector2(x - r, y),
  ], true);
}

function hLine(g: Phaser.GameObjects.Graphics, x1: number, x2: number, y: number, color = GOLD_DIM, alpha = 0.45): void {
  const mid = (x1 + x2) / 2;
  g.lineStyle(1.5, color, alpha);
  g.lineBetween(x1, y, mid - 14, y);
  g.lineBetween(mid + 14, y, x2, y);
  diamond(g, mid, y, 5, GOLD, 0.85);
}

function drawCorner(g: Phaser.GameObjects.Graphics, x: number, y: number, dx: 1 | -1, dy: 1 | -1): void {
  const len = 32;
  g.lineStyle(3, 0xe0b860, 0.9);
  g.lineBetween(x, y + dy * len, x, y);
  g.lineBetween(x, y, x + dx * len, y);
  g.lineStyle(1.5, 0xb89040, 0.8);
  g.lineBetween(x + dx * 11, y + dy * (len - 9), x + dx * 11, y + dy * 11);
  g.lineBetween(x + dx * 11, y + dy * 11, x + dx * (len - 9), y + dy * 11);
  diamond(g, x + dx * (len - 17), y + dy * (len - 17), 5, 0xe0b860, 0.95);
}

/** 深檀底 + 金边 + 圆角 + 四角回纹底板 */
function drawPanel(scene: Phaser.Scene, root: Parent): void {
  const g = gfx(scene, root);
  const W = ILLUSTRATION_W;
  const H = ILLUSTRATION_H;
  g.fillStyle(0x1c1009, 0.97);
  g.fillRoundedRect(0, 0, W, H, 24);
  g.fillStyle(0x2c1a0e, 0.5);
  g.fillRoundedRect(8, 8, W - 16, 140, { tl: 18, tr: 18, bl: 0, br: 0 });
  g.fillStyle(0x100805, 0.35);
  g.fillRoundedRect(8, H - 90, W - 16, 82, { tl: 0, tr: 0, bl: 18, br: 18 });
  g.lineStyle(3, 0xb89040, 0.9);
  g.strokeRoundedRect(2, 2, W - 4, H - 4, 22);
  g.lineStyle(1, 0x7a5a30, 0.5);
  g.strokeRoundedRect(12, 12, W - 24, H - 24, 16);
  drawCorner(g, 30, 30, 1, 1);
  drawCorner(g, W - 30, 30, -1, 1);
  drawCorner(g, 30, H - 30, 1, -1);
  drawCorner(g, W - 30, H - 30, -1, -1);
}

// ═══════════════════════════ 通用小部件 ═══════════════════════════

let cardSeq = 0;

function mkCard(suit: Card['suit'], rank: number, label?: string, seal?: Card['seal']): Card {
  return {
    uid: `tut-card-${++cardSeq}`,
    suit,
    rank,
    rankLabel: label ?? rankToLabel(rank),
    score: rank,
    seal,
  };
}

/** 摆出一组（可重叠的）迷你扑克牌，整组围绕 cx 居中 */
function cardGroup(scene: Phaser.Scene, parent: Parent, cards: Card[], cx: number, cy: number, scale: number, step: number): void {
  const cardW = CARD_W * scale;
  const totalW = cardW + step * (cards.length - 1);
  const startX = cx - totalW / 2 + cardW / 2;
  cards.forEach((card, i) => {
    const obj = createPokerCardVisual(scene, card, startX + i * step, cy);
    obj.setScale(scale);
    parent.add(obj);
  });
}

/** 用 Graphics 画一个顺时针循环箭头（替代可能缺字体的 ↻ 字符） */
function cycleArrow(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number, color: number): void {
  g.lineStyle(4, color, 0.95);
  g.beginPath();
  g.arc(cx, cy, r, Phaser.Math.DegToRad(-60), Phaser.Math.DegToRad(250), false);
  g.strokePath();
  // 箭头：位于弧线终点 (angle 250°)
  const a = Phaser.Math.DegToRad(250);
  const tipX = cx + Math.cos(a) * r;
  const tipY = cy + Math.sin(a) * r;
  const tx = -Math.sin(a);
  const ty = Math.cos(a);
  const nx = Math.cos(a);
  const ny = Math.sin(a);
  g.fillStyle(color, 0.95);
  g.fillPoints([
    new Phaser.Math.Vector2(tipX + tx * 15, tipY + ty * 15),
    new Phaser.Math.Vector2(tipX - tx * 11 + nx * 10, tipY - ty * 11 + ny * 10),
    new Phaser.Math.Vector2(tipX - tx * 11 - nx * 10, tipY - ty * 11 - ny * 10),
  ], true);
}

function arrowRight(g: Phaser.GameObjects.Graphics, x1: number, x2: number, y: number, color = GOLD, width = 3.5): void {
  const head = 13;
  g.lineStyle(width, color, 0.95);
  g.lineBetween(x1, y, x2 - head, y);
  g.lineBetween(x2 - head, y - head + 2, x2, y);
  g.lineBetween(x2 - head, y + head - 2, x2, y);
}

// ═══════════════════════════ 1. modes ═══════════════════════════

interface ModeCardSpec {
  name: string;
  tagline: string;
  accent: number;
  accentText: string;
  big: string;
  unit: string;
  bossChip: string;
  chipWidth: number;
  line1: string;
  line2: string;
  track: 'single' | 'fourRows' | 'loop';
}

const MODE_CARDS: ModeCardSpec[] = [
  {
    name: '快速局', tagline: '九层轻旅 · 一鼓作气', accent: 0x4fc3b0, accentText: '#9ff0e0',
    big: '9', unit: '层', bossChip: '1 位 Boss', chipWidth: 196,
    line1: '短局快节奏', line2: '容错更高，先熟悉规则', track: 'single',
  },
  {
    name: '标准局', tagline: '四章征途 · 稳扎稳打', accent: 0xe0b050, accentText: '#ffd98a',
    big: '36', unit: '层', bossChip: '4 位 Boss', chipWidth: 196,
    line1: '四章完整征程', line2: '每 9 层一位 Boss', track: 'fourRows',
  },
  {
    name: '无尽模式', tagline: '轮回不息 · 越战越强', accent: 0xc07be0, accentText: '#e6bdf7',
    big: '∞', unit: '', bossChip: '每 9 层 1 位 Boss', chipWidth: 252,
    line1: '每 9 层一轮 Boss', line2: '敌人越来越强', track: 'loop',
  },
];

function buildModes(scene: Phaser.Scene, root: Parent): void {
  const cardW = 330;
  const gap = 32;
  const top = 70;
  const cardH = 494;

  MODE_CARDS.forEach((spec, i) => {
    const x = SAFE.left + i * (cardW + gap);
    const cx = x + cardW / 2;
    const g = gfx(scene, root);
    // 卡片底
    roundRect(g, x, top, cardW, cardH, 18, CARD_BG, 0.94, spec.accent, 0.8, 2.2);
    roundRect(g, x + 6, top + 6, cardW - 12, 58, 14, spec.accent, 0.12);
    // 顶部装饰线
    g.lineStyle(3, spec.accent, 0.85);
    g.lineBetween(x + 34, top + 16, x + cardW - 34, top + 16);
    diamond(g, x + 34, top + 16, 5, spec.accent, 0.95);
    diamond(g, x + cardW - 34, top + 16, 5, spec.accent, 0.95);

    txt(scene, root, cx, top + 58, spec.name, { size: 40, color: spec.accentText, strokeThickness: 4 });
    // 玩法说明标签统一 ≥26px（26px 行高约 28：top+86..top+114，下方大数字自 top+124 起）
    txt(scene, root, cx, top + 100, spec.tagline, { size: 26, color: MUTED, bold: false, strokeThickness: 2 });

    // 大数字 + 单位
    if (spec.unit) {
      txt(scene, root, cx + 10, top + 178, spec.big, { size: 92, color: spec.accentText, originX: 1, originY: 0.5, strokeThickness: 7 });
      txt(scene, root, cx + 10 + 14, top + 196, spec.unit, { size: 32, color: PAPER, originX: 0, originY: 0.5 });
    } else {
      txt(scene, root, cx, top + 178, spec.big, { size: 106, color: spec.accentText, strokeThickness: 7 });
    }

    // Boss 数量标签
    pill(scene, root, cx, top + 250, spec.chipWidth, 46, spec.bossChip, {
      fill: spec.accent, fillAlpha: 0.16, border: spec.accent, borderAlpha: 0.7,
      color: spec.accentText, size: 26, textStrokeThickness: 2, radius: 23,
    });

    // 层数轨道
    const trackG = gfx(scene, root);
    const pillW = 24;
    const pillGap = 6;
    const startX = cx - (9 * pillW + 8 * pillGap) / 2;
    const drawFloorPill = (px: number, py: number, w: number, h: number, boss: boolean): void => {
      roundRect(
        trackG, px, py, w, h, 6,
        boss ? 0xb23a2a : 0x4a2f1a, 1,
        boss ? 0xffd166 : 0x8a6a3a, boss ? 0.95 : 0.75, boss ? 2 : 1.2,
      );
    };

    if (spec.track === 'single' || spec.track === 'loop') {
      // 层数轨道下移至 top+318（386），为上方 26px「Boss」标注留出 11px 间隙
      const rowY = top + 318;
      const rowH = spec.track === 'loop' ? 34 : 44;
      for (let k = 0; k < 9; k++) {
        drawFloorPill(startX + k * (pillW + pillGap), rowY, pillW, rowH, k === 8);
      }
      if (spec.track === 'single') {
        // 终点标注（26px：中心 rowY-20 → 高约 28，位于 Boss 数量标签与最后一格之间）
        txt(scene, root, startX + 8 * (pillW + pillGap) + pillW / 2, rowY - 20, 'Boss', { size: 26, color: '#ffb37a', strokeThickness: 2 });
      } else {
        // 循环箭头在轨道与说明行之间（rowY+58=444，半径 17 → 427..461；说明行自 top+473 起）
        cycleArrow(trackG, cx, rowY + 58, 17, spec.accent);
      }
    } else {
      // 标准局：4 章 × 9 层，每章末位为 Boss
      const rowH = 15;
      const rowGap = 11;
      const rowsTop = top + 292;
      for (let row = 0; row < 4; row++) {
        const py = rowsTop + row * (rowH + rowGap);
        for (let k = 0; k < 9; k++) {
          drawFloorPill(startX + k * (pillW + pillGap), py, pillW, rowH, k === 8);
        }
      }
    }

    // 两行说明
    // line1: 488..~503；line2: 528..542（gap ≥11），卡底 top+494=564
    txt(scene, root, cx, top + 418, spec.line1, { size: 26, color: spec.accentText, strokeThickness: 3 });
    txt(scene, root, cx, top + 458, spec.line2, { size: 26, color: MUTED, bold: false, strokeThickness: 2 });
  });

  // 底部一句总结
  txt(scene, root, SAFE.cx, 595, '三种模式，同一个目标：击败最终 Boss', { size: 28, color: HILITE, strokeThickness: 3 });
}

// ═══════════════════════════ 2. patterns ═══════════════════════════

interface PatternGroupSpec {
  name: string;
  coeff: string;
  cards: Card[];
}

function patternLabel(scene: Phaser.Scene, parent: Parent, cx: number, y: number, name: string, coeff: string): void {
  const nameText = txt(scene, parent, 0, y, name, { size: 32, color: PAPER, originX: 0, originY: 0.5 });
  const chipW = 88;
  const chipH = 38;
  const gap = 12;
  const total = nameText.width + gap + chipW;
  const startX = cx - total / 2;
  nameText.setX(startX);
  pill(scene, parent, startX + nameText.width + gap + chipW / 2, y, chipW, chipH, coeff, {
    fill: GOLD, border: 0xffe9a8, borderAlpha: 0.9, color: '#2a1406', size: 26, textStrokeThickness: 0, textShadow: false,
  });
}

function buildPatterns(scene: Phaser.Scene, root: Parent): void {
  const scale = 0.5;
  const step = 45;

  const row1: PatternGroupSpec[] = [
    { name: '单张', coeff: '×1', cards: [mkCard('spade', 15, 'A')] },
    { name: '对子', coeff: '×1.2', cards: [mkCard('spade', 8), mkCard('heart', 8)] },
    {
      name: '三带一', coeff: '×1.5',
      cards: [mkCard('spade', 13, 'K'), mkCard('heart', 13, 'K'), mkCard('club', 13, 'K'), mkCard('diamond', 5)],
    },
  ];
  const row2: PatternGroupSpec[] = [
    {
      name: '顺子', coeff: '×2',
      cards: [mkCard('club', 5), mkCard('diamond', 6), mkCard('spade', 7), mkCard('heart', 8), mkCard('club', 9)],
    },
    {
      name: '炸弹', coeff: '×3',
      cards: [mkCard('spade', 7), mkCard('club', 7), mkCard('heart', 7), mkCard('diamond', 7)],
    },
    { name: '王炸', coeff: '×4', cards: [mkCard(null, 25, '虎'), mkCard(null, 30, '龍')] },
  ];

  const layoutRow = (groups: PatternGroupSpec[], cardY: number, labelY: number, gap: number): void => {
    const widths = groups.map((grp) => CARD_W * scale + step * (grp.cards.length - 1));
    const total = widths.reduce((sum, w) => sum + w, 0) + gap * (groups.length - 1);
    let cursor = SAFE.cx - total / 2;
    groups.forEach((grp, i) => {
      const w = widths[i]!;
      const cx = cursor + w / 2;
      cardGroup(scene, root, grp.cards, cx, cardY, scale, step);
      patternLabel(scene, root, cx, labelY, grp.name, grp.coeff);
      cursor += w + gap;
    });
  };

  layoutRow(row1, 158, 254, 60);
  layoutRow(row2, 386, 482, 56);

  // 底部规则条
  const bar = gfx(scene, root);
  roundRect(bar, SAFE.left, 548, SAFE.right - SAFE.left, 50, 25, 0x120a06, 0.78, LINE, 0.6, 1.5);
  txt(scene, root, SAFE.cx, 573, '同牌型比点数 · 炸弹压一切 · 王炸最大', { size: 28, color: HILITE, strokeThickness: 3 });
}

// ═══════════════════════════ 3. damage ═══════════════════════════

interface BoxOpts {
  accent?: boolean;
  captionSize?: number;
  valueSize?: number;
}

function formulaBox(
  scene: Phaser.Scene, parent: Parent, cx: number, cy: number, w: number, h: number,
  caption: string, value: string, o: BoxOpts = {},
): void {
  const g = gfx(scene, parent);
  roundRect(
    g, cx - w / 2, cy - h / 2, w, h, 14,
    o.accent ? 0x3a2410 : CARD_BG, 0.94,
    o.accent ? GOLD : LINE, o.accent ? 0.95 : 0.8, o.accent ? 2.6 : 2,
  );
  // 公式框标题 26px：中心 cy-h/2+24，高约 28 → 距框顶 10px，与下方数值（自 cy-3 起）留 14px
  txt(scene, parent, cx, cy - h / 2 + 24, caption, { size: o.captionSize ?? 26, color: o.accent ? '#ffd98a' : MUTED, bold: false, strokeThickness: 2 });
  txt(scene, parent, cx, cy + h / 2 - 34, value, { size: o.valueSize ?? 42, color: o.accent ? GOLD_BRIGHT_TEXT : PAPER, strokeThickness: 4 });
}

function buildDamage(scene: Phaser.Scene, root: Parent): void {
  // 公式横幅
  const banner = gfx(scene, root);
  roundRect(banner, SAFE.left, SAFE.top, SAFE.right - SAFE.left, 58, 16, 0x2e1a0e, 0.92, LINE, 0.8, 2);
  txt(scene, root, SAFE.cx, SAFE.top + 29, '伤害 = 手牌分数 × 牌型系数（清空手牌再 ×5）', { size: 32, color: HILITE, strokeThickness: 3 });

  // ── 例 1：对子 8 + 8 ──
  txt(scene, root, 88, 148, '例 1 · 对子 8 + 8', { size: 28, color: '#e8b858', originX: 0, originY: 0.5 });
  txt(scene, root, SAFE.right, 148, '16 × 1.2 = 19.2，四舍五入为 19', { size: 26, color: MUTED, bold: false, originX: 1, originY: 0.5 });

  cardGroup(scene, root, [mkCard('spade', 8), mkCard('heart', 8)], 166, 228, 0.42, 46);
  const y1 = 232;
  formulaBox(scene, root, 396, y1, 200, 110, '手牌分数', '8 + 8 = 16', { valueSize: 38 });
  txt(scene, root, 540, y1, '×', { size: 46, color: GOLD_BRIGHT_TEXT, strokeThickness: 4 });
  formulaBox(scene, root, 667, y1, 170, 110, '对子系数', '×1.2', { valueSize: 44 });
  txt(scene, root, 798, y1, '=', { size: 46, color: GOLD_BRIGHT_TEXT, strokeThickness: 4 });
  formulaBox(scene, root, 968, y1, 230, 110, '实际伤害', '19', { accent: true, valueSize: 52 });

  const div1 = gfx(scene, root);
  hLine(div1, 88, SAFE.right, 314);

  // ── 例 2：清空手牌的王炸 ──
  txt(scene, root, 88, 348, '例 2 · 清空手牌的王炸', { size: 28, color: '#e8b858', originX: 0, originY: 0.5 });
  txt(scene, root, SAFE.right, 348, '55 = 虎 25 + 龍 30；×4 是王炸系数', { size: 26, color: MUTED, bold: false, originX: 1, originY: 0.5 });

  cardGroup(scene, root, [mkCard(null, 25, '虎'), mkCard(null, 30, '龍')], 166, 460, 0.42, 46);
  const y2 = 464;
  formulaBox(scene, root, 423, y2, 250, 114, '王炸 55 × 4', '220', { valueSize: 44 });
  const arrowG = gfx(scene, root);
  arrowRight(arrowG, 556, 592, y2, GOLD);
  formulaBox(scene, root, 678, y2, 162, 114, '清空手牌', '×5', { accent: true, valueSize: 48 });
  arrowRight(arrowG, 768, 804, y2, GOLD);
  formulaBox(scene, root, 948, y2, 276, 114, '最终伤害', '1100', { accent: true, valueSize: 54 });

  // 底部提醒
  const warn = gfx(scene, root);
  roundRect(warn, SAFE.left, 552, SAFE.right - SAFE.left, 56, 14, 0x3a1a12, 0.92, 0xc86a4a, 0.75, 2);
  txt(scene, root, SAFE.cx, 580, '「不出」会让对方结算最后一手伤害，残血时尤其要算清。', { size: 27, color: '#ffd0a8', strokeThickness: 3 });
}

// ═══════════════════════════ 4. characters ═══════════════════════════

interface RosterMember {
  id: 'liubowen' | 'hanxin' | 'guanyu';
  name: string;
  role: string;
  active: boolean;
}

function buildCharacters(scene: Phaser.Scene, root: Parent): void {
  const members: RosterMember[] = [
    { id: 'liubowen', name: '刘伯温', role: '主动 · 筹策', active: true },
    { id: 'hanxin', name: '韩信', role: '自动 · 点兵', active: false },
    { id: 'guanyu', name: '关羽', role: '自动 · 武圣', active: false },
  ];

  // 左：阵容
  txt(scene, root, 70, 84, '阵容 · 最多 10 位人杰', { size: 30, color: HILITE, originX: 0, originY: 0.5 });
  pill(scene, root, 730, 84, 80, 40, '3/10', {
    fill: 0x2c1b0e, border: GOLD_DIM, borderAlpha: 0.8, color: '#ffd98a', size: 26, radius: 20,
  });

  const slotW = 212;
  const slotGap = 18;
  const slotTop = 110;
  const slotH = 304;
  members.forEach((m, i) => {
    const sx = 70 + i * (slotW + slotGap);
    const cx = sx + slotW / 2;
    const g = gfx(scene, root);
    roundRect(g, sx, slotTop, slotW, slotH, 16, CARD_BG, 0.94, m.active ? GOLD : LINE, m.active ? 0.95 : 0.8, m.active ? 2.6 : 1.8);
    if (m.active) {
      roundRect(g, sx + 5, slotTop + 5, slotW - 10, slotH - 10, 13, GOLD, 0.05);
    }
    // 头像框
    roundRect(g, cx - 80, slotTop + 14, 160, 160, 14, 0x2a160c, 1, m.active ? GOLD : 0x6a4a2a, 0.8, 2);
    addImage(scene, root, cx, slotTop + 94, `char_${m.id}`, 150);
    txt(scene, root, cx, slotTop + 200, m.name, { size: 34, color: PAPER, strokeThickness: 4 });
    pill(scene, root, cx, slotTop + 260, 160, 42, m.role, {
      fill: m.active ? GOLD : 0x2c1b0e, fillAlpha: m.active ? 0.95 : 1,
      border: m.active ? 0xffe9a8 : 0x7a5a30, borderAlpha: 0.9,
      color: m.active ? '#2a1406' : '#e8d5a3', size: 26,
      textStrokeThickness: m.active ? 0 : 2, textShadow: !m.active,
    });
  });

  // 左下：牌权 → 主动技 流程
  txt(scene, root, 70, 446, '主动技 · 每次获得牌权后可用 1 次', { size: 27, color: '#ffd98a', originX: 0, originY: 0.5 });
  const flowChips: Array<{ label: string; w: number; accent?: boolean }> = [
    { label: '获得牌权', w: 138 },
    { label: '主动技 +1 次', w: 178, accent: true },
    { label: '手动发动', w: 138 },
  ];
  const flowG = gfx(scene, root);
  let fx = 70;
  const flowY = 504;
  flowChips.forEach((chip, idx) => {
    pill(scene, root, fx + chip.w / 2, flowY, chip.w, 50, chip.label, {
      fill: chip.accent ? GOLD : 0x24150c, fillAlpha: chip.accent ? 0.95 : 0.95,
      border: chip.accent ? 0xffe9a8 : 0x8a6830, borderAlpha: 0.9,
      color: chip.accent ? '#2a1406' : PAPER, size: 26,
      textStrokeThickness: chip.accent ? 0 : 2, textShadow: !chip.accent,
    });
    fx += chip.w;
    if (idx < flowChips.length - 1) {
      arrowRight(flowG, fx + 8, fx + 38, flowY, GOLD, 3);
      fx += 46;
    }
  });
  // 26px：558 → 544..572；596 → 582..610（gap 10），均在 SAFE.bottom=624 之上
  txt(scene, root, 70, 558, '自动技满足条件时自行触发，无需点击。', { size: 26, color: MUTED, bold: false, originX: 0, originY: 0.5 });
  txt(scene, root, 70, 596, '点击战斗中的角色头像，即可查看技能详情。', { size: 26, color: '#f0e2c4', originX: 0, originY: 0.5 });

  // 右：技能详情卡
  const panel = gfx(scene, root);
  roundRect(panel, 790, SAFE.top, 332, 562, 18, CARD_BG, 0.95, GOLD, 0.85, 2.2);
  txt(scene, root, 812, 92, '技能详情', { size: 26, color: '#e8b858', originX: 0, originY: 0.5 });
  txt(scene, root, 1098, 92, '✕', { size: 26, color: '#b9a382', originX: 1, originY: 0.5, strokeThickness: 0, shadow: false });

  roundRect(panel, 812, 120, 92, 92, 12, 0x2a160c, 1, GOLD, 0.85, 2);
  addImage(scene, root, 858, 166, 'char_liubowen', 84);
  txt(scene, root, 920, 146, '刘伯温', { size: 34, color: PAPER, originX: 0, originY: 0.5, strokeThickness: 4 });
  txt(scene, root, 920, 186, '明 · 主动技', { size: 26, color: '#ffd98a', originX: 0, originY: 0.5, strokeThickness: 2 });

  hLine(panel, 812, 1098, 228);

  txt(scene, root, 812, 258, '筹策', { size: 34, color: HILITE, originX: 0, originY: 0.5, strokeThickness: 4 });
  pill(scene, root, 1060, 258, 80, 40, '主动', {
    fill: GOLD, border: 0xffe9a8, color: '#2a1406', size: 26, radius: 20, textStrokeThickness: 0, textShadow: false,
  });

  txt(scene, root, 812, 286, '选择两张点数差大于 1 的牌，创造一张点数在两者之间的临时牌。', {
    size: 26, color: '#f0e2c4', bold: false, originX: 0, originY: 0, wrap: 288, lineSpacing: 8,
  });

  roundRect(panel, 812, 430, 288, 62, 12, 0xa86a24, 1, 0xf0d488, 0.95, 2.5);
  txt(scene, root, 956, 461, '发动主动技', { size: 29, color: '#fff3d0', strokeThickness: 3 });
  // 26px：504..532 / 548..576（按钮底 492，面板底 624）
  txt(scene, root, 956, 518, '每次获得牌权后可用 1 次', { size: 26, color: MUTED, bold: false, strokeThickness: 2 });
  txt(scene, root, 956, 562, '点击头像 · 查看技能详情', { size: 26, color: '#ffd98a', bold: false, strokeThickness: 2 });
}

// ═══════════════════════════ 5. shop ═══════════════════════════

function buildShop(scene: Phaser.Scene, root: Parent): void {
  txt(scene, root, SAFE.left, 86, '黄金台 · 四格货架', { size: 32, color: HILITE, originX: 0, originY: 0.5, strokeThickness: 4 });

  const wallet = gfx(scene, root);
  roundRect(wallet, 940, 64, 182, 44, 22, 0x2e1a0e, 0.95, LINE, 0.8, 2);
  addCoin(scene, root, 966, 86, 30);
  txt(scene, root, 988, 86, '通宝 128', { size: 26, color: '#ffe9b0', originX: 0, originY: 0.5, strokeThickness: 2 });

  const cardW = 250;
  const gap = 18;
  const top = 122;
  const cardH = 394;
  const accentText = '#ffd98a';

  const drawGoodBase = (x: number, accent: number, highlight: boolean): void => {
    const g = gfx(scene, root);
    roundRect(g, x, top, cardW, cardH, 16, CARD_BG, 0.94, highlight ? GOLD : LINE, highlight ? 0.95 : 0.8, highlight ? 2.6 : 1.8);
    if (highlight) roundRect(g, x + 5, top + 5, cardW - 10, cardH - 10, 13, GOLD, 0.05);
    g.lineStyle(3, accent, 0.85);
    g.lineBetween(x + 22, top + 10, x + cardW - 22, top + 10);
  };

  const drawGoodFooter = (cx: number): void => {
    // 价格行：铜钱 +「通宝」
    addCoin(scene, root, cx - 26, top + 324, 26);
    txt(scene, root, cx - 8, top + 324, '通宝', { size: 26, color: '#ffe9b0', originX: 0, originY: 0.5, strokeThickness: 2 });
    // 「详情」按钮示意
    pill(scene, root, cx, top + 362, 112, 40, '详情', {
      fill: 0x2c1b0e, border: GOLD_DIM, borderAlpha: 0.9, color: '#ffe9b0', size: 26, radius: 20,
    });
  };

  // ① 人杰
  {
    const x = SAFE.left;
    const cx = x + cardW / 2;
    drawGoodBase(x, 0xe0b050, false);
    pill(scene, root, cx, top + 34, 128, 36, '人杰', { fill: GOLD, fillAlpha: 0.18, border: GOLD, borderAlpha: 0.7, color: accentText, size: 26 });
    const g = gfx(scene, root);
    roundRect(g, cx - 74, top + 62, 148, 148, 14, 0x2a160c, 1, GOLD, 0.7, 2);
    addImage(scene, root, cx, top + 136, 'char_bianque', 138);
    // 名称 top+240（高约 40 → 220..260），副说明 top+284（26px → 270..298），价格行自 top+311 起
    txt(scene, root, cx, top + 240, '扁鹊', { size: 34, color: PAPER, strokeThickness: 4 });
    txt(scene, root, cx, top + 284, '战国 · 招募人杰', { size: 26, color: MUTED, bold: false, strokeThickness: 2 });
    drawGoodFooter(cx);
  }

  // ② 卜辞（高亮）
  {
    const x = SAFE.left + (cardW + gap);
    const cx = x + cardW / 2;
    drawGoodBase(x, 0xc07be0, true);
    pill(scene, root, cx, top + 34, 128, 36, '卜辞', { fill: 0xc07be0, fillAlpha: 0.2, border: 0xc07be0, borderAlpha: 0.8, color: '#e6bdf7', size: 26 });
    const g = gfx(scene, root);
    roundRect(g, cx - 74, top + 62, 148, 148, 14, 0xf0e6d2, 1, 0xd4a017, 0.95, 2.5);
    addImage(scene, root, cx, top + 136, hexagramImageKey('乾', '乾'), 128);
    txt(scene, root, cx, top + 240, '乾为天', { size: 34, color: PAPER, strokeThickness: 4 });
    txt(scene, root, cx, top + 284, '传 · 主动 · 一次性', { size: 26, color: '#ffd98a', bold: false, strokeThickness: 2 });
    drawGoodFooter(cx);
  }

  // ③ 扑克牌（带四象印）
  {
    const x = SAFE.left + (cardW + gap) * 2;
    const cx = x + cardW / 2;
    drawGoodBase(x, 0x6fb8ff, false);
    pill(scene, root, cx, top + 34, 128, 36, '扑克牌', { fill: 0x6fb8ff, fillAlpha: 0.18, border: 0x6fb8ff, borderAlpha: 0.75, color: '#b9e0ff', size: 26 });
    const card = createPokerCardVisual(scene, mkCard('heart', 15, 'A', 'qinglong'), cx, top + 138);
    card.setScale(0.54);
    root.add(card);
    txt(scene, root, cx, top + 240, '红桃 A', { size: 34, color: PAPER, strokeThickness: 4 });
    // 26px 单行预算 250：缩短为「得分」措辞以保持一行不溢出
    txt(scene, root, cx, top + 284, '青龙印 · 得分 +10', { size: 26, color: '#b9e0ff', bold: false, strokeThickness: 2 });
    drawGoodFooter(cx);
  }

  // ④ 天命回复
  {
    const x = SAFE.left + (cardW + gap) * 3;
    const cx = x + cardW / 2;
    drawGoodBase(x, 0xe07050, false);
    pill(scene, root, cx, top + 34, 140, 36, '天命回复', { fill: 0xe07050, fillAlpha: 0.2, border: 0xe07050, borderAlpha: 0.8, color: '#ffc0a8', size: 26 });
    const g = gfx(scene, root);
    g.fillStyle(0x5a1f18, 1);
    g.fillCircle(cx, top + 136, 56);
    g.lineStyle(3, GOLD, 0.95);
    g.strokeCircle(cx, top + 136, 56);
    g.fillStyle(0x2a0f0b, 1);
    g.fillCircle(cx, top + 136, 46);
    g.lineStyle(1.5, GOLD_DIM, 0.7);
    g.strokeCircle(cx, top + 136, 46);
    txt(scene, root, cx, top + 134, '命', { size: 54, color: '#ffe08a', strokeThickness: 4 });
    pill(scene, root, cx + 44, top + 178, 72, 38, '+10', {
      fill: GOLD, border: 0xffe9a8, color: '#2a1406', size: 26, textStrokeThickness: 0, textShadow: false,
    });
    txt(scene, root, cx, top + 240, '天命回复', { size: 34, color: PAPER, strokeThickness: 4 });
    txt(scene, root, cx, top + 284, '天命 +10', { size: 26, color: MUTED, bold: false, strokeThickness: 2 });
    drawGoodFooter(cx);
  }

  // 底部两条提示条
  const info = gfx(scene, root);
  roundRect(info, SAFE.left, 534, 520, 54, 12, 0x23140b, 0.94, LINE, 0.7, 1.6);
  addCoin(scene, root, 96, 561, 28);
  txt(scene, root, 118, 561, '利息：每 100 通宝 → 每节点 +10', { size: 26, color: '#ffe9b0', originX: 0, originY: 0.5, strokeThickness: 2 });

  roundRect(info, 602, 534, 520, 54, 12, 0x23140b, 0.94, LINE, 0.7, 1.6);
  txt(scene, root, 622, 561, '刷新逐次加价 · 点「详情」看完整技能', { size: 26, color: '#ffe9b0', originX: 0, originY: 0.5, strokeThickness: 2 });

  txt(scene, root, SAFE.cx, 608, '卡牌与牌型加成已降价，早买早享受', { size: 26, color: '#ffd98a', strokeThickness: 2 });
}

// ═══════════════════════════ 6. buci ═══════════════════════════

interface BuciSlotSpec {
  name: string;
  upper: Trigram;
  lower: Trigram;
  rarityLabel: '凡' | '良' | '珍' | '传';
  border: number;
  mark: string;
  type: string;
  desc: string;
  footer: string;
  stack?: boolean;
}

const BUCI_RARITY_FALLBACK = {
  common: { rarityLabel: '凡', border: 0x808080, mark: '#d0d0d0' },
  fine: { rarityLabel: '良', border: 0x1e90ff, mark: '#8fc6ff' },
  rare: { rarityLabel: '珍', border: 0x6a0dad, mark: '#c9a0f0' },
  legendary: { rarityLabel: '传', border: 0xd4a017, mark: '#ffd98a' },
} as const;

function buildBuci(scene: Phaser.Scene, root: Parent): void {
  txt(scene, root, SAFE.left, 84, '卜辞栏 · 3 格', { size: 32, color: HILITE, originX: 0, originY: 0.5, strokeThickness: 4 });

  // 稀有度图例
  txt(scene, root, 806, 84, '稀有度', { size: 26, color: MUTED, bold: false, originX: 1, originY: 0.5, strokeThickness: 2 });
  const rarities: Array<{ rarityLabel: string; border: number; mark: string }> = [
    BUCI_RARITY_FALLBACK.common, BUCI_RARITY_FALLBACK.fine, BUCI_RARITY_FALLBACK.rare, BUCI_RARITY_FALLBACK.legendary,
  ];
  rarities.forEach((r, i) => {
    const cx = 854 + i * 78;
    pill(scene, root, cx, 84, 68, 40, r.rarityLabel, {
      fill: r.border, fillAlpha: 0.2, border: r.border, borderAlpha: 0.95, color: r.mark, size: 26,
      textStrokeThickness: 2, radius: 10,
    });
  });

  const slots: BuciSlotSpec[] = [
    {
      name: '乾为天', upper: '乾', lower: '乾', ...BUCI_RARITY_FALLBACK.legendary,
      type: '主动 · 一次性', desc: '天命上限 +15，天命 +15', footer: '一次性 · 用后消耗', stack: true,
    },
    {
      name: '地天泰', upper: '坤', lower: '乾', ...BUCI_RARITY_FALLBACK.rare,
      type: '主动 · 一次性', desc: '随机招募一名未招募人杰入阵容', footer: '一次性 · 用后消耗',
    },
    {
      name: '水雷屯', upper: '坎', lower: '震', ...BUCI_RARITY_FALLBACK.common,
      type: '被动 · 触发即耗', desc: '下一次进入节点 +10 通宝', footer: '满足条件自动触发并消耗',
    },
  ];

  const slotW = 330;
  const slotGap = 28;
  const top = 118;
  const slotH = 392;
  const startX = SAFE.left + (SAFE.right - SAFE.left - (slotW * 3 + slotGap * 2)) / 2;

  slots.forEach((slot, i) => {
    const x = startX + i * (slotW + slotGap);
    const cx = x + slotW / 2;
    const g = gfx(scene, root);
    // 外发光 + 主体
    roundRect(g, x - 2, top - 2, slotW + 4, slotH + 4, 18, undefined, 1, slot.border, 0.3, 6);
    roundRect(g, x, top, slotW, slotH, 16, CARD_BG, 0.95, slot.border, 0.95, 2.6);
    roundRect(g, x + 5, top + 5, slotW - 10, slotH - 10, 13, slot.border, 0.05);

    // 稀有度 + 类型标签（26px）：左胶囊 [x+16,x+72]，右胶囊 [x+138,x+316]，水平 gap 66
    pill(scene, root, x + 44, top + 34, 56, 42, slot.rarityLabel, {
      fill: slot.border, fillAlpha: 0.25, border: slot.border, borderAlpha: 0.95, color: slot.mark, size: 26, radius: 10,
    });
    pill(scene, root, x + slotW - 103, top + 34, 178, 42, slot.type, {
      fill: 0x2a180d, border: LINE, borderAlpha: 0.75, color: '#ffe9b0', size: 26, radius: 10,
    });

    // 卦象图：宣纸底（深墨卦图在深色底上不可见，浅纸底才能看清六爻与卦象画）
    roundRect(g, cx - 72, top + 62, 144, 144, 14, 0xf0e6d2, 1, slot.border, 0.95, 2.5);
    addImage(scene, root, cx, top + 134, hexagramImageKey(slot.upper, slot.lower), 126);

    if (slot.stack) {
      // 26px：132×38 位于 cx+46 → [x+145,x+277]，top+173..top+211；名称自 top+220 起
      pill(scene, root, cx + 46, top + 192, 132, 38, '×2 堆叠', {
        fill: GOLD, border: 0x8a5a1c, color: '#2a1406', size: 26, textStrokeThickness: 0, textShadow: false,
      });
    }

    txt(scene, root, cx, top + 240, slot.name, { size: 36, color: PAPER, strokeThickness: 4 });
    txt(scene, root, cx, top + 268, slot.desc, {
      size: 26, color: '#e9d8b8', bold: false, originX: 0.5, originY: 0, wrap: 286, lineSpacing: 6, strokeThickness: 2,
    });

    // 底部分隔 + 消耗提示
    g.lineStyle(1, slot.border, 0.45);
    g.lineBetween(x + 24, top + 344, x + slotW - 24, top + 344);
    // 26px：top+352..top+380，卡底 top+392（gap 12）
    txt(scene, root, cx, top + 366, slot.footer, { size: 26, color: '#ffc98a', strokeThickness: 2 });
  });

  // 底部说明条
  const strip = gfx(scene, root);
  roundRect(strip, SAFE.left, 528, SAFE.right - SAFE.left, 88, 14, CARD_BG, 0.86, LINE, 0.65, 1.6);
  txt(scene, root, SAFE.cx, 572, '一次性：主动卦手动使用后消耗；被动卦满足条件自动触发并消耗。\n同卦可堆叠，不占新格。', {
    size: 26, color: '#f0e2c4', originX: 0.5, originY: 0.5, align: 'center', lineSpacing: 8, strokeThickness: 2,
  });
}

// ═══════════════════════════ 7. map ═══════════════════════════

interface MapNodeSpec {
  floor: string;
  icon: string;
  name: string;
  desc: string;
  boss?: boolean;
}

function buildMap(scene: Phaser.Scene, root: Parent): void {
  txt(scene, root, 70, 80, '征途节点', { size: 30, color: HILITE, originX: 0, originY: 0.5, strokeThickness: 4 });
  txt(scene, root, 600, 80, '每 9 层一位 Boss', { size: 26, color: '#ffd98a', originX: 1, originY: 0.5, strokeThickness: 2 });

  const nodes: MapNodeSpec[] = [
    { floor: '1 层', icon: 'node_normal', name: '战斗', desc: '普通敌人，稳定赚通宝' },
    { floor: '3 层', icon: 'node_elite', name: '精英', desc: '更强敌人，更多通宝' },
    { floor: '5 层', icon: 'node_shop', name: '黄金台', desc: '招募人杰、卜辞与卡牌' },
    { floor: '7 层', icon: 'node_event', name: '事件', desc: '四档奇遇，先看预览' },
    { floor: '9 层', icon: 'node_boss', name: 'Boss 战', desc: '每 9 层必遇，通关关键', boss: true },
  ];
  // 节点列左移（圆 260，文字 318）：26px 说明最长约 286px → 右缘 604，距事件卡（x=622）18px
  const centerX = 260;
  const firstY = 146;
  const spacing = 100;
  const lineG = gfx(scene, root);
  lineG.lineStyle(4, 0x7a5a30, 0.6);
  lineG.lineBetween(centerX, firstY, centerX, firstY + spacing * (nodes.length - 1));

  nodes.forEach((n, i) => {
    const cy = firstY + i * spacing;
    const r = n.boss ? 42 : 37;
    const g = gfx(scene, root);
    if (n.boss) {
      g.fillStyle(0xe0a050, 0.18);
      g.fillCircle(centerX, cy, r + 9);
    }
    // 宣纸底徽章：普通节点图标为深墨色，深色底上不可见；浅纸底对所有节点图标都清晰
    g.fillStyle(n.boss ? 0xf3e3c8 : 0xf0e6d2, 1);
    g.fillCircle(centerX, cy, r);
    g.lineStyle(n.boss ? 3.2 : 2.6, n.boss ? 0xd98a4a : 0xb89040, 0.98);
    g.strokeCircle(centerX, cy, r);
    g.lineStyle(1.2, n.boss ? 0xc07a40 : 0x8a6830, 0.7);
    g.strokeCircle(centerX, cy, r - 6);
    addImage(scene, root, centerX, cy, n.icon, n.boss ? 64 : 58);

    txt(scene, root, 198, cy, n.floor, { size: 26, color: '#b9a382', bold: false, originX: 1, originY: 0.5, strokeThickness: 2 });
    txt(scene, root, 318, cy - 14, n.name, { size: 30, color: n.boss ? '#ffb37a' : PAPER, originX: 0, originY: 0.5, strokeThickness: 4 });
    txt(scene, root, 318, cy + 19, n.desc, { size: 26, color: MUTED, bold: false, originX: 0, originY: 0.5, strokeThickness: 2 });
  });

  // 右：事件选择小卡
  const cardX = 622;
  const cardY = 62;
  const cardW = 500;
  const cardH = 400;
  const cardCx = cardX + cardW / 2;
  const g = gfx(scene, root);
  roundRect(g, cardX, cardY, cardW, cardH, 16, CARD_BG, 0.95, LINE, 0.85, 2);
  // 稀有度缎带
  g.fillStyle(0x2e1838, 0.96);
  g.fillRoundedRect(cardX + 2, cardY + 2, cardW - 4, 46, { tl: 14, tr: 14, bl: 0, br: 0 });
  g.lineStyle(1.5, 0xc07be0, 0.65);
  g.lineBetween(cardX + 20, cardY + 48, cardX + cardW - 20, cardY + 48);
  diamond(g, cardX + 64, cardY + 25, 6, 0xc07be0, 0.95);
  diamond(g, cardX + cardW - 64, cardY + 25, 6, 0xc07be0, 0.95);
  txt(scene, root, cardCx, cardY + 25, '凤毛麟角', { size: 26, color: '#e6bdf7', strokeThickness: 3 });

  txt(scene, root, cardCx, cardY + 78, '古刹奇遇', { size: 34, color: HILITE, strokeThickness: 4 });
  txt(scene, root, cardCx, cardY + 104, '一位老者递来锦囊，说里面藏着机缘，也藏着代价。', {
    size: 26, color: '#d9c39a', bold: false, originX: 0.5, originY: 0, wrap: 440, lineSpacing: 6, strokeThickness: 2,
  });

  // 选项 A（含收益预览）
  const optG = gfx(scene, root);
  const optionA = { x: cardX + 24, y: cardY + 186, w: cardW - 48, h: 84 };
  roundRect(optG, optionA.x, optionA.y, optionA.w, optionA.h, 12, 0x22140c, 0.94, LINE, 0.8, 1.6);
  txt(scene, root, optionA.x + 22, optionA.y + 22, '接受锦囊', { size: 27, color: '#ffe9b0', originX: 0, originY: 0.5, strokeThickness: 3 });
  pill(scene, root, optionA.x + 128, optionA.y + 62, 212, 34, '收益 · 通宝 +30', {
    fill: 0x1c3620, border: 0x62b86a, borderAlpha: 0.9, color: '#b7e4a1', size: 26, radius: 9, textStrokeThickness: 0, textShadow: false,
  });

  // 选项 B（收益 + 风险预览）
  const optionB = { x: cardX + 24, y: cardY + 280, w: cardW - 48, h: 84 };
  roundRect(optG, optionB.x, optionB.y, optionB.w, optionB.h, 12, 0x22140c, 0.94, LINE, 0.8, 1.6);
  txt(scene, root, optionB.x + 22, optionB.y + 22, '探入深处', { size: 27, color: '#ffe9b0', originX: 0, originY: 0.5, strokeThickness: 3 });
  pill(scene, root, optionB.x + 118, optionB.y + 62, 196, 34, '收益 · 获得卜辞', {
    fill: 0x1c3620, border: 0x62b86a, borderAlpha: 0.9, color: '#b7e4a1', size: 26, radius: 9, textStrokeThickness: 0, textShadow: false,
  });
  pill(scene, root, optionB.x + 322, optionB.y + 62, 180, 34, '风险 · 天命 -10', {
    fill: 0x401d10, border: 0xd98a4a, borderAlpha: 0.9, color: '#ffc08a', size: 26, radius: 9, textStrokeThickness: 0, textShadow: false,
  });

  // 稀有度图例
  txt(scene, root, cardX, 481, '事件四档稀有度', { size: 26, color: '#e8b858', originX: 0, originY: 0.5, strokeThickness: 2 });
  const rarityChips: Array<{ label: string; border: number; fill: number; color: string }> = [
    { label: '旷古罕见', border: 0xff6b4a, fill: 0x4a1710, color: '#ffb37a' },
    { label: '凤毛麟角', border: 0xc07be0, fill: 0x2c1738, color: '#e6bdf7' },
    { label: '可遇难求', border: 0x5aa2e0, fill: 0x13263a, color: '#9fcdf5' },
    { label: '稀松平常', border: 0x9aa0a6, fill: 0x222222, color: '#cfd3d6' },
  ];
  rarityChips.forEach((rc, i) => {
    pill(scene, root, cardX + 59.5 + i * 127, 523, 119, 40, rc.label, {
      fill: rc.fill, border: rc.border, borderAlpha: 0.95, color: rc.color, size: 26, radius: 10,
      textStrokeThickness: 0, textShadow: false,
    });
  });

  // 满天命提示条
  const noteG = gfx(scene, root);
  roundRect(noteG, cardX, 554, cardW, 56, 12, 0x2a1a0e, 0.94, LINE, 0.8, 1.6);
  txt(scene, root, cardCx, 582, '天命已满 · 不刷纯回血事件', { size: 26, color: '#ffd98a', strokeThickness: 2 });
}

// ═══════════════════════════ 8. controls ═══════════════════════════

function buildControls(scene: Phaser.Scene, root: Parent): void {
  // ── 左：手牌与选中 ──
  txt(scene, root, 70, 82, '手牌操作', { size: 30, color: HILITE, originX: 0, originY: 0.5, strokeThickness: 4 });
  txt(scene, root, 646, 82, '点击或拖拽选牌', { size: 26, color: MUTED, bold: false, originX: 1, originY: 0.5, strokeThickness: 2 });

  const hand: Array<{ card: Card; x: number; selected: boolean }> = [
    { card: mkCard('spade', 8), x: 138, selected: true },
    { card: mkCard('heart', 8), x: 232, selected: true },
    { card: mkCard('club', 9), x: 326, selected: false },
    { card: mkCard('diamond', 13, 'K'), x: 420, selected: false },
  ];
  const scale = 0.5;
  const selG = gfx(scene, root);
  hand.forEach((h) => {
    const y = h.selected ? 170 : 196;
    if (h.selected) {
      const x = h.x - CARD_W * scale / 2;
      const top = y - 252 * scale / 2;
      const w = CARD_W * scale;
      const hgt = 252 * scale;
      selG.lineStyle(9, 0xffd166, 0.2);
      selG.strokeRoundedRect(x - 5, top - 5, w + 10, hgt + 10, 11);
      selG.lineStyle(3, 0xffd166, 0.95);
      selG.strokeRoundedRect(x - 4, top - 4, w + 8, hgt + 8, 10);
    }
    const obj = createPokerCardVisual(scene, h.card, h.x, y);
    obj.setScale(scale);
    root.add(obj);
  });
  // 选中卡片上浮后的连接箭头
  const hintG = gfx(scene, root);
  hintG.lineStyle(2.5, 0xffd166, 0.85);
  hintG.lineBetween(185, 238, 185, 256);
  hintG.lineBetween(182, 238, 188, 238);

  pill(scene, root, 284, 290, 428, 42, '已选 2 张 · 对子 8 · 预计 19 伤害', {
    fill: 0x2c1b0e, border: GOLD, borderAlpha: 0.85, color: '#ffe9b0', size: 26, radius: 21,
  });

  // ── 右：战斗按钮 ──
  const panel = gfx(scene, root);
  roundRect(panel, 670, SAFE.top, 452, 236, 16, CARD_BG, 0.88, LINE, 0.7, 1.6);
  txt(scene, root, 690, 86, '战斗按钮', { size: 26, color: '#e8b858', originX: 0, originY: 0.5, strokeThickness: 2 });

  roundRect(panel, 690, 104, 176, 62, 12, 0xa86a24, 1, 0xf0d488, 0.95, 2.5);
  txt(scene, root, 778, 135, '出牌', { size: 32, color: '#fff3d0', strokeThickness: 3 });
  txt(scene, root, 884, 135, '打出选中的牌', { size: 26, color: '#f0e2c4', originX: 0, originY: 0.5, strokeThickness: 2 });

  const smallButtons: Array<{ label: string; cx: number; caption: string }> = [
    { label: '不出', cx: 756, caption: '让出牌权' },
    { label: '提示', cx: 900, caption: '自动选牌' },
    { label: '牌型', cx: 1044, caption: '系数说明' },
  ];
  smallButtons.forEach((b) => {
    roundRect(panel, b.cx - 66, 184, 132, 54, 10, 0x2c1b10, 1, 0x9a7a45, 0.85, 1.8);
    txt(scene, root, b.cx, 211, b.label, { size: 27, color: '#ffe9b0', strokeThickness: 3 });
    txt(scene, root, b.cx, 258, b.caption, { size: 26, color: MUTED, bold: false, strokeThickness: 2 });
  });

  // ── 分隔 ──
  const divG = gfx(scene, root);
  hLine(divG, 70, 1120, 330);

  // ── 下：设置 ──
  const gearG = gfx(scene, root);
  gearG.fillStyle(0x2c1b10, 1);
  gearG.fillCircle(112, 402, 38);
  gearG.lineStyle(2.5, 0xb89040, 0.95);
  gearG.strokeCircle(112, 402, 38);
  gearG.lineStyle(1, 0x6a4a2a, 0.8);
  gearG.strokeCircle(112, 402, 30);
  txt(scene, root, 112, 400, '⚙', { size: 44, color: '#ffe9b0', strokeThickness: 2 });
  txt(scene, root, 168, 388, '设置', { size: 34, color: HILITE, originX: 0, originY: 0.5, strokeThickness: 4 });
  txt(scene, root, 168, 424, '右上角齿轮', { size: 26, color: MUTED, bold: false, originX: 0, originY: 0.5, strokeThickness: 2 });

  // 动画速度分段控件
  txt(scene, root, 346, 370, '动画速度', { size: 26, color: '#e8b858', originX: 0, originY: 0.5, strokeThickness: 3 });
  const speeds = ['1×', '1.5×', '2×', '3×'];
  const activeSpeed = 1;
  speeds.forEach((label, i) => {
    const cx = 394 + i * 106;
    const active = i === activeSpeed;
    pill(scene, root, cx, 422, 96, 56, label, {
      fill: active ? GOLD : 0x20130b, border: active ? 0xffe9a8 : 0x7a5a30, borderAlpha: 0.95,
      color: active ? '#2a1406' : '#d9c39a', size: 27,
      textStrokeThickness: active ? 0 : 2, textShadow: !active, radius: 12,
    });
  });
  txt(scene, root, 346, 472, '默认 1.5×，可在设置中切换', { size: 26, color: MUTED, bold: false, originX: 0, originY: 0.5, strokeThickness: 2 });

  // 音量滑块示意
  txt(scene, root, 800, 370, '音量', { size: 26, color: '#e8b858', originX: 0, originY: 0.5, strokeThickness: 3 });
  const sliders: Array<{ label: string; y: number; value: number }> = [
    { label: '音乐', y: 414, value: 0.65 },
    { label: '音效', y: 456, value: 0.82 },
  ];
  const sliderG = gfx(scene, root);
  sliders.forEach((s) => {
    txt(scene, root, 800, s.y, s.label, { size: 26, color: '#f0e2c4', bold: false, originX: 0, originY: 0.5, strokeThickness: 2 });
    const trackX = 862;
    const trackW = 244;
    roundRect(sliderG, trackX, s.y - 5, trackW, 10, 5, 0x3a2415, 1);
    roundRect(sliderG, trackX, s.y - 5, trackW * s.value, 10, 5, 0xd9a441, 1);
    sliderG.fillStyle(0xffe9b0, 1);
    sliderG.fillCircle(trackX + trackW * s.value, s.y, 13);
    sliderG.lineStyle(2, 0x8a5a1c, 0.95);
    sliderG.strokeCircle(trackX + trackW * s.value, s.y, 13);
  });
  // 下移至 492（478..506），与第二条滑块（底 470）gap 8、与底部提示条（顶 534）gap 28
  txt(scene, root, 800, 492, '音乐与音效音量', { size: 26, color: MUTED, bold: false, originX: 0, originY: 0.5, strokeThickness: 2 });

  // 底部提示条
  const strip = gfx(scene, root);
  roundRect(strip, SAFE.left, 534, SAFE.right - SAFE.left, 56, 12, 0x2a1a0e, 0.94, LINE, 0.8, 1.6);
  txt(scene, root, SAFE.cx, 562, '曲面屏安全边距已适配 · 设置入口在界面右上角', { size: 26, color: '#ffd98a', strokeThickness: 2 });
}

// ═══════════════════════════ 入口 ═══════════════════════════

/**
 * 创建一个主题插图（返回的容器尺寸基准为 1190×686，调用方负责定位与缩放）。
 * 每次只构建当前页的插图；翻页销毁 pageContainer 时一并销毁。
 */
export function createTutorialIllustration(
  scene: Phaser.Scene,
  type: TutorialIllustration,
): Phaser.GameObjects.Container {
  const root = scene.add.container(0, 0);
  drawPanel(scene, root);
  switch (type) {
    case 'modes': buildModes(scene, root); break;
    case 'patterns': buildPatterns(scene, root); break;
    case 'damage': buildDamage(scene, root); break;
    case 'characters': buildCharacters(scene, root); break;
    case 'shop': buildShop(scene, root); break;
    case 'buci': buildBuci(scene, root); break;
    case 'map': buildMap(scene, root); break;
    case 'controls': buildControls(scene, root); break;
  }
  return root;
}
