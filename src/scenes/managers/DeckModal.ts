import Phaser from 'phaser';
import type { RunState } from '../../models/RunState';
import type { Card } from '../../models/Card';
import { createDeck, sortHand, cardDisplayName, cardScoreBoostKey } from '../../models/Card';
import { SEAL_LABELS, SEAL_DESCRIPTIONS } from '../../models/FourSeal';
import { UIFactory } from '../../utils/UIFactory';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { FONT_FAMILY, DEPTH_OVERLAY, DEPTH_OVERLAY_TEXT } from '../../constants/Layout';

// 面板 1060×800：居中后左右留白 670px、上下各 140px（≥ 64/36 安全边距）
const PANEL_W = 1060;
const PANEL_H = 800;
const COLS = 7;
// 每页 7×7 = 49 张：为底部 72px 分页按钮留出安全区域（8 行会与分页条重叠）
const ROWS = 7;
const PAGE_SIZE = COLS * ROWS;
const CARD_W = 132;
const CARD_H = 80;
const STRIDE_X = 146;
const STRIDE_Y = 86;
/** 网格起始 y（相对面板顶部）：标题占 15..73，首行牌顶 = 80 → gap 7 */
const GRID_TOP = 120;

const SUIT_SYMBOLS: Record<string, string> = {
  spade: '♠',
  club: '♣',
  heart: '♥',
  diamond: '♦',
};

const TITLE_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontSize: '42px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010', stroke: '#f0e8d8', strokeThickness: 3,
};
const BUTTON_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3,
};

/**
 * 展示用牌组：标准牌 + 黄金台购买牌，应用田文「养士」等跨对局分数加成。
 * 与 GameScene.initBattle 的牌组构建逻辑保持一致，保证地图所见即战斗所用。
 */
function buildDeck(run: RunState): Card[] {
  const deck: Card[] = createDeck();
  for (const card of run.cardPool) {
    deck.push({ ...card });
  }
  const boosts = run.scoreBoosts;
  if (boosts) {
    for (const card of deck) {
      const boost = boosts[cardScoreBoostKey(card)];
      if (boost) card.score += boost;
    }
  }
  sortHand(deck);
  return deck;
}

/**
 * 地图牌组弹窗：展示玩家牌库全部牌（标准 54 张 + 黄金台购买牌，含分数加成），
 * 点击单张牌弹出小窗显示牌名、四象印效果、分数。
 */
export class DeckModal {
  private container: Phaser.GameObjects.Container | null = null;
  private infoContainer: Phaser.GameObjects.Container | null = null;
  private page = 0;
  private pages: Card[][] = [];

  constructor(private readonly scene: Phaser.Scene) {}

  get isOpen(): boolean {
    return this.container !== null;
  }

  open(run: RunState): void {
    this.close();
    const deck = buildDeck(run);
    this.pages = [];
    for (let i = 0; i < deck.length; i += PAGE_SIZE) {
      this.pages.push(deck.slice(i, i + PAGE_SIZE));
    }
    this.page = 0;
    this.render();
  }

  close(): void {
    this.closeInfo();
    this.container?.destroy();
    this.container = null;
  }

  private closeInfo(): void {
    this.infoContainer?.destroy();
    this.infoContainer = null;
  }

  private render(): void {
    this.close();
    if (this.pages.length === 0) return;

    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const px = (width - PANEL_W) / 2;
    const py = (height - PANEL_H) / 2;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.container = container;

    container.add(UIFactory.modalOverlay(this.scene, width, height, () => this.close()));
    container.add(UIFactory.modalPanel(this.scene, px, py, PANEL_W, PANEL_H, 10));
    // 面板拦截点击，避免点在面板内穿透遮罩关闭
    container.add(this.scene.add.zone(px, py, PANEL_W, PANEL_H).setInteractive());

    container.add(this.scene.add.text(cx, py + 46, '牌  组', TITLE_STYLE).setOrigin(0.5));

    // 关闭按钮：72×72 热区，38px ✕
    const closeX = px + PANEL_W - 48;
    const closeY = py + 46;
    const closeText = this.scene.add.text(closeX, closeY, '✕', {
      fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#7a5a3a',
    }).setOrigin(0.5);
    const closeZone = this.scene.add.zone(closeX, closeY, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#7a5a3a'));
    closeZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.close();
    });
    container.add([closeText, closeZone]);

    // 牌网格（标准 54 张分两页；购买牌更多时续页）
    const cards = this.pages[this.page]!;
    const gridX = px + (PANEL_W - (COLS - 1) * STRIDE_X - CARD_W) / 2 + CARD_W / 2;
    const gridY = py + GRID_TOP;
    cards.forEach((card, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      container.add(this.createCardTile(card, gridX + col * STRIDE_X, gridY + row * STRIDE_Y));
    });

    // 分页控件（仅多页时显示）：位于最后一行下方，72px 高按钮不压牌格
    if (this.pages.length > 1) {
      const pageY = py + PANEL_H - 56;
      container.add(this.scene.add.text(cx, pageY, `第 ${this.page + 1} / ${this.pages.length} 页`, {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6a4a2a',
      }).setOrigin(0.5));
      container.add(UIFactory.button(this.scene, px + 140, pageY, '‹', '上一页', () => {
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        this.page = Math.max(0, this.page - 1);
        this.render();
      }, { w: 200, h: 72, textStyle: BUTTON_STYLE }));
      container.add(UIFactory.button(this.scene, px + PANEL_W - 140, pageY, '›', '下一页', () => {
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        this.page = Math.min(this.pages.length - 1, this.page + 1);
        this.render();
      }, { w: 200, h: 72, textStyle: BUTTON_STYLE }));
    }
  }

  private createCardTile(card: Card, x: number, y: number): Phaser.GameObjects.Container {
    const tile = this.scene.add.container(0, 0);
    tile.setDepth(DEPTH_OVERLAY_TEXT);

    const g = this.scene.add.graphics();
    const draw = (fill: number, stroke: number) => {
      g.clear();
      g.fillStyle(fill, 1);
      g.fillRoundedRect(x - CARD_W / 2, y - CARD_H / 2, CARD_W, CARD_H, 8);
      g.lineStyle(1.5, stroke, 0.9);
      g.strokeRoundedRect(x - CARD_W / 2, y - CARD_H / 2, CARD_W, CARD_H, 8);
    };
    draw(0xefe6d2, 0xb8a070);
    tile.add(g);

    const isRed = card.suit === 'heart' || card.suit === 'diamond';
    const nameColor = card.suit === null ? '#8a6a20' : (isRed ? '#a03020' : '#2a2018');
    // 牌名 28px（上行）+ 分数 26px（下行），均在 132×80 牌格内
    tile.add(this.scene.add.text(x, y - 16, cardDisplayName(card), {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: nameColor,
      stroke: '#f5f0e2', strokeThickness: 1,
    }).setOrigin(0.5));

    tile.add(this.scene.add.text(x, y + 19, `分 ${card.score}`, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#5a4a30',
    }).setOrigin(0.5));

    // 四象印角标（单字，完整说明点击牌后在详情窗查看）
    if (card.seal) {
      tile.add(this.scene.add.text(x + CARD_W / 2 - 18, y - CARD_H / 2 + 20, SEAL_LABELS[card.seal].slice(0, 1), {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#8a5a20',
        stroke: '#fff8ec', strokeThickness: 2,
      }).setOrigin(0.5));
    }

    const zone = this.scene.add.zone(x, y, CARD_W, CARD_H).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => draw(0xf8f0dc, 0xc8a050));
    zone.on('pointerout', () => draw(0xefe6d2, 0xb8a070));
    zone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.showCardInfo(card);
    });
    tile.add(zone);
    return tile;
  }

  /** 点击单张牌弹出的小窗口：牌名、分数、四象印效果 */
  private showCardInfo(card: Card): void {
    this.closeInfo();

    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const cy = height / 2;
    const w = 480;
    const h = 300;
    const px = cx - w / 2;
    const py = cy - h / 2;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY_TEXT);
    this.infoContainer = container;

    // 半透明遮罩：点击窗口外任意位置关闭
    const overlay = this.scene.add.graphics();
    overlay.fillStyle(0x000000, 0.35);
    overlay.fillRect(0, 0, width, height);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, width, height), Phaser.Geom.Rectangle.Contains);
    overlay.on('pointerdown', () => this.closeInfo());
    container.add(overlay);

    const panel = this.scene.add.graphics();
    panel.fillStyle(0xf5f0e5, 0.97);
    panel.fillRoundedRect(px, py, w, h, 10);
    panel.lineStyle(2, 0x8a6830, 0.8);
    panel.strokeRoundedRect(px, py, w, h, 10);
    panel.setInteractive(new Phaser.Geom.Rectangle(px, py, w, h), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    // 标题：牌名（王牌区分大小王）
    const isRed = card.suit === 'heart' || card.suit === 'diamond';
    const nameColor = card.suit === null ? '#8a6a20' : (isRed ? '#a03020' : '#2a2018');
    const titleText = card.suit !== null
      ? `${SUIT_SYMBOLS[card.suit]} ${card.rankLabel}`
      : `${card.rankLabel} ${card.rank === 30 ? '大王' : '小王'}`;
    container.add(this.scene.add.text(cx, py + 48, titleText, {
      fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: nameColor,
      stroke: '#f5f0e2', strokeThickness: 2,
    }).setOrigin(0.5));

    container.add(this.scene.add.text(cx, py + 112, `分数：${card.score}`, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#4a3a22',
    }).setOrigin(0.5));

    if (card.seal) {
      container.add(UIFactory.wrappedText(this.scene, cx, py + 178, `【${SEAL_LABELS[card.seal]}】${SEAL_DESCRIPTIONS[card.seal]}`, {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#7a4e1a',
        align: 'center',
      }, w - 80).setOrigin(0.5));
    } else {
      container.add(this.scene.add.text(cx, py + 178, '（无四象印）', {
        fontSize: '28px', fontFamily: FONT_FAMILY, color: '#7a6a50',
      }).setOrigin(0.5));
    }

    // 关闭按钮：72×72 热区
    const closeX = px + w - 42;
    const closeY = py + 40;
    const closeText = this.scene.add.text(closeX, closeY, '✕', {
      fontSize: '34px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6a4a2a',
    }).setOrigin(0.5);
    const closeZone = this.scene.add.zone(closeX, closeY, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#7a5a3a'));
    closeZone.on('pointerdown', () => this.closeInfo());
    container.add([closeText, closeZone]);
  }
}
