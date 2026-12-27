import Phaser from 'phaser';
import { FONT_FAMILY, DEPTH_UI, DEPTH_OVERLAY, DEPTH_OVERLAY_TEXT } from '../../constants/Layout';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { VoiceManager } from '../../utils/VoiceManager';
import { loadAudioSettings, saveAudioSettings } from '../../AudioSettings';
import { createVolumeSlider } from './VolumeSlider';
import { getSafeInsets } from '../../utils/SafeArea';
import {
  applyAnimationSpeed,
  getAnimationSpeed,
  nextAnimationSpeed,
  setAnimationSpeed,
} from '../../settings/GameSettings';
import { animationSpeedRowLabel } from '../../utils/typography';

interface ModalHost {
  readonly scale: Phaser.Scale.ScaleManager;
  readonly tweens: Phaser.Tweens.TweenManager;
  readonly add: Phaser.GameObjects.GameObjectFactory;
  readonly input: Phaser.Input.InputPlugin;
  readonly cameras: Phaser.Cameras.Scene2D.CameraManager;
  readonly time: Phaser.Time.Clock;
  readonly scene: Phaser.Scenes.ScenePlugin;
  settingsButton: Phaser.GameObjects.Container;
  handPatternButton: Phaser.GameObjects.Container;
  settingsPanel: Phaser.GameObjects.Container | null;
  volumeSettingsModal: Phaser.GameObjects.Container | null;
  returnConfirmModal: Phaser.GameObjects.Container | null;
  handPatternModal: Phaser.GameObjects.Container | null;
}

export class ModalManager {
  private host: ModalHost;
  private scene: Phaser.Scene;

  constructor(host: ModalHost & Phaser.Scene) {
    this.host = host;
    this.scene = host;
  }

  /**
   * 右上角控件布局（避开手机圆角/刘海安全区）：
   * - 齿轮按钮：右边界 = 画布宽 - max(64, env(safe-area-inset-right) 换算值)，上边界 = 上安全边距；
   * - 「牌型」按钮排在齿轮左侧，与齿轮保留 18px 间距；两者都不贴边。
   */
  private getTopRightControls(w: number): {
    gearX: number;
    gearY: number;
    gearSize: number;
    gearRight: number;
    patternX: number;
    patternY: number;
    patternW: number;
    patternH: number;
  } {
    const insets = getSafeInsets();
    const gearSize = 88;
    const gearX = w - insets.right - gearSize / 2;
    const gearY = insets.top + gearSize / 2;
    const patternW = 180;
    const patternH = 76;
    const patternX = gearX - gearSize / 2 - 18 - patternW / 2;
    return {
      gearX, gearY, gearSize,
      gearRight: gearX + gearSize / 2,
      patternX, patternY: gearY, patternW, patternH,
    };
  }

  createHandPatternButton(w: number, _h: number): void {
    const ctrl = this.getTopRightControls(w);
    const btnX = ctrl.patternX;
    const btnY = ctrl.patternY;
    const btnW = ctrl.patternW;
    const btnH = ctrl.patternH;
    const radius = 16;

    const container = this.host.add.container(0, 0).setDepth(DEPTH_UI);

    const shadow = this.host.add.graphics();
    shadow.fillStyle(0x1a0a04, 0.15);
    shadow.fillRoundedRect(btnX - btnW / 2 + 2, btnY - btnH / 2 + 3, btnW, btnH, radius);
    container.add(shadow);

    const bg = this.host.add.graphics();
    const drawNormal = () => {
      bg.clear();
      bg.fillStyle(0xf0e8d4, 1);
      bg.fillRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, radius);
      bg.lineStyle(2, 0x8a6030, 0.8);
      bg.strokeRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, radius);
      bg.lineStyle(1, 0xb8963e, 0.35);
      bg.strokeRoundedRect(btnX - btnW / 2 + 3, btnY - btnH / 2 + 3, btnW - 6, btnH - 6, radius - 2);
    };
    const drawHover = () => {
      bg.clear();
      bg.fillStyle(0xd4c4a8, 1);
      bg.fillRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, radius);
      bg.lineStyle(2.5, 0x6a4020, 1);
      bg.strokeRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, radius);
      bg.lineStyle(1.2, 0xb8963e, 0.5);
      bg.strokeRoundedRect(btnX - btnW / 2 + 3, btnY - btnH / 2 + 3, btnW - 6, btnH - 6, radius - 2);
    };
    const drawPressed = () => {
      bg.clear();
      bg.fillStyle(0x9a8a6a, 1);
      bg.fillRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, radius);
      bg.lineStyle(2, 0x5a3018, 0.9);
      bg.strokeRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, radius);
    };
    drawNormal();
    container.add(bg);

    const text = this.host.add.text(btnX, btnY, '牌型', {
      fontSize: '36px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#f0e8d8',
      strokeThickness: 2,
    }).setOrigin(0.5);
    container.add(text);

    const zone = this.host.add.zone(btnX, btnY, btnW, btnH).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => {
      drawHover();
    });
    zone.on('pointerout', () => {
      drawNormal();
    });
    // 防连点：80ms 的延迟打开期间用一次性锁拦截重复 pointerdown（原本靠 modal 非空兜底，
    // 双击落在延迟窗口内会重复播音/重复排程）。
    let pendingOpen = false;
    zone.on('pointerdown', () => {
      if (pendingOpen || this.host.handPatternModal) return;
      pendingOpen = true;
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      drawPressed();
      this.host.time.delayedCall(80, () => {
        pendingOpen = false;
        drawNormal();
        this.showHandPatternModal();
      });
    });
    container.add(zone);

    this.host.handPatternButton = container;
  }

  private createModalCloseButton(
    parent: Phaser.GameObjects.Container,
    x: number, y: number,
    onClick: () => void,
    zoneSize: number = 72,
  ): void {
    const text = this.host.add.text(x, y, '✕', {
      fontSize: '38px',
      fontFamily: FONT_FAMILY,
      color: '#7a5a3a',
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    const zone = this.host.add.zone(x, y, zoneSize, zoneSize)
      .setInteractive({ cursor: 'pointer' })
      .setDepth(DEPTH_OVERLAY_TEXT);
    zone.on('pointerover', () => text.setColor('#2a1008'));
    zone.on('pointerout', () => text.setColor('#7a5a3a'));
    zone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      onClick();
    });
    parent.add([text, zone]);
  }

  showHandPatternModal(): void {
    if (this.host.handPatternModal) return;

    const { width: sw, height: sh } = this.host.scale;
    // 加宽到 1040，让最长说明（“不小于5张点数连续牌，n为牌数”）34px 单行不溢出面板；
    // 高度 860 在 1080 画布内上下各留 110px（≥ 36px 安全边距）。
    const modalW = 1040;
    const modalH = 860;
    const modalX = (sw - modalW) / 2;
    const modalY = (sh - modalH) / 2;
    const pad = 24;
    const radius = 8;

    const container = this.host.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.host.handPatternModal = container;

    const overlay = this.host.add.graphics();
    overlay.fillStyle(0x000000, 0.7);
    overlay.fillRect(0, 0, sw, sh);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, sw, sh), Phaser.Geom.Rectangle.Contains);
    overlay.on('pointerdown', () => this.closeHandPatternModal());
    container.add(overlay);

    const panel = this.host.add.graphics();
    panel.fillStyle(0xf5f0e5, 0.97);
    panel.fillRoundedRect(modalX, modalY, modalW, modalH, radius);
    panel.lineStyle(2, 0x8a6830, 0.8);
    panel.strokeRoundedRect(modalX, modalY, modalW, modalH, radius);
    panel.lineStyle(1, 0xa89878, 0.3);
    panel.strokeRoundedRect(modalX + 4, modalY + 4, modalW - 8, modalH - 8, radius - 1);
    panel.setInteractive(new Phaser.Geom.Rectangle(modalX, modalY, modalW, modalH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    const titleY = modalY + 46;
    const title = this.host.add.text(modalX + modalW / 2, titleY, '牌型系数表', {
      fontSize: '48px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#e0d8c0',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(title);

    this.createModalCloseButton(container, modalX + modalW - 54, modalY + 50, () => this.closeHandPatternModal());

    const col1X = modalX + pad + 6;
    const col2X = col1X + 170;
    const col3X = col1X + 440;
    const headerY = modalY + 100;
    const headerStyle = { fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#4a2a10' } as const;

    const headerBg = this.host.add.graphics();
    headerBg.fillStyle(0xe0d8c8, 0.6);
    headerBg.fillRect(modalX + pad, headerY - 28, modalW - pad * 2, 56);
    container.add(headerBg);

    container.add(this.host.add.text(col1X, headerY, '牌型', headerStyle).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT));
    container.add(this.host.add.text(col2X, headerY, '系数', headerStyle).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT));
    container.add(this.host.add.text(col3X, headerY, '说明', headerStyle).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT));

    const divider = this.host.add.graphics();
    divider.lineStyle(1, 0xc8b898, 0.4);
    divider.lineBetween(modalX + pad, headerY + 30, modalX + modalW - pad, headerY + 30);
    container.add(divider);

    interface RowData {
      name: string;
      coeff: string;
      desc: string;
    }

    const rows: RowData[] = [
      { name: '单张', coeff: '×1', desc: '任意 1 张' },
      { name: '对子', coeff: '×1.2', desc: '同点 2 张' },
      { name: '三张', coeff: '×1.5', desc: '同点 3 张' },
      { name: '三带一', coeff: '×1.5', desc: '三张 + 1 单张' },
      { name: '三带二', coeff: '×2', desc: '三张 + 1 对子' },
      { name: '顺子', coeff: '2+(n-5)×0.5', desc: '不小于5张点数连续牌，n为牌数' },
      { name: '连对', coeff: '×2', desc: '连续对子，3 对起' },
      { name: '飞机', coeff: '×2.5', desc: '连续三张，2 组起' },
      { name: '飞机带单', coeff: '×2.5', desc: '飞机 + 等量单张' },
      { name: '飞机带对', coeff: '×2.5', desc: '飞机 + 等量对子' },
      { name: '炸弹', coeff: '×3', desc: '同点 4 张' },
      { name: '王炸', coeff: '×4', desc: '小王 + 大王' },
    ];

    const rowH = 54;
    const nameStyle = { fontSize: '34px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#2a1008' } as const;
    const coeffStyle = { fontSize: '34px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#4a2a10' } as const;
    const descStyle = { fontSize: '34px', fontFamily: FONT_FAMILY, color: '#5a4a30' } as const;

    const rowsTop = headerY + 40;
    rows.forEach((row, i) => {
      const y = rowsTop + i * rowH;
      const isOdd = i % 2 === 1;
      if (isOdd) {
        const rowBg = this.host.add.graphics();
        rowBg.fillStyle(0xe8e0d0, 0.5);
        rowBg.fillRect(modalX + pad, y - rowH / 2 + 2, modalW - pad * 2, rowH - 4);
        container.add(rowBg);
      }
      if (i > 0) {
        const rowDivider = this.host.add.graphics();
        rowDivider.lineStyle(1, 0xd0c8b8, 0.25);
        rowDivider.lineBetween(modalX + pad, y - rowH / 2, modalX + modalW - pad, y - rowH / 2);
        container.add(rowDivider);
      }

      container.add(this.host.add.text(col1X, y, row.name, nameStyle).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT));
      container.add(this.host.add.text(col2X, y, row.coeff, coeffStyle).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT));
      container.add(this.host.add.text(col3X, y, row.desc, descStyle).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT));
    });

    // 最后一行底 = rowsTop + (n-1)*rowH + rowH/2；页脚分隔线再留 14px
    const footerY = rowsTop + (rows.length - 1) * rowH + rowH / 2 + 14;
    const footerDivider = this.host.add.graphics();
    footerDivider.lineStyle(1, 0xc8b898, 0.4);
    footerDivider.lineBetween(modalX + pad, footerY, modalX + modalW - pad, footerY);
    container.add(footerDivider);

    const noteStyle = { fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#5a4a30' } as const;
    const note2 = this.host.add.text(modalX + pad + 6, footerY + 28, '清空手牌时伤害×5', noteStyle)
      .setOrigin(0, 0).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(note2);

    container.setAlpha(0);
    this.host.tweens.add({
      targets: container,
      alpha: 1,
      duration: 200,
      ease: 'Sine.easeOut',
    });
  }

  closeHandPatternModal(): void {
    if (!this.host.handPatternModal) return;
    this.host.tweens.add({
      targets: this.host.handPatternModal,
      alpha: 0,
      duration: 150,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.host.handPatternModal?.destroy();
        this.host.handPatternModal = null;
      },
    });
  }

  createSettingsButton(w: number, _h: number): void {
    const ctrl = this.getTopRightControls(w);
    const btnX = ctrl.gearX;
    const btnY = ctrl.gearY;
    const btnSize = ctrl.gearSize;

    const container = this.host.add.container(0, 0).setDepth(DEPTH_UI);

    const bg = this.host.add.graphics();
    const drawNormal = () => {
      bg.clear();
      bg.fillStyle(0xf0e8d4, 0.9);
      bg.fillCircle(btnX, btnY, btnSize / 2);
      bg.lineStyle(1.5, 0x8a6030, 0.7);
      bg.strokeCircle(btnX, btnY, btnSize / 2);
    };
    const drawHover = () => {
      bg.clear();
      bg.fillStyle(0xe0d0b0, 1);
      bg.fillCircle(btnX, btnY, btnSize / 2);
      bg.lineStyle(2, 0x6a4020, 0.9);
      bg.strokeCircle(btnX, btnY, btnSize / 2);
    };
    drawNormal();
    container.add(bg);

    const gearGfx = this.host.add.graphics();
    gearGfx.setPosition(btnX, btnY);
    const drawGear = () => {
      gearGfx.clear();
      const innerR = 16;
      const outerR = 20;
      const teethCount = 8;
      const steps = teethCount * 2;
      gearGfx.fillStyle(0x2a1008, 1);
      gearGfx.beginPath();
      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? outerR : innerR;
        const px = Math.cos(angle) * r;
        const py = Math.sin(angle) * r;
        if (i === 0) gearGfx.moveTo(px, py);
        else gearGfx.lineTo(px, py);
      }
      gearGfx.closePath();
      gearGfx.fillPath();
      gearGfx.fillStyle(0xf0e8d4, 1);
      gearGfx.fillCircle(0, 0, 5);
    };
    drawGear();
    container.add(gearGfx);

    const zone = this.host.add.zone(btnX, btnY, btnSize + 12, btnSize + 12).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => {
      drawHover();
      this.host.tweens.add({
        targets: gearGfx,
        angle: 90,
        duration: 200,
        ease: 'Sine.easeOut',
      });
    });
    zone.on('pointerout', () => {
      drawNormal();
      this.host.tweens.add({
        targets: gearGfx,
        angle: 0,
        duration: 200,
        ease: 'Sine.easeOut',
      });
    });
    // 打开/关闭均为同步判定（showSettingsPanel/closeSettingsPanel 内部也有非空守卫），
    // 面板打开后由全屏 dismissOverlay 接管点击外部关闭，不会重入打开。
    zone.on('pointerdown', () => {
      if (this.host.settingsPanel) {
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        this.closeSettingsPanel();
        return;
      }
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.showSettingsPanel();
    });
    container.add(zone);

    this.host.settingsButton = container;
  }

  /**
   * 设置下拉（右上齿轮下方）。
   * 坐标区间复核（逻辑画布固定 2400×1080；1280×600 视口下 FIT 缩放，逻辑坐标不变）：
   *   牌型按钮 x∈[2050,2230] y∈[42,118]；齿轮 x∈[2248,2336] y∈[36,124]；
   *   下拉面板 x∈[1916,2336] y∈[140,428]（宽 420、高 12×2 + 88×3 = 288）：
   *     - 与齿轮/牌型按钮 y 间隔 16px；
   *     - 与敌方名字/血条（x∈[64,596] y∈[6,88]）x 间隔 1320px；
   *     - 与角色条（y∈[600,738]）、出牌/提示按钮（y∈[720,800]）、玩家手牌（y≥864）无 y 交集。
   */
  showSettingsPanel(): void {
    if (this.host.settingsPanel) return;

    const { width: sw, height: sh } = this.host.scale;
    const insets = getSafeInsets();
    const safeBottom = Math.max(36, insets.bottom);
    const ctrl = this.getTopRightControls(sw);
    const panelW = 420;
    const radius = 14;
    const itemH = 88;
    const pad = 12;
    const itemCount = 3;
    const panelH = pad * 2 + itemH * itemCount;
    const rightEdge = ctrl.gearRight;
    const panelLeft = rightEdge - panelW;
    let panelTop = ctrl.gearY + ctrl.gearSize / 2 + 16;
    // 极端小画布：贴底安全边距，不溢出
    if (panelTop + panelH > sh - safeBottom) {
      panelTop = Math.max(Math.max(36, insets.top), sh - safeBottom - panelH);
    }
    const rowLeft = panelLeft + 10;
    const rowW = panelW - 20;
    const centerX = panelLeft + panelW / 2;

    const container = this.host.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.host.settingsPanel = container;

    const dismissOverlay = this.host.add.graphics();
    dismissOverlay.fillStyle(0x000000, 0.01);
    dismissOverlay.fillRect(0, 0, sw, sh);
    dismissOverlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, sw, sh), Phaser.Geom.Rectangle.Contains);
    dismissOverlay.on('pointerdown', () => this.closeSettingsPanel());
    container.add(dismissOverlay);

    // 柔和投影：低透明度多层向下扩散
    const shadow = this.host.add.graphics();
    shadow.fillStyle(0x000000, 0.05);
    shadow.fillRoundedRect(panelLeft - 10, panelTop + 5, panelW + 20, panelH + 18, radius + 10);
    shadow.fillStyle(0x000000, 0.07);
    shadow.fillRoundedRect(panelLeft - 5, panelTop + 7, panelW + 10, panelH + 12, radius + 6);
    shadow.fillStyle(0x000000, 0.09);
    shadow.fillRoundedRect(panelLeft - 1, panelTop + 9, panelW + 2, panelH + 6, radius + 2);
    container.add(shadow);

    // 面板：深檀底 + 双层金边
    const panel = this.host.add.graphics();
    panel.fillStyle(0x1c1008, 0.985);
    panel.fillRoundedRect(panelLeft, panelTop, panelW, panelH, radius);
    panel.lineStyle(2, 0xc8a050, 0.95);
    panel.strokeRoundedRect(panelLeft, panelTop, panelW, panelH, radius);
    panel.lineStyle(1.2, 0xd4a843, 0.45);
    panel.strokeRoundedRect(panelLeft + 5, panelTop + 5, panelW - 10, panelH - 10, radius - 4);
    panel.setInteractive(new Phaser.Geom.Rectangle(panelLeft, panelTop, panelW, panelH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    // 行间细分隔线（位于 hover 底板之下）
    for (let i = 1; i < itemCount; i++) {
      const dividerY = panelTop + pad + i * itemH;
      const divider = this.host.add.graphics();
      divider.lineStyle(1, 0xc8a050, 0.32);
      divider.lineBetween(rowLeft + 14, dividerY, rowLeft + rowW - 14, dividerY);
      container.add(divider);
    }

    type IconKind = 'volume' | 'speed' | 'home';
    // 线性图标（Graphics 手绘，不依赖字体是否包含 ♪ / ▶ / ⌂ 等字形）
    const paintIcon = (g: Phaser.GameObjects.Graphics, kind: IconKind, color: number): void => {
      g.clear();
      g.fillStyle(color, 1);
      g.lineStyle(3, color, 1);
      if (kind === 'volume') {
        // 喇叭 + 两道声波
        g.fillRect(-16, -6, 8, 12);
        g.beginPath();
        g.moveTo(-8, -6);
        g.lineTo(2, -15);
        g.lineTo(2, 15);
        g.lineTo(-8, 6);
        g.closePath();
        g.fillPath();
        g.lineStyle(2.5, color, 0.95);
        g.beginPath();
        g.arc(3, 0, 8, -Math.PI * 0.3, Math.PI * 0.3, false);
        g.strokePath();
        g.beginPath();
        g.arc(3, 0, 15, -Math.PI * 0.3, Math.PI * 0.3, false);
        g.strokePath();
      } else if (kind === 'speed') {
        // 双三角快进
        g.fillTriangle(-15, -12, -15, 12, -1, 0);
        g.fillTriangle(1, -12, 1, 12, 15, 0);
      } else {
        // 屋顶 + 屋身 + 门
        g.lineBetween(-17, -1, 0, -15);
        g.lineBetween(0, -15, 17, -1);
        g.strokeRect(-12, -1, 24, 16);
        g.fillStyle(color, 1);
        g.fillRect(-3, 5, 6, 10);
      }
    };

    const createRow = (
      index: number,
      kind: IconKind,
      label: string,
      onActivate: (labelText: Phaser.GameObjects.Text) => void,
    ): void => {
      const centerY = panelTop + pad + index * itemH + itemH / 2;
      const top = centerY - itemH / 2;

      // hover 高亮底板（默认隐藏）
      const hover = this.host.add.graphics().setAlpha(0);
      hover.fillStyle(0x3d2712, 0.96);
      hover.fillRoundedRect(rowLeft, top + 4, rowW, itemH - 8, 10);
      hover.lineStyle(1.5, 0xc8a050, 0.8);
      hover.strokeRoundedRect(rowLeft, top + 4, rowW, itemH - 8, 10);
      hover.fillStyle(0xd4a843, 0.95);
      hover.fillRoundedRect(rowLeft + 6, centerY - 18, 4, 36, 2);
      container.add(hover);

      const iconCx = rowLeft + 44;
      const iconPlate = this.host.add.graphics();
      const drawPlate = (hovered: boolean): void => {
        iconPlate.clear();
        iconPlate.fillStyle(hovered ? 0x4a2e16 : 0x2a1a0f, 0.96);
        iconPlate.fillCircle(iconCx, centerY, 23);
        iconPlate.lineStyle(hovered ? 2 : 1.5, hovered ? 0xffe9b0 : 0xc8a050, hovered ? 1 : 0.65);
        iconPlate.strokeCircle(iconCx, centerY, 23);
      };
      drawPlate(false);
      container.add(iconPlate);

      const icon = this.host.add.graphics();
      icon.setPosition(iconCx, centerY);
      paintIcon(icon, kind, 0xd4a843);
      container.add(icon);

      const labelText = this.host.add.text(rowLeft + 82, centerY, label, {
        fontSize: '32px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#f2e6c8',
        stroke: '#120800',
        strokeThickness: 3,
      }).setOrigin(0, 0.5).setDepth(DEPTH_OVERLAY_TEXT);
      container.add(labelText);

      const zone = this.host.add.zone(centerX, centerY, rowW, itemH)
        .setInteractive({ cursor: 'pointer' }).setDepth(DEPTH_OVERLAY_TEXT);
      const setHover = (hovered: boolean): void => {
        hover.setAlpha(hovered ? 1 : 0);
        drawPlate(hovered);
        paintIcon(icon, kind, hovered ? 0xffe9b0 : 0xd4a843);
        labelText.setColor(hovered ? '#fff3d4' : '#f2e6c8');
      };
      zone.on('pointerover', () => setHover(true));
      zone.on('pointerout', () => setHover(false));
      zone.on('pointerdown', () => {
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        onActivate(labelText);
      });
      container.add(zone);
    };

    // ── 第 1 行：音量设置 ──
    createRow(0, 'volume', '音量设置', () => {
      this.closeSettingsPanel();
      this.showVolumeSettings();
    });

    // ── 第 2 行：动画速度（循环切换 1× → 1.5× → 2× → 3×） ──
    createRow(1, 'speed', animationSpeedRowLabel(getAnimationSpeed()), (labelText) => {
      const next = nextAnimationSpeed(getAnimationSpeed());
      setAnimationSpeed(next);
      // 立即生效：tweens 与计时器统一按新倍率运行（与 MenuScene 共享同一设置）
      applyAnimationSpeed(this.scene);
      labelText.setText(animationSpeedRowLabel(next));
    });

    // ── 第 3 行：返回主菜单 ──
    createRow(2, 'home', '返回主菜单', () => {
      this.showReturnConfirmModal();
    });

    container.setAlpha(0);
    this.host.tweens.add({
      targets: container,
      alpha: 1,
      duration: 120,
      ease: 'Sine.easeOut',
    });
  }

  closeSettingsPanel(): void {
    if (!this.host.settingsPanel) return;
    this.host.tweens.add({
      targets: this.host.settingsPanel,
      alpha: 0,
      duration: 100,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.host.settingsPanel?.destroy();
        this.host.settingsPanel = null;
      },
    });
  }

  showVolumeSettings(): void {
    if (this.host.volumeSettingsModal) return;

    const { width: sw, height: sh } = this.host.scale;
    const modalW = 560;
    const modalH = 410;
    const modalX = (sw - modalW) / 2;
    const modalY = (sh - modalH) / 2;
    const radius = 12;
    const pad = 28;

    const container = this.host.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.host.volumeSettingsModal = container;

    const overlay = this.host.add.graphics();
    overlay.fillStyle(0x000000, 0.7);
    overlay.fillRect(0, 0, sw, sh);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, sw, sh), Phaser.Geom.Rectangle.Contains);
    container.add(overlay);

    const panel = this.host.add.graphics();
    panel.fillStyle(0xf2ead8, 0.95);
    panel.fillRoundedRect(modalX, modalY, modalW, modalH, radius);
    panel.lineStyle(1.5, 0x8a6830, 0.7);
    panel.strokeRoundedRect(modalX, modalY, modalW, modalH, radius);
    panel.setInteractive(new Phaser.Geom.Rectangle(modalX, modalY, modalW, modalH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    const topGoldLine = this.host.add.graphics();
    topGoldLine.fillGradientStyle(0xc8a040, 0xc8a040, 0x8a6830, 0x8a6830, 0.8);
    topGoldLine.fillRoundedRect(modalX + 16, modalY, modalW - 32, 2, 1);
    container.add(topGoldLine);

    const titleY = modalY + 48;
    const title = this.host.add.text(modalX + modalW / 2, titleY, '音量设置', {
      fontSize: '40px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#e0d8c0',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(title);

    const titleDivider = this.host.add.graphics();
    titleDivider.lineStyle(1, 0xd4c498, 0.5);
    titleDivider.lineBetween(modalX + pad, titleY + 30, modalX + modalW - pad, titleY + 30);
    container.add(titleDivider);

    // 关闭按钮 72×72（触控目标达标），✕ 字号 36px
    const closeBtnW = 72;
    const closeBtnH = 72;
    const closeBtnX = modalX + modalW - closeBtnW / 2 - 16;
    const closeBtnY = modalY + 50;
    const closeBtnGfx = this.host.add.graphics();
    closeBtnGfx.fillStyle(0xf5f0e5, 0.9);
    closeBtnGfx.fillRoundedRect(closeBtnX - closeBtnW / 2, closeBtnY - closeBtnH / 2, closeBtnW, closeBtnH, 8);
    closeBtnGfx.lineStyle(1.5, 0x8a6830, 0.8);
    closeBtnGfx.strokeRoundedRect(closeBtnX - closeBtnW / 2, closeBtnY - closeBtnH / 2, closeBtnW, closeBtnH, 8);
    container.add(closeBtnGfx);

    const closeText = this.host.add.text(closeBtnX, closeBtnY, '✕', {
      fontSize: '36px',
      fontFamily: FONT_FAMILY,
      color: '#7a5a3a',
      stroke: '#f5f0e2',
      strokeThickness: 1,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    const closeZone = this.host.add.zone(closeBtnX, closeBtnY, closeBtnW, closeBtnH)
      .setInteractive({ cursor: 'pointer' }).setDepth(DEPTH_OVERLAY_TEXT);
    closeZone.on('pointerover', () => {
      closeBtnGfx.clear();
      closeBtnGfx.fillStyle(0xe8d8b8, 1);
      closeBtnGfx.fillRoundedRect(closeBtnX - closeBtnW / 2, closeBtnY - closeBtnH / 2, closeBtnW, closeBtnH, 8);
      closeBtnGfx.lineStyle(2, 0x6a4020, 0.9);
      closeBtnGfx.strokeRoundedRect(closeBtnX - closeBtnW / 2, closeBtnY - closeBtnH / 2, closeBtnW, closeBtnH, 8);
      closeText.setColor('#2a1008');
    });
    closeZone.on('pointerout', () => {
      closeBtnGfx.clear();
      closeBtnGfx.fillStyle(0xf5f0e5, 0.9);
      closeBtnGfx.fillRoundedRect(closeBtnX - closeBtnW / 2, closeBtnY - closeBtnH / 2, closeBtnW, closeBtnH, 8);
      closeBtnGfx.lineStyle(1.5, 0x8a6830, 0.8);
      closeBtnGfx.strokeRoundedRect(closeBtnX - closeBtnW / 2, closeBtnY - closeBtnH / 2, closeBtnW, closeBtnH, 8);
      closeText.setColor('#7a5a3a');
    });
    closeZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.closeVolumeSettings();
    });
    container.add([closeText, closeZone]);

    const settings = loadAudioSettings();

    const trackW = 380;
    const sliderX = modalX + (modalW - trackW) / 2;
    const labelX = sliderX;
    // 每行间距 96px：标签 30px + 轨道/手柄 + 64px 触控热区，相邻行热区不重叠
    const bgmSliderY = titleY + 96;
    const sfxSliderY = bgmSliderY + 96;
    const voiceSliderY = sfxSliderY + 96;

    createVolumeSlider(
      this.scene, container, labelX, bgmSliderY, sliderX, trackW,
      '音乐音量', settings.bgmVolume,
      (value) => {
        const newSettings = loadAudioSettings();
        newSettings.bgmVolume = value;
        saveAudioSettings(newSettings);
        GameAudioManager.setBgmVolume(value);
      }
    );

    createVolumeSlider(
      this.scene, container, labelX, sfxSliderY, sliderX, trackW,
      '音效音量', settings.sfxVolume,
      (value) => {
        const newSettings = loadAudioSettings();
        newSettings.sfxVolume = value;
        saveAudioSettings(newSettings);
        GameAudioManager.setSfxVolume(value);
      }
    );

    createVolumeSlider(
      this.scene, container, labelX, voiceSliderY, sliderX, trackW,
      '配音音量', settings.voiceVolume,
      (value) => {
        const newSettings = loadAudioSettings();
        newSettings.voiceVolume = value;
        saveAudioSettings(newSettings);
        GameAudioManager.setVoiceVolume(value);
        VoiceManager.reloadSettings();
      }
    );

    container.setAlpha(0);
    this.host.tweens.add({
      targets: container,
      alpha: 1,
      duration: 200,
      ease: 'Sine.easeOut',
    });
  }

  closeVolumeSettings(): void {
    if (!this.host.volumeSettingsModal) return;
    this.host.tweens.add({
      targets: this.host.volumeSettingsModal,
      alpha: 0,
      duration: 150,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.host.volumeSettingsModal?.destroy();
        this.host.volumeSettingsModal = null;
      },
    });
  }

  showReturnConfirmModal(): void {
    if (this.host.returnConfirmModal) return;

    const { width: sw, height: sh } = this.host.scale;
    const modalW = 560;
    const modalH = 310;
    const modalX = (sw - modalW) / 2;
    const modalY = (sh - modalH) / 2;
    const radius = 12;

    const container = this.host.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.host.returnConfirmModal = container;

    const overlay = this.host.add.graphics();
    overlay.fillStyle(0x000000, 0.7);
    overlay.fillRect(0, 0, sw, sh);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, sw, sh), Phaser.Geom.Rectangle.Contains);
    container.add(overlay);

    const panel = this.host.add.graphics();
    panel.fillStyle(0xf5f0e5, 0.97);
    panel.fillRoundedRect(modalX, modalY, modalW, modalH, radius);
    panel.lineStyle(2, 0x8a6830, 0.8);
    panel.strokeRoundedRect(modalX, modalY, modalW, modalH, radius);
    panel.setInteractive(new Phaser.Geom.Rectangle(modalX, modalY, modalW, modalH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    const title = this.host.add.text(modalX + modalW / 2, modalY + 68, '确认返回主菜单？', {
      fontSize: '40px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#f0e8d8',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(title);

    const subtitle = this.host.add.text(modalX + modalW / 2, modalY + 122, '当前对局进度将丢失', {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#8a4020',
      stroke: '#f5f0e2',
      strokeThickness: 2,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(subtitle);

    const btnW = 200;
    const btnH = 72;
    const btnY = modalY + 226;

    const cancelBtnX = modalX + modalW / 2 - 120;
    const cancelBg = this.host.add.graphics();
    cancelBg.fillStyle(0xe8dcc8, 1);
    cancelBg.fillRoundedRect(cancelBtnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 8);
    cancelBg.lineStyle(1.5, 0x8a6830, 0.6);
    cancelBg.strokeRoundedRect(cancelBtnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 8);
    container.add(cancelBg);

    const cancelText = this.host.add.text(cancelBtnX, btnY, '取消', {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#5a4a30',
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(cancelText);

    const cancelZone = this.host.add.zone(cancelBtnX, btnY, btnW, btnH)
      .setInteractive({ cursor: 'pointer' }).setDepth(DEPTH_OVERLAY_TEXT);
    cancelZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.closeReturnConfirmModal();
    });
    container.add(cancelZone);

    const confirmBtnX = modalX + modalW / 2 + 120;
    const confirmBg = this.host.add.graphics();
    confirmBg.fillStyle(0xc8a878, 1);
    confirmBg.fillRoundedRect(confirmBtnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 8);
    confirmBg.lineStyle(1.5, 0x8a6030, 0.8);
    confirmBg.strokeRoundedRect(confirmBtnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 8);
    container.add(confirmBg);

    const confirmText = this.host.add.text(confirmBtnX, btnY, '确认', {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#1a0a04',
      stroke: '#e8dcc8',
      strokeThickness: 2,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(confirmText);

    const confirmZone = this.host.add.zone(confirmBtnX, btnY, btnW, btnH)
      .setInteractive({ cursor: 'pointer' }).setDepth(DEPTH_OVERLAY_TEXT);
    confirmZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.closeReturnConfirmModal();
      this.closeSettingsPanel();
      this.host.cameras.main.fadeOut(400, 0, 0, 0);
      this.host.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.host.scene.start('MenuScene');
      });
    });
    container.add(confirmZone);

    container.setAlpha(0);
    this.host.tweens.add({
      targets: container,
      alpha: 1,
      duration: 150,
      ease: 'Sine.easeOut',
    });
  }

  closeReturnConfirmModal(): void {
    if (!this.host.returnConfirmModal) return;
    this.host.tweens.add({
      targets: this.host.returnConfirmModal,
      alpha: 0,
      duration: 100,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.host.returnConfirmModal?.destroy();
        this.host.returnConfirmModal = null;
      },
    });
  }
}
