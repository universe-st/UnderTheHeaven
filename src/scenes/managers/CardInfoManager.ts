import Phaser from 'phaser';
import type { Card } from '../../models/Card';
import { SEAL_LABELS, SEAL_DESCRIPTIONS, SEAL_IMAGE_KEYS, SEAL_SOURCE_SIZE } from '../../models/FourSeal';
import { FONT_FAMILY, DEPTH_OVERLAY, DEPTH_OVERLAY_TEXT, CARD_H } from '../../constants/Layout';
import { getSafeInsets } from '../../utils/SafeArea';

/**
 * 手牌长按信息小窗。
 *
 * 玩家长按手牌（约 500ms）时在牌附近弹出信息面板，展示：
 * 花色 / 点数 / 牌面分数（score），以及四象印（印图 + 印名 + 效果描述）
 * 与临时牌提示。窗口层级不低于 DEPTH_OVERLAY；
 * 点击窗口之外的任意位置（全屏 zone 范式）关闭。
 *
 * 长按计时由 DragInputManager 负责（拖拽移动 / 松开即取消），
 * 本类只负责窗口的创建与销毁。
 */
export interface CardInfoHost {
  readonly scale: Phaser.Scale.ScaleManager;
  readonly add: Phaser.GameObjects.GameObjectFactory;
  readonly tweens: Phaser.Tweens.TweenManager;
}

const SUIT_LABELS: Record<string, string> = {
  spade: '黑桃',
  club: '梅花',
  heart: '红桃',
  diamond: '方片',
};

const PANEL_W = 480;
const PANEL_RADIUS = 10;
const PAD_X = 26;
/** 正文 / 说明 28px，行高 36；标题 36px */
const BODY_FONT = '28px';
const LINE_H = 36;
const TITLE_H = 66;
const SCORE_H = 42;
const SCORE_CENTER_OFFSET = 20;
const SEAL_HEAD_H = 42;
const TEMP_H = 44;
const BOTTOM_PAD = 14;

export class CardInfoManager {
  private host: CardInfoHost & Phaser.Scene;
  private window: Phaser.GameObjects.Container | null = null;

  constructor(host: CardInfoHost & Phaser.Scene) {
    this.host = host;
  }

  isOpen(): boolean {
    return this.window !== null;
  }

  destroy(): void {
    this.window?.destroy();
    this.window = null;
  }

  close(): void {
    if (!this.window) return;
    const win = this.window;
    this.host.tweens.add({
      targets: win,
      alpha: 0,
      duration: 100,
      ease: 'Sine.easeIn',
      onComplete: () => {
        if (this.window === win) {
          win.destroy();
          this.window = null;
        }
      },
    });
  }

  /**
   * 在牌的屏幕坐标 (cardX, cardY) 附近弹出信息窗。
   * 窗口默认显示在牌上方；若放不下则移到牌下方，并始终夹紧在安全区内。
   */
  show(card: Card, cardX: number, cardY: number): void {
    // 立即销毁旧窗口（不走 close() 的淡出动画，避免连续长按被旧窗口阻塞）
    this.window?.destroy();
    this.window = null;

    const h = this.host;
    const { width: sw, height: sh } = h.scale;

    // ── 先测量内容高度（与绘制使用同一组字号/行高常量） ──
    const measure = h.add.text(0, 0, '', { fontSize: BODY_FONT, fontFamily: FONT_FAMILY });
    const wrap = (text: string, maxW: number): string[] => {
      const lines: string[] = [];
      let cur = '';
      for (const ch of text) {
        const test = cur + ch;
        measure.setText(test);
        if (measure.width > maxW && cur.length > 0) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = test;
        }
      }
      measure.destroy();
      if (cur.length > 0) lines.push(cur);
      return lines;
    };

    const innerW = PANEL_W - PAD_X * 2;
    let panelH = TITLE_H + SCORE_H;
    let sealLines: string[] = [];
    if (card.seal) {
      sealLines = wrap(SEAL_DESCRIPTIONS[card.seal], innerW - 24);
      panelH += SEAL_HEAD_H + sealLines.length * LINE_H + 10;
    }
    if (card.isTemp) {
      panelH += TEMP_H;
    }
    panelH += BOTTOM_PAD;

    // ── 定位：优先牌上方，越界则翻到下方，并夹紧在安全区内 ──
    const insets = getSafeInsets();
    const minX = Math.max(64, insets.left);
    const maxX = sw - Math.max(64, insets.right);
    const minY = Math.max(36, insets.top);
    const maxY = sh - Math.max(36, insets.bottom);
    const halfW = PANEL_W / 2;

    let px = cardX;
    let py = cardY - CARD_H / 2 - panelH - 14;
    if (py < minY) {
      py = cardY + CARD_H / 2 + 14;
    }
    px = Phaser.Math.Clamp(px, minX + halfW, Math.max(minX + halfW, maxX - halfW));
    py = Phaser.Math.Clamp(py, minY, Math.max(minY, maxY - panelH));

    const container = h.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.window = container;

    // 全屏透明 zone：点击窗口外任意位置关闭
    const overlay = h.add.graphics();
    overlay.fillStyle(0x000000, 0.35);
    overlay.fillRect(0, 0, sw, sh);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, sw, sh), Phaser.Geom.Rectangle.Contains);
    overlay.on('pointerdown', () => this.close());
    container.add(overlay);

    // 面板（拦截自身区域的点击，避免误关）
    const panel = h.add.graphics();
    const left = px - halfW;
    const top = py;
    panel.fillStyle(0xf5f0e5, 0.97);
    panel.fillRoundedRect(left, top, PANEL_W, panelH, PANEL_RADIUS);
    panel.lineStyle(2, 0x8a6830, 0.8);
    panel.strokeRoundedRect(left, top, PANEL_W, panelH, PANEL_RADIUS);
    panel.setInteractive(new Phaser.Geom.Rectangle(left, top, PANEL_W, panelH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    // ── 标题行：花色 + 点数；王牌显示「龍 大王」/「虎 小王」 ──
    let titleText: string;
    if (card.suit !== null) {
      titleText = `${SUIT_LABELS[card.suit]} ${card.rankLabel}`;
    } else {
      const jokerName = card.rank === 30 ? '大王' : '小王';
      titleText = `${card.rankLabel} ${jokerName}`;
    }
    const title = h.add.text(px, top + 32, titleText, {
      fontSize: '36px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#f0e8d8',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(title);

    // 关闭按钮：72×72 热区（触控目标达标）
    const closeX = left + PANEL_W - 40;
    const closeY = top + 36;
    const closeText = h.add.text(closeX, closeY, '✕', {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#7a5a3a',
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    const closeZone = h.add.zone(closeX, closeY, 72, 72)
      .setInteractive({ cursor: 'pointer' }).setDepth(DEPTH_OVERLAY_TEXT);
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#7a5a3a'));
    closeZone.on('pointerdown', () => this.close());
    container.add([closeText, closeZone]);

    const divider = h.add.graphics();
    divider.lineStyle(1, 0xd0c4a8, 0.5);
    divider.lineBetween(left + 20, top + 60, left + PANEL_W - 76, top + 60);
    container.add(divider);

    // ── 分数行（牌面分数 score，与点数独立，可能被技能修改） ──
    let cursorY = top + TITLE_H;
    const score = h.add.text(left + PAD_X, cursorY + SCORE_CENTER_OFFSET, `分数：${card.score}`, {
      fontSize: BODY_FONT,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#4a3a22',
    }).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(score);
    cursorY += SCORE_H;

    // ── 四象印：印图 + 印名 + 效果描述 ──
    if (card.seal) {
      const sealKey = SEAL_IMAGE_KEYS[card.seal];
      const sealImg = h.add.image(left + PAD_X + 18, cursorY + SEAL_HEAD_H / 2, sealKey);
      sealImg.setScale(48 / SEAL_SOURCE_SIZE);
      sealImg.setDepth(DEPTH_OVERLAY_TEXT);
      container.add(sealImg);

      const sealName = h.add.text(left + PAD_X + 46, cursorY + SEAL_HEAD_H / 2, `【${SEAL_LABELS[card.seal]}】`, {
        fontSize: BODY_FONT,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#7a4e1a',
      }).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT);
      container.add(sealName);
      cursorY += SEAL_HEAD_H;

      for (const line of sealLines) {
        const desc = h.add.text(left + PAD_X + 20, cursorY + LINE_H / 2, line, {
          fontSize: BODY_FONT,
          fontFamily: FONT_FAMILY,
          color: '#4a3a22',
          stroke: '#f5f0e2',
          strokeThickness: 1,
        }).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT);
        container.add(desc);
        cursorY += LINE_H;
      }
      cursorY += 10;
    }

    // ── 临时牌提示 ──
    if (card.isTemp) {
      const tempHint = h.add.text(px, cursorY + TEMP_H / 2, '临时牌：打出后不进入牌库', {
        fontSize: BODY_FONT,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#2a4a6a',
      }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
      container.add(tempHint);
    }

    container.setAlpha(0);
    h.tweens.add({
      targets: container,
      alpha: 1,
      duration: 150,
      ease: 'Sine.easeOut',
    });
  }
}
