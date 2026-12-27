import Phaser from 'phaser';
import {
  FONT_FAMILY,
  DEPTH_OVERLAY,
} from '../../constants/Layout';
import { UIFactory } from '../../utils/UIFactory';
import { GameAudioManager } from '../../utils/GameAudioManager';
import type { RunState } from '../../models/RunState';
import { getRestOptionViews, type RestOptionId, type RestOptionView } from '../../models/RestSite';

export interface RestModalCallbacks {
  onChoose: (option: RestOptionId) => void;
  onClose?: () => void;
}

const CARD_ACCENTS: Record<RestOptionId, { accent: string; color: number; glyph: string; buttonLabel: string }> = {
  heal: { accent: '#2f7a52', color: 0x2f7a52, glyph: '茶', buttonLabel: '歇脚休整' },
  train: { accent: '#9a5f14', color: 0xb0721c, glyph: '武', buttonLabel: '演武操练' },
  funds: { accent: '#8a6420', color: 0xb89040, glyph: '囊', buttonLabel: '打理行囊' },
};

/**
 * 驿站弹窗（rest 节点）：三选一后由 MapScene 应用效果并推进节点。
 * 复用 UIFactory 的纸底/深檀色体系，正文 25-30px，按钮 68px 高，1080 内完整显示。
 */
export class RestModal {
  private container: Phaser.GameObjects.Container | null = null;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;
  private choosing = false;

  constructor(private readonly scene: Phaser.Scene) {}

  get isOpen(): boolean {
    return this.container !== null;
  }

  show(run: RunState, callbacks: RestModalCallbacks): void {
    if (this.container) return;
    this.choosing = false;

    const { width, height } = this.scene.scale;
    const panelW = 1280;
    const panelH = 830;
    const px = (width - panelW) / 2;
    const py = 126;

    const overlay = UIFactory.modalOverlay(this.scene, width, height, () => this.close(callbacks.onClose));
    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY + 1);
    container.add(overlay);

    const panel = this.scene.add.graphics();
    panel.fillStyle(0xf5efe2, 1);
    panel.fillRoundedRect(px, py, panelW, panelH, 18);
    panel.lineStyle(3, 0x8a6830, 0.9);
    panel.strokeRoundedRect(px, py, panelW, panelH, 18);
    panel.lineStyle(1, 0xc9b07c, 0.55);
    panel.strokeRoundedRect(px + 8, py + 8, panelW - 16, panelH - 16, 13);
    // 顶部装饰横条
    panel.fillStyle(0x8a6830, 0.14);
    panel.fillRoundedRect(px + 8, py + 8, panelW - 16, 132, { tl: 13, tr: 13, bl: 0, br: 0 });
    panel.setInteractive(new Phaser.Geom.Rectangle(px, py, panelW, panelH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    container.add(this.scene.add.text(width / 2, py + 58, '驿  站', {
      fontSize: '58px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: '#3b2410', stroke: '#f5efe2', strokeThickness: 2,
    }).setOrigin(0.5));
    container.add(this.scene.add.text(width / 2, py + 116, '歇脚片刻，整备行装再启程', {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6b4a22',
    }).setOrigin(0.5));

    // 当前资源摘要（右上）
    const stats = `天命 ${run.destiny}/${run.destinyMax}   通宝 ${run.tongbao}`;
    container.add(this.scene.add.text(px + panelW - 54, py + 62, stats, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#4a3018',
    }).setOrigin(1, 0.5));

    // 关闭按钮
    const closeX = px + panelW - 40;
    const closeY = py + 36;
    const closeText = this.scene.add.text(closeX, closeY, '✕', {
      fontSize: '36px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6b4a2a',
    }).setOrigin(0.5);
    const closeZone = this.scene.add.zone(closeX, closeY, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerdown', () => this.close(callbacks.onClose));
    container.add([closeText, closeZone]);

    const views = getRestOptionViews(run);
    const cardW = 360;
    const cardH = 548;
    const gap = 32;
    const totalW = views.length * cardW + (views.length - 1) * gap;
    const startX = px + (panelW - totalW) / 2;
    const cardTop = py + 164;
    const cardCenterY = cardTop + cardH / 2;

    views.forEach((view, i) => {
      const cx = startX + i * (cardW + gap) + cardW / 2;
      container.add(this.buildOptionCard(cx, cardCenterY, cardW, cardH, view, callbacks));
    });

    container.add(this.scene.add.text(width / 2, py + panelH - 48,
      '选择一项后即通过驿站并推进一层 · 经过节点照常结算通宝利息', {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#7a6038',
      }).setOrigin(0.5));

    this.container = container;

    this.keyHandler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close(callbacks.onClose);
      }
    };
    this.scene.input.keyboard?.on('keydown', this.keyHandler);

    this.scene.tweens.add({
      targets: container,
      alpha: { from: 0.55, to: 1 },
      duration: 160,
      ease: 'Quad.easeOut',
    });
  }

  private buildOptionCard(
    cx: number, cy: number, w: number, h: number,
    view: RestOptionView, callbacks: RestModalCallbacks,
  ): Phaser.GameObjects.Container {
    const meta = CARD_ACCENTS[view.id];
    const card = this.scene.add.container(cx, cy);
    const left = -w / 2;
    const top = -h / 2;

    const gfx = this.scene.add.graphics();
    gfx.fillStyle(0xfffbf2, 1);
    gfx.fillRoundedRect(left, top, w, h, 16);
    gfx.lineStyle(2.5, meta.color, view.disabled ? 0.35 : 0.85);
    gfx.strokeRoundedRect(left, top, w, h, 16);
    // 顶部色带
    gfx.fillStyle(meta.color, view.disabled ? 0.08 : 0.14);
    gfx.fillRoundedRect(left + 2, top + 2, w - 4, 92, { tl: 14, tr: 14, bl: 0, br: 0 });
    gfx.fillStyle(meta.color, view.disabled ? 0.35 : 0.85);
    gfx.fillRoundedRect(cx - 28, top + 96, 56, 4, 2);
    card.add(gfx);

    // 角标
    const badge = this.scene.add.text(0, top + 44, view.badge, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: view.disabled ? '#8a8378' : meta.accent,
      backgroundColor: '#f4ead4', padding: { x: 18, y: 8 },
    }).setOrigin(0.5);
    card.add(badge);

    if (view.disabled) card.setAlpha(0.72);

    card.add(this.scene.add.text(0, top + 138, view.title, {
      fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: view.disabled ? '#7a746a' : '#3b2410',
    }).setOrigin(0.5));

    // 图形徽记
    const emblem = this.scene.add.graphics();
    emblem.fillStyle(meta.color, view.disabled ? 0.08 : 0.12);
    emblem.fillCircle(0, top + 214, 40);
    emblem.lineStyle(2, meta.color, view.disabled ? 0.3 : 0.6);
    emblem.strokeCircle(0, top + 214, 40);
    card.add(emblem);
    card.add(this.scene.add.text(0, top + 213, meta.glyph, {
      fontSize: '48px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: view.disabled ? '#8a8378' : meta.accent,
    }).setOrigin(0.5));

    card.add(UIFactory.wrappedText(this.scene, 0, top + 268, view.description, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: view.disabled ? '#817b70' : '#5a4024',
      align: 'center', lineSpacing: 6,
    }, w - 44).setOrigin(0.5, 0));

    card.add(UIFactory.wrappedText(this.scene, 0, top + 358, view.hint, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: view.disabled ? '#a05a4a' : meta.accent,
      align: 'center',
      lineSpacing: 6,
    }, w - 44).setOrigin(0.5, 0));

    // 按钮
    const btnW = 272;
    const btnH = 68;
    const btnY = top + h - 60;
    const btnGfx = this.scene.add.graphics();
    const btnText = this.scene.add.text(0, btnY, view.disabled ? (view.reason ?? '不可选') : meta.buttonLabel, {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: view.disabled ? '#8a8378' : '#fff8e8',
    }).setOrigin(0.5);
    const drawBtn = (hover: boolean) => {
      btnGfx.clear();
      if (view.disabled) {
        btnGfx.fillStyle(0xd8d0c0, 1);
        btnGfx.fillRoundedRect(-btnW / 2, btnY - btnH / 2, btnW, btnH, 12);
      } else {
        btnGfx.fillStyle(hover ? meta.color + 0x101010 : meta.color, 1);
        btnGfx.fillRoundedRect(-btnW / 2, btnY - btnH / 2, btnW, btnH, 12);
        btnGfx.lineStyle(2, 0xfff0c8, 0.55);
        btnGfx.strokeRoundedRect(-btnW / 2, btnY - btnH / 2, btnW, btnH, 12);
      }
    };
    drawBtn(false);
    card.add([btnGfx, btnText]);

    if (!view.disabled) {
      const zone = this.scene.add.zone(0, btnY, btnW, btnH)
        .setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => drawBtn(true));
      zone.on('pointerout', () => drawBtn(false));
      zone.on('pointerdown', () => {
        if (this.choosing) return;
        this.choosing = true;
        zone.disableInteractive();
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        const cb = callbacks;
        this.close();
        cb.onChoose(view.id);
      });
      card.add(zone);
    }

    return card;
  }

  close(onClose?: () => void): void {
    if (!this.container) return;
    if (this.keyHandler) {
      this.scene.input.keyboard?.off('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    this.scene.tweens.killTweensOf(this.container);
    this.container.destroy(true);
    this.container = null;
    onClose?.();
  }
}
