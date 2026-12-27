/**
 * 黄金台商品详情弹窗（ShopScene 专用）。
 *
 * 设计要点（issue #5 商店系统重新设计）：
 * - 点按商品卡面或「详情 / 技能详情」按钮打开；不再依赖长按。
 * - 米白纸底面板（宽 820，高度随内容自适应，上限 900），遮罩 + panelZone 防穿透。
 * - 人物：头像 + 小传 + 全部可见技能（技能名 + 完整描述，wrappedText ≥27px，行距放大）。
 *   卜辞：卦象图 + 上下卦 + 稀有度/类型标签（牌型加成/战斗增益）+ 完整效果。
 *   扑克牌：真实卡面 + 牌面/点数/分数 + 四象印说明。
 *   天命回复：当前天命 / 缺口 / 上限说明。
 * - 页脚固定展示售价（负价显示「招募即返 +N 通宝」）、余额与按商品类型命名的动作按钮
 *   （立即招募 / 立即请卦 / 立即购牌 / 立即回复）；不可购时按钮灰显并写明原因
 *   （与 `shopPurchaseBlockReason` 共用同一判定，可购时点击直接走场景的 buy 并关闭弹窗）。
 * - 正文超出视口时启用滚动区域（滚轮 + 拖拽 + 滚动条），底部未到底时纸色渐隐提示，
 *   滚到底渐隐消失以保证末行完整可读；折行后行首标点回并到上一行。关闭按钮触控区 72×72。
 */
import Phaser from 'phaser';
import { PLAYER_CHARACTERS } from '../../models/Character';
import type { PlayerCharacterId } from '../../models/Character';
import {
  BUCI_RARITY_META,
  hexagramImageKey,
  type BuCiCard,
  type BuCiRarity,
  type RunState,
} from '../../models/RunState';
import type { Card } from '../../models/Card';
import type { ShopBlockReason, ShopItem } from '../../models/Shop';
import { isBattleBuffBuci, isPatternBoostBuci, shopPurchaseBlockReason } from '../../models/Shop';
import {
  SEAL_DESCRIPTIONS,
  SEAL_IMAGE_KEYS,
  SEAL_LABELS,
  SEAL_SOURCE_SIZE,
} from '../../models/FourSeal';
import { UIFactory } from '../../utils/UIFactory';
import { createPokerCardVisual } from '../../utils/CardVisual';
import { GameAudioManager } from '../../utils/GameAudioManager';
import {
  SHOP_REBATE_COLOR_ON_PAPER,
  SHOP_STATUS_COLOR_ON_PAPER,
  punctuationSafeWrapWidth,
  reflowLineStartPunctuation,
  shopDetailActionLabel,
  shopFooterStatus,
  shopPriceView,
} from '../../utils/shopPresentation';
import {
  AVATAR_SOURCE_SIZE,
  DEPTH_OVERLAY,
  FONT_FAMILY,
} from '../../constants/Layout';

/** 不可购原因 → 按钮 / 提示文案（ShopScene 的 toast 也复用；定义收敛在 utils/shopPresentation） */
export { SHOP_BLOCK_REASON_LABEL } from '../../utils/shopPresentation';

export interface ShopDetailModalOptions {
  item: ShopItem;
  bought: boolean;
  run: RunState;
  /** 点击主按钮（立即招募 / 立即请卦 / 立即购牌 / 立即回复）：由场景执行 buy（内部会关闭弹窗并重建界面） */
  onBuy: () => void;
  /** 弹窗已销毁后回调（场景把引用置空） */
  onClose: () => void;
}

const PANEL_W = 820;
const PAD_X = 44;
const CONTENT_W = PANEL_W - PAD_X * 2; // 732
/** 标题中心 py+44（42px 文本约高 55 → 底 ~py+71.5）；标签行中心 py+101（高 42 → [80,122]） */
const HEADER_H = 148;
const FOOTER_H = 122;
/** 正文末行与页脚分隔线之间的留白 */
const FOOTER_GAP = 22;
const MIN_PANEL_H = 440;
const MAX_PANEL_H = 900;
const FOOTER_DIVIDER_FROM_BOTTOM = 116;
const BUY_BTN_W = 300;
const BUY_BTN_H = 76;
const SCROLL_HINT_H = 40;
/** 正文视口上下端的纸色渐隐高度（仅在仍有内容可滚时显示） */
const SCROLL_FADE_H = 46;
const SCROLL_FADE_STRIPS = 12;
/** 正文视口左右边界相对面板左缘的偏移（蒙版范围 px+PAD_X-14 起，宽 CONTENT_W+28） */
const VIEW_MASK_INSET = 14;

/** 米白纸底（0xf5f0e5）上使用的稀有度文字色（加深保证对比度） */
const RARITY_MARK_ON_PAPER: Record<BuCiRarity, string> = {
  common: '#6a6a6a',
  fine: '#1e6ab8',
  rare: '#7a3aa8',
  legendary: '#a8761a',
};

const SUIT_NAMES: Record<string, string> = {
  spade: '黑桃', heart: '红桃', club: '梅花', diamond: '方片',
};

const SUIT_SYMBOLS: Record<string, string> = {
  spade: '♠', heart: '♥', club: '♣', diamond: '♦',
};

interface TagSpec {
  label: string;
  bg: number;
  border: number;
  color: string;
}

export class ShopDetailModal {
  private readonly scene: Phaser.Scene;
  private readonly opts: ShopDetailModalOptions;

  private container: Phaser.GameObjects.Container | null = null;
  private body: Phaser.GameObjects.Container | null = null;
  private maskShape: Phaser.GameObjects.Graphics | null = null;
  private scrollThumb: Phaser.GameObjects.Graphics | null = null;
  private scrollFade: Phaser.GameObjects.Graphics | null = null;
  private scrollHint: Phaser.GameObjects.Text | null = null;

  private bodyTop = 0;
  private scrollViewH = 0;
  private contentH = 0;
  private scrollMax = 0;
  private scrollOffset = 0;
  private scrollBarX = 0;
  private scrollBarY = 0;

  private dragging = false;
  private dragLastY = 0;
  private destroyed = false;

  constructor(scene: Phaser.Scene, opts: ShopDetailModalOptions) {
    this.scene = scene;
    this.opts = opts;
    this.build();
  }

  /** 弹窗是否仍处于打开状态 */
  isOpen(): boolean {
    return !this.destroyed;
  }

  /** 销毁弹窗并移除所有场景级输入监听（幂等） */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.endDrag();
    this.scene.input.off('wheel', this.onWheel);
    this.scene.input.keyboard?.off('keydown-ESC', this.onEsc);
    this.body?.clearMask(true);
    this.maskShape?.destroy();
    this.maskShape = null;
    this.body = null;
    this.scrollThumb = null;
    this.scrollFade = null;
    this.scrollHint = null;
    this.container?.destroy();
    this.container = null;
  }

  // ── 构建 ──

  private build(): void {
    const { width, height } = this.scene.scale;
    const px = (width - PANEL_W) / 2;
    const left = px + PAD_X;
    const { item, bought, run } = this.opts;
    const blockReason: ShopBlockReason | null = bought ? null : shopPurchaseBlockReason(run, item);

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY + 15);
    this.container = container;

    // 1) 先构建正文（量算内容高度 → 决定面板高度）
    const body = this.scene.add.container(0, 0);
    this.body = body;
    const contentH = this.buildBody(body, item, run, left);
    this.contentH = contentH;

    const maxH = Math.min(MAX_PANEL_H, height - 48);
    const panelH = Math.max(MIN_PANEL_H, Math.min(maxH, HEADER_H + contentH + FOOTER_GAP + FOOTER_H));
    const py = (height - panelH) / 2;
    const footerDividerY = py + panelH - FOOTER_DIVIDER_FROM_BOTTOM;

    // 2) 遮罩 + 面板 + 拦截层（面板本身可交互，吞掉面板内点击防止穿透关闭）
    container.add(UIFactory.modalOverlay(this.scene, width, height, () => this.close()));
    container.add(UIFactory.modalPanel(this.scene, px, py, PANEL_W, panelH, 16));
    container.add(
      this.scene.add.zone(px + PANEL_W / 2, py + panelH / 2, PANEL_W, panelH).setInteractive()
    );

    // 3) 标题 + 标签行 + 标题分隔线：
    //    标题中心 py+44（42px 文本高度约 55 → 占 [16.5, 71.5]）
    //    标签行中心 py+101（高 42 → 占 [80, 122]，与标题 gap ≥ 8.5）
    //    标题分隔线 py+HEADER_H-12 = py+136（与标签 gap 14）
    //    水平：最宽标题 9 字 ×42 ≈ 378，居中于 px+410 → 右缘 ≤ px+599；
    //    最宽标签行 3 枚合计 ≤ 590，居中 → 右缘 ≤ px+705；关闭热区 x ∈ [px+738, px+810]，无交集。
    container.add(
      this.scene.add.text(width / 2, py + 44, this.titleText(item), {
        fontSize: '42px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
        color: '#2a1008', stroke: '#fff8ec', strokeThickness: 3,
      }).setOrigin(0.5)
    );
    this.buildTagRow(container, item, width / 2, py + 101);
    const headerDivider = this.scene.add.graphics();
    headerDivider.lineStyle(1.5, 0xc8b68c, 0.85);
    headerDivider.lineBetween(px + PAD_X, py + HEADER_H - 12, px + PANEL_W - PAD_X, py + HEADER_H - 12);
    container.add(headerDivider);

    // 4) 正文视口（可滚动时预留底部提示条高度）
    const baseViewH = panelH - HEADER_H - FOOTER_H;
    const scrollable = contentH > baseViewH;
    const viewH = scrollable ? baseViewH - SCROLL_HINT_H : baseViewH;
    this.bodyTop = py + HEADER_H;
    this.scrollViewH = viewH;
    this.scrollMax = Math.max(0, contentH - viewH);
    body.y = this.bodyTop;
    container.add(body);

    // 蒙版：仅正文视口可见（正文滚动时由 container.y 偏移，蒙版固定在视口）
    const maskShape = this.scene.add.graphics();
    maskShape.fillStyle(0xffffff, 1);
    maskShape.fillRect(px + PAD_X - VIEW_MASK_INSET, this.bodyTop - 4, CONTENT_W + VIEW_MASK_INSET * 2, viewH + 8);
    maskShape.setVisible(false);
    this.maskShape = maskShape;
    body.setMask(maskShape.createGeometryMask());

    if (scrollable) {
      // 纸色渐隐层（覆盖在正文之上、提示/滚动条/页脚之下；随滚动位置在 applyScroll 中重绘）
      // 视口：y ∈ [bodyTop-4, bodyTop+viewH+4]；提示条中心 footerDividerY-23（26px 文本高约 34 → 占
      // [dividerY-40, dividerY-6]），视口底 = dividerY-46 → 与提示 gap 6，提示与分隔线 gap 6。
      this.scrollFade = this.scene.add.graphics();
      container.add(this.scrollFade);
      // 可滚动提示（位于视口下方、页脚分隔线上方，不与正文/页脚重叠）
      this.scrollHint = this.scene.add.text(
        px + PANEL_W - PAD_X, footerDividerY - 23, '↕ 滚轮 / 拖动查看全部', {
          fontSize: '26px', fontFamily: FONT_FAMILY, color: '#6a5438',
        },
      ).setOrigin(1, 0.5);
      container.add(this.scrollHint);
      // 滚动条：轨道 10px 暖棕，滑块 10px 金色 + 高光内芯
      this.scrollBarX = px + PANEL_W - 26;
      this.scrollBarY = this.bodyTop + 6;
      this.scrollThumb = this.scene.add.graphics();
      container.add(this.scrollThumb);
      // 拖拽区：只覆盖正文视口（不与页脚按钮、关闭按钮重叠）
      const dragZone = this.scene.add
        .zone(px + PANEL_W / 2, this.bodyTop + viewH / 2, PANEL_W - 24, viewH)
        .setInteractive({ cursor: 'grab' });
      dragZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.beginDrag(pointer));
      container.add(dragZone);
    }

    // 5) 页脚：分隔线 + 售价 / 余额 / 动作按钮（btnCy = py+panelH-62，按钮 y ∈ [btnCy-38, btnCy+38]）
    const footerLine = this.scene.add.graphics();
    footerLine.lineStyle(1.5, 0xc8b68c, 0.85);
    footerLine.lineBetween(px + PAD_X, footerDividerY, px + PANEL_W - PAD_X, footerDividerY);
    container.add(footerLine);
    this.buildFooter(container, item, run, bought, blockReason, px, py, panelH);

    // 6) 关闭按钮（右上，72×72 触控区）
    const closeX = px + PANEL_W - 46;
    const closeY = py + 46;
    const closeText = this.scene.add.text(closeX, closeY, '✕', {
      fontSize: '40px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#7a5a3a',
    }).setOrigin(0.5);
    container.add(closeText);
    const closeZone = this.scene.add.zone(closeX, closeY, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#7a5a3a'));
    closeZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.close();
    });
    container.add(closeZone);

    // 7) 场景级输入监听：滚轮滚动 + ESC 关闭
    this.scene.input.on('wheel', this.onWheel);
    this.scene.input.keyboard?.on('keydown-ESC', this.onEsc);

    this.applyScroll();
  }

  private close(): void {
    if (this.destroyed) return;
    this.destroy();
    this.opts.onClose();
  }

  // ── 标题与标签 ──

  private titleText(item: ShopItem): string {
    switch (item.kind) {
      case 'character':
        return `招募 · ${PLAYER_CHARACTERS[item.characterId].name}`;
      case 'buci':
        return `卜辞 · ${item.buci.name}`;
      case 'card':
        return `扑克牌 · ${this.cardGlyph(item.card)}`;
      case 'heal':
        return '天命回复';
    }
  }

  private buildTagRow(container: Phaser.GameObjects.Container, item: ShopItem, cx: number, y: number): void {
    const tags: TagSpec[] = [];
    switch (item.kind) {
      case 'character': {
        const tier = this.characterTierTag(item.price);
        const visibleCount = PLAYER_CHARACTERS[item.characterId].abilities.filter((a) => !a.hidden).length;
        tags.push(tier);
        tags.push({ label: `技能 ${visibleCount} 项`, bg: 0xefe6d2, border: 0xb09a70, color: '#5a4630' });
        break;
      }
      case 'buci': {
        const rarity = BUCI_RARITY_META[item.buci.rarity];
        tags.push({ label: `【${rarity.label}】稀有`, bg: 0xefe6d2, border: rarity.border, color: RARITY_MARK_ON_PAPER[item.buci.rarity] });
        tags.push({
          label: item.buci.type === 'active' ? '主动 · 使用消耗' : '被动 · 触发消耗',
          bg: 0xefe6d2, border: 0xb09a70, color: '#5a4630',
        });
        if (isPatternBoostBuci(item.buci)) {
          tags.push({ label: '牌型加成', bg: 0xb53c1c, border: 0x7a1e08, color: '#fff2cc' });
        } else if (isBattleBuffBuci(item.buci)) {
          tags.push({ label: '战斗增益', bg: 0xf3ddb4, border: 0xb0702a, color: '#6a3a0a' });
        }
        break;
      }
      case 'card': {
        tags.push({ label: '扑克牌', bg: 0xefe6d2, border: 0xb09a70, color: '#5a4630' });
        if (item.card.seal) {
          tags.push({ label: `带印 · ${SEAL_LABELS[item.card.seal]}`, bg: 0xf3ddb4, border: 0xc8902a, color: '#6a3a0a' });
        } else {
          tags.push({ label: '普通牌', bg: 0xefe6d2, border: 0xb09a70, color: '#6a5a44' });
        }
        break;
      }
      case 'heal':
        tags.push({ label: '天命回复', bg: 0xf2d6d0, border: 0xb03a2a, color: '#7a1a10' });
        tags.push({ label: '不超过上限', bg: 0xefe6d2, border: 0xb09a70, color: '#5a4630' });
        break;
    }

    const gap = 14;
    const h = 42;
    const texts = tags.map((tag) =>
      this.scene.add.text(0, 0, tag.label, {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: tag.color,
      }).setOrigin(0.5)
    );
    const widths = texts.map((t) => Math.ceil(t.width) + 36);
    const total = widths.reduce((a, b) => a + b, 0) + gap * (tags.length - 1);
    let x = cx - total / 2;
    tags.forEach((tag, i) => {
      const w = widths[i]!;
      const g = this.scene.add.graphics();
      g.fillStyle(tag.bg, 1);
      g.fillRoundedRect(x, y - h / 2, w, h, h / 2);
      g.lineStyle(1.5, tag.border, 0.95);
      g.strokeRoundedRect(x, y - h / 2, w, h, h / 2);
      container.add(g);
      const t = texts[i]!;
      t.setPosition(x + w / 2, y);
      container.add(t);
      x += w + gap;
    });
  }

  private characterTierTag(price: number): TagSpec {
    if (price < 0) return { label: '奇 · 招募即返', bg: 0xe2efd2, border: 0x4a8a3a, color: '#1e5a24' };
    if (price <= 45) return { label: '良 · 人杰', bg: 0xd8e9f8, border: 0x3f8fd6, color: '#164a78' };
    if (price <= 75) return { label: '珍 · 人杰', bg: 0xe9dcf5, border: 0x8a4fd8, color: '#4a2078' };
    return { label: '传 · 人杰', bg: 0xf3e2b8, border: 0xd4a017, color: '#7a4a0a' };
  }

  // ── 正文（返回内容总高度） ──

  private buildBody(
    body: Phaser.GameObjects.Container,
    item: ShopItem,
    run: RunState,
    left: number,
  ): number {
    let y = 6;
    switch (item.kind) {
      case 'character':
        y = this.buildCharacterBody(body, item.characterId, left, y);
        break;
      case 'buci':
        y = this.buildBuciBody(body, item.buci, left, y);
        break;
      case 'card':
        y = this.buildCardBody(body, item.card, left, y);
        break;
      case 'heal':
        y = this.buildHealBody(body, item.amount, run, left, y);
        break;
    }
    return y + 10;
  }

  private buildCharacterBody(
    body: Phaser.GameObjects.Container,
    characterId: PlayerCharacterId,
    left: number,
    y: number,
  ): number {
    const char = PLAYER_CHARACTERS[characterId];
    const avatarSize = 184;
    const frame = this.scene.add.graphics();
    frame.fillStyle(0x2a1508, 1);
    frame.fillRoundedRect(left, y, avatarSize, avatarSize, 14);
    frame.lineStyle(2, 0xc8a050, 0.85);
    frame.strokeRoundedRect(left, y, avatarSize, avatarSize, 14);
    body.add(frame);
    const img = this.scene.add.image(left + avatarSize / 2, y + avatarSize / 2, `char_${characterId}`);
    img.setScale(avatarSize / AVATAR_SOURCE_SIZE);
    body.add(img);

    const infoX = left + avatarSize + 28;
    const infoW = CONTENT_W - avatarSize - 28;
    let iy = y;
    body.add(this.scene.add.text(infoX, iy, char.name, {
      fontSize: '46px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: '#2a1008', stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0, 0));
    iy += 66;
    body.add(this.scene.add.text(infoX, iy, `${char.dynasty} · 人物小传`, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#8a5a1a',
    }).setOrigin(0, 0));
    iy += 44;
    const bio = this.wrapCjk(char.bio, infoX, iy, {
      fontSize: '27px', fontFamily: FONT_FAMILY, color: '#4a3a22', lineSpacing: 8,
    }, infoW);
    body.add(bio);
    iy += bio.height;

    y = Math.max(y + avatarSize, iy) + 22;
    y = this.addBodyDivider(body, left, y);
    y += 14;

    body.add(this.scene.add.text(left, y, '技 能', {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#8a4a10',
    }).setOrigin(0, 0));
    y += 48;

    const visible = char.abilities.filter((a) => !a.hidden);
    if (visible.length === 0) {
      body.add(this.scene.add.text(left + 24, y, '无特殊技能', {
        fontSize: '27px', fontFamily: FONT_FAMILY, color: '#6a5a44',
      }).setOrigin(0, 0));
      y += 42;
    }
    for (const ability of visible) {
      body.add(this.scene.add.text(left + 24, y, `◆ ${ability.name}`, {
        fontSize: '31px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a1c08',
      }).setOrigin(0, 0));
      y += 44;
      const desc = this.wrapCjk(ability.description, left + 24, y, {
        fontSize: '27px', fontFamily: FONT_FAMILY, color: '#4a3a22', lineSpacing: 8,
      }, CONTENT_W - 24);
      body.add(desc);
      y += desc.height + 16;
    }

    y += 4;
    const note = this.wrapCjk(
      '招募后加入阵容（上限 10 人），技能将在后续战斗中生效。',
      left, y,
      { fontSize: '26px', fontFamily: FONT_FAMILY, color: '#7a6a50', lineSpacing: 6 },
      CONTENT_W,
    );
    body.add(note);
    y += note.height;
    return y;
  }

  private buildBuciBody(
    body: Phaser.GameObjects.Container,
    card: BuCiCard,
    left: number,
    y: number,
  ): number {
    const rarity = BUCI_RARITY_META[card.rarity];
    const markOnPaper = RARITY_MARK_ON_PAPER[card.rarity];
    const panelW = 230;
    const panelH = 224;
    const panel = this.scene.add.graphics();
    panel.fillStyle(0xfbf6ea, 1);
    panel.fillRoundedRect(left, y, panelW, panelH, 14);
    panel.lineStyle(card.rarity === 'legendary' ? 3 : 1.8, rarity.border, 1);
    panel.strokeRoundedRect(left, y, panelW, panelH, 14);
    body.add(panel);
    body.add(this.scene.add.text(left + panelW / 2, y + 30, `上${card.upper}下${card.lower}`, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#5a3018',
    }).setOrigin(0.5));
    const hex = this.scene.add.image(left + panelW / 2, y + 138, hexagramImageKey(card.upper, card.lower));
    hex.setScale(132 / hex.width);
    body.add(hex);

    const infoX = left + panelW + 30;
    const infoW = CONTENT_W - panelW - 30;
    let iy = y;
    body.add(this.scene.add.text(infoX, iy, card.name, {
      fontSize: '48px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: '#2a1008', stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0, 0));
    iy += 70;
    body.add(this.scene.add.text(
      infoX, iy,
      `【${rarity.label}】${card.type === 'active' ? '主动 · 使用消耗' : '被动 · 触发消耗'}`,
      { fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: markOnPaper },
    ).setOrigin(0, 0));
    iy += 46;

    // 醒目标签：牌型加成 / 战斗增益
    const tagLabels: TagSpec[] = [];
    if (isPatternBoostBuci(card)) {
      tagLabels.push({ label: '牌型加成', bg: 0xb53c1c, border: 0x7a1e08, color: '#fff2cc' });
    } else if (isBattleBuffBuci(card)) {
      tagLabels.push({ label: '战斗增益', bg: 0xf3ddb4, border: 0xb0702a, color: '#6a3a0a' });
    }
    if (tagLabels.length > 0) {
      let tagX = infoX;
      for (const tag of tagLabels) {
        const t = this.scene.add.text(0, 0, tag.label, {
          fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: tag.color,
        }).setOrigin(0.5);
        const w = Math.ceil(t.width) + 36;
        const h = 42;
        const g = this.scene.add.graphics();
        g.fillStyle(tag.bg, 1);
        g.fillRoundedRect(tagX, iy, w, h, h / 2);
        g.lineStyle(1.5, tag.border, 0.95);
        g.strokeRoundedRect(tagX, iy, w, h, h / 2);
        body.add(g);
        t.setPosition(tagX + w / 2, iy + h / 2);
        body.add(t);
        tagX += w + 12;
      }
      iy += 54;
    }

    const usage = card.type === 'active'
      ? '主动卦：在黄金台或战斗中手动使用，使用后消耗 1 张。'
      : '被动卦：满足触发条件时自动生效，触发后消耗 1 张。';
    const usageText = this.wrapCjk(usage, infoX, iy, {
      fontSize: '26px', fontFamily: FONT_FAMILY, color: '#6a5a44', lineSpacing: 6,
    }, infoW);
    body.add(usageText);
    iy += usageText.height;

    y = Math.max(y + panelH, iy) + 22;
    y = this.addBodyDivider(body, left, y);
    y += 14;

    body.add(this.scene.add.text(left, y, '效 果', {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#8a4a10',
    }).setOrigin(0, 0));
    y += 48;
    const effect = this.wrapCjk(card.desc, left + 4, y, {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2410', lineSpacing: 10,
    }, CONTENT_W - 8);
    body.add(effect);
    y += effect.height + 18;

    const note = this.wrapCjk(
      '请卦后进入卜辞栏（同卦可堆叠，最多 3 格）；可在卜辞栏使用或出售（出售返还售价一半）。',
      left, y,
      { fontSize: '26px', fontFamily: FONT_FAMILY, color: '#7a6a50', lineSpacing: 6 },
      CONTENT_W,
    );
    body.add(note);
    y += note.height;
    return y;
  }

  private buildCardBody(
    body: Phaser.GameObjects.Container,
    card: Card,
    left: number,
    y: number,
  ): number {
    const visual = createPokerCardVisual(this.scene, card, left + 140, y + 192);
    visual.setScale(1.5); // 180×252 → 270×378
    body.add(visual);

    const infoX = left + 300;
    const infoW = CONTENT_W - 300;
    let iy = y + 6;
    const suitName = card.suit ? (SUIT_NAMES[card.suit] ?? '') : (card.rank >= 30 ? '龙' : '虎');
    const isRed = card.suit === 'heart' || card.suit === 'diamond';
    const headline = card.suit ? `${this.cardGlyph(card)} · ${suitName}` : `${this.cardGlyph(card)}（王炸）`;
    body.add(this.scene.add.text(infoX, iy, headline, {
      fontSize: '48px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: isRed ? '#b02828' : '#2a1008', stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0, 0));
    iy += 72;
    const infoLines = [
      `牌面：${suitName}${card.suit ? ` ${card.rankLabel}` : ''}`,
      `点数：${card.rank}`,
      `分数：${card.score}`,
    ];
    for (const line of infoLines) {
      body.add(this.scene.add.text(infoX, iy, line, {
        fontSize: '28px', fontFamily: FONT_FAMILY, color: '#4a3a22',
      }).setOrigin(0, 0));
      iy += 42;
    }
    iy += 6;

    if (card.seal) {
      const sealKey = SEAL_IMAGE_KEYS[card.seal];
      if (this.scene.textures.exists(sealKey)) {
        const sealImg = this.scene.add.image(infoX + 38, iy + 40, sealKey);
        sealImg.setScale(72 / SEAL_SOURCE_SIZE);
        body.add(sealImg);
      }
      const textX = infoX + 92;
      body.add(this.scene.add.text(textX, iy, `四象印 · ${SEAL_LABELS[card.seal]}`, {
        fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#8a4a10',
      }).setOrigin(0, 0));
      const sealDesc = this.wrapCjk(
        SEAL_DESCRIPTIONS[card.seal],
        textX, iy + 44,
        { fontSize: '27px', fontFamily: FONT_FAMILY, color: '#4a3a22', lineSpacing: 8 },
        infoW - 92,
      );
      body.add(sealDesc);
      iy += Math.max(86, 44 + sealDesc.height) + 14;
    } else {
      body.add(this.scene.add.text(infoX, iy, '未带四象印（普通牌）', {
        fontSize: '28px', fontFamily: FONT_FAMILY, color: '#7a6a50',
      }).setOrigin(0, 0));
      iy += 44;
      const tip = this.wrapCjk(
        '带四象印的扑克牌打出时会附带青龙 / 白虎 / 朱雀 / 玄武的额外效果。',
        infoX, iy,
        { fontSize: '26px', fontFamily: FONT_FAMILY, color: '#7a6a50', lineSpacing: 6 },
        infoW,
      );
      body.add(tip);
      iy += tip.height;
    }

    iy += 12;
    const note = this.wrapCjk(
      '购牌后加入牌库，每场战斗自动融入你的牌组。',
      infoX, iy,
      { fontSize: '26px', fontFamily: FONT_FAMILY, color: '#6a5a44', lineSpacing: 6 },
      infoW,
    );
    body.add(note);
    iy += note.height;
    return Math.max(y + 378 + 16, iy);
  }

  private buildHealBody(
    body: Phaser.GameObjects.Container,
    amount: number,
    run: RunState,
    left: number,
    y: number,
  ): number {
    const missing = Math.max(0, run.destinyMax - run.destiny);
    const full = missing <= 0;
    const iy = y + 6;
    const iconW = 180;
    const iconH = 180;
    const g = this.scene.add.graphics();
    g.fillStyle(0x2a1508, 1);
    g.fillRoundedRect(left, iy, iconW, iconH, 18);
    g.lineStyle(2, 0xc8a050, 0.85);
    g.strokeRoundedRect(left, iy, iconW, iconH, 18);
    body.add(g);
    body.add(this.scene.add.text(left + iconW / 2, iy + iconH / 2 - 4, '❤', {
      fontSize: '96px', fontFamily: FONT_FAMILY, color: '#e06050',
    }).setOrigin(0.5));

    const infoX = left + iconW + 32;
    const infoW = CONTENT_W - iconW - 32;
    let ty = iy + 2;
    body.add(this.scene.add.text(infoX, ty, `回复 ${amount} 点天命`, {
      fontSize: '46px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: '#2a1008', stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0, 0));
    ty += 68;
    body.add(this.scene.add.text(infoX, ty, `当前天命 ${run.destiny}/${run.destinyMax}`, {
      fontSize: '30px', fontFamily: FONT_FAMILY, color: '#4a3a22',
    }).setOrigin(0, 0));
    ty += 50;
    body.add(this.scene.add.text(infoX, ty, full ? '天命已满，无需回复' : `还缺 ${missing} 点回满`, {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: full ? '#b04828' : '#1e6a3a',
    }).setOrigin(0, 0));
    ty += 52;
    const rule = this.wrapCjk(
      '回复不超过天命上限；天命已满时不可回复。',
      infoX, ty,
      { fontSize: '26px', fontFamily: FONT_FAMILY, color: '#7a6a50', lineSpacing: 6 },
      infoW,
    );
    body.add(rule);
    ty += rule.height;

    let end = Math.max(iy + iconH, ty) + 22;
    const tip = this.wrapCjk(
      '天命是你在本局中的生命线：天命归零则本局结束。在黄金台及时回复天命，才能走得更远。',
      left, end,
      { fontSize: '27px', fontFamily: FONT_FAMILY, color: '#4a3a22', lineSpacing: 8 },
      CONTENT_W,
    );
    body.add(tip);
    end += tip.height;
    return end;
  }

  private addBodyDivider(body: Phaser.GameObjects.Container, left: number, y: number): number {
    const g = this.scene.add.graphics();
    g.lineStyle(1.5, 0xd0c4a8, 0.7);
    g.lineBetween(left, y, left + CONTENT_W, y);
    body.add(g);
    return y + 16;
  }

  /**
   * 中文折行 + 行首标点禁则：
   * - 用 UIFactory.wrappedText（useAdvancedWrap）按字符折行，折行宽度预留约 1.2 字余量；
   * - 通过 getWrappedText 读取 Phaser 实测行，再用纯函数把行首标点回并到上一行；
   * - 有回并时关闭自动折行（改由显式换行控制），保证回并后的行不被二次折开且不超容器宽度。
   */
  private wrapCjk(
    content: string,
    x: number,
    y: number,
    style: Phaser.Types.GameObjects.Text.TextStyle,
    wrapWidth: number,
  ): Phaser.GameObjects.Text {
    const rawSize = style.fontSize;
    const fontSize = typeof rawSize === 'number' ? rawSize : parseFloat(String(rawSize ?? '26'));
    const text = UIFactory.wrappedText(
      this.scene, x, y, content, style, punctuationSafeWrapWidth(wrapWidth, fontSize),
    );
    const lines = text.getWrappedText();
    const fixed = reflowLineStartPunctuation(lines);
    if (fixed.length !== lines.length || fixed.some((line, i) => line !== lines[i])) {
      text.setWordWrapWidth(null);
      text.setText(fixed.join('\n'));
    }
    return text;
  }

  // ── 页脚 ──

  private buildFooter(
    container: Phaser.GameObjects.Container,
    item: ShopItem,
    run: RunState,
    bought: boolean,
    blockReason: ShopBlockReason | null,
    px: number,
    py: number,
    panelH: number,
  ): void {
    const left = px + PAD_X;
    const btnCx = px + PANEL_W - PAD_X - BUY_BTN_W / 2;
    const btnCy = py + panelH - 62;
    const canBuy = !bought && blockReason === null;

    // 页脚两行与按钮：按钮 y ∈ [btnCy-38, btnCy+38]；售价行中心 btnCy-22（32px 文本高约 42 →
    // [btnCy-43, btnCy-1]），状态行中心 btnCy+22（26px 文本高约 34 → [btnCy+5, btnCy+39]），
    // 两行垂直区间 gap 6；水平上文本左起 px+44，按钮左缘 px+476（水平安全间距 ≥ 16px）。
    const price = shopPriceView(item.price);
    const status = shopFooterStatus(item, run, bought, blockReason);
    container.add(this.scene.add.text(left, btnCy - 22, price.text, {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: price.isRebate ? SHOP_REBATE_COLOR_ON_PAPER : '#7a3a10',
    }).setOrigin(0, 0.5));

    container.add(this.scene.add.text(left, btnCy + 22, status.text, {
      fontSize: '26px', fontFamily: FONT_FAMILY, color: SHOP_STATUS_COLOR_ON_PAPER[status.tone],
    }).setOrigin(0, 0.5));

    const label = shopDetailActionLabel(item, bought, blockReason);
    this.addFooterButton(container, btnCx, btnCy, BUY_BTN_W, BUY_BTN_H, label, canBuy, () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.opts.onBuy();
    });
  }

  private addFooterButton(
    container: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    enabled: boolean,
    onClick: () => void,
  ): void {
    const gfx = this.scene.add.graphics();
    const draw = (hover: boolean) => {
      gfx.clear();
      if (!enabled) {
        gfx.fillStyle(0xb5a88f, 1);
        gfx.fillRoundedRect(x - w / 2, y - h / 2, w, h, 14);
        gfx.lineStyle(1.8, 0x7d705c, 0.95);
        gfx.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 14);
        return;
      }
      gfx.fillStyle(hover ? 0x84481f : 0x6b3418, 1);
      gfx.fillRoundedRect(x - w / 2, y - h / 2, w, h, 14);
      gfx.lineStyle(hover ? 3 : 2, hover ? 0xffe6a8 : 0xd8a94e, 0.98);
      gfx.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 14);
    };
    draw(false);
    container.add(gfx);
    const text = this.scene.add.text(x, y, label, {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: enabled ? '#fff2cc' : '#3f3322',
      stroke: enabled ? '#2a1008' : undefined,
      strokeThickness: enabled ? 2 : 0,
    }).setOrigin(0.5);
    container.add(text);

    if (enabled) {
      const zone = this.scene.add.zone(x, y, w, h).setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => draw(true));
      zone.on('pointerout', () => draw(false));
      let fired = false;
      zone.on('pointerdown', () => {
        if (fired) return;
        fired = true;
        this.scene.tweens.add({
          targets: text, scaleX: 0.96, scaleY: 0.96, duration: 50, yoyo: true, ease: 'Sine.easeInOut',
          onComplete: () => { fired = false; onClick(); },
        });
      });
      container.add(zone);
    }
  }

  // ── 滚动（滚轮 + 拖拽 + 滚动条） ──

  private readonly onWheel = (
    _pointer: Phaser.Input.Pointer,
    _over: unknown,
    _deltaX: number,
    deltaY: number,
  ): void => {
    if (this.scrollMax <= 0) return;
    this.scrollOffset = Phaser.Math.Clamp(this.scrollOffset + deltaY * 0.6, 0, this.scrollMax);
    this.applyScroll();
  };

  private readonly onEsc = (): void => {
    this.close();
  };

  private beginDrag(pointer: Phaser.Input.Pointer): void {
    if (this.scrollMax <= 0) return;
    this.dragging = true;
    this.dragLastY = pointer.y;
    this.scene.input.on('pointermove', this.onDragMove);
    this.scene.input.on('pointerup', this.onDragEnd);
  }

  private readonly onDragMove = (pointer: Phaser.Input.Pointer): void => {
    if (!this.dragging) return;
    const dy = this.dragLastY - pointer.y;
    this.dragLastY = pointer.y;
    if (this.scrollMax <= 0) return;
    this.scrollOffset = Phaser.Math.Clamp(this.scrollOffset + dy, 0, this.scrollMax);
    this.applyScroll();
  };

  private readonly onDragEnd = (): void => {
    this.endDrag();
  };

  private endDrag(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.scene.input.off('pointermove', this.onDragMove);
    this.scene.input.off('pointerup', this.onDragEnd);
  }

  private applyScroll(): void {
    if (!this.body) return;
    this.body.y = this.bodyTop - this.scrollOffset;
    const atTop = this.scrollOffset <= 0.5;
    const atBottom = this.scrollMax <= 0 || this.scrollOffset >= this.scrollMax - 0.5;
    this.drawScrollFade(!atTop && this.scrollMax > 0, !atBottom);
    this.updateScrollHint(atTop, atBottom);
    if (!this.scrollThumb || this.scrollMax <= 0) return;
    const g = this.scrollThumb;
    g.clear();
    const trackH = Math.max(40, this.scrollViewH - 12);
    const thumbH = Math.max(56, Math.min(trackH, (trackH * this.scrollViewH) / Math.max(1, this.contentH)));
    const travel = Math.max(0, trackH - thumbH);
    const t = this.scrollOffset / this.scrollMax;
    // 轨道：10px 暖棕半透明；滑块：10px 金色 + 4px 亮芯
    g.fillStyle(0x7a5a38, 0.30);
    g.fillRoundedRect(this.scrollBarX - 5, this.scrollBarY, 10, trackH, 5);
    g.fillStyle(0xc8902a, 0.98);
    g.fillRoundedRect(this.scrollBarX - 5, this.scrollBarY + t * travel, 10, thumbH, 5);
    g.fillStyle(0xffe6a8, 0.55);
    g.fillRoundedRect(this.scrollBarX - 2, this.scrollBarY + t * travel + 4, 4, Math.max(8, thumbH - 8), 2);
  }

  /**
   * 正文视口上下端的纸色渐隐（0xf5f0e5，与宣纸面板同色）：
   * - 顶部仅在已经向下滚动时渐隐；
   * - 底部仅在仍有后续内容时渐隐；滚到底后完全不绘制，保证末行不被永久遮挡。
   * 渐隐只覆盖正文列（不含滚动条列：滚动条中心 px+794，宽 10 → 左缘 px+789；
   * 本层右缘 px+44+732+12 = px+788，两者不重叠）。
   */
  private drawScrollFade(showTop: boolean, showBottom: boolean): void {
    const g = this.scrollFade;
    if (!g) return;
    g.clear();
    if (!showTop && !showBottom) return;
    const { width } = this.scene.scale;
    const px = (width - PANEL_W) / 2;
    const viewLeft = px + PAD_X - VIEW_MASK_INSET + 2;
    const viewW = CONTENT_W + VIEW_MASK_INSET * 2 - 4;
    const viewTop = this.bodyTop - 2;
    const viewBottom = this.bodyTop + this.scrollViewH + 2;
    const fadeH = Math.min(SCROLL_FADE_H, this.scrollViewH / 3);
    const stripH = fadeH / SCROLL_FADE_STRIPS;
    const paper = 0xf5f0e5;
    for (let i = 0; i < SCROLL_FADE_STRIPS; i++) {
      if (showTop) {
        const t = (SCROLL_FADE_STRIPS - i) / SCROLL_FADE_STRIPS;
        g.fillStyle(paper, 0.97 * t * t);
        g.fillRect(viewLeft, viewTop + i * stripH, viewW, stripH + 0.5);
      }
      if (showBottom) {
        const t = (i + 1) / SCROLL_FADE_STRIPS;
        g.fillStyle(paper, 0.97 * t * t);
        g.fillRect(viewLeft, viewBottom - fadeH + i * stripH, viewW, stripH + 0.5);
      }
    }
  }

  private updateScrollHint(atTop: boolean, atBottom: boolean): void {
    const hint = this.scrollHint;
    if (!hint) return;
    if (atBottom) {
      hint.setText('已到末尾 · 向上拖动回看');
      hint.setColor('#8a7658');
    } else if (atTop) {
      hint.setText('↕ 滚轮 / 拖动查看全部');
      hint.setColor('#6a5438');
    } else {
      hint.setText('↕ 继续滚动查看');
      hint.setColor('#6a5438');
    }
  }

  // ── 小工具 ──

  private cardGlyph(card: Card): string {
    if (!card.suit) return card.rank >= 30 ? '龙' : '虎';
    return `${SUIT_SYMBOLS[card.suit] ?? ''}${card.rankLabel}`;
  }
}
