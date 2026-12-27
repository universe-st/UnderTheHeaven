import Phaser from 'phaser';
import { FONT_FAMILY, DEPTH_BG, DEPTH_BG_BORDER, DEPTH_OVERLAY, DEPTH_OVERLAY_TEXT, DEPTH_UI } from '../constants/Layout';
import { computeTitlePlateLayout, layoutDisabledButtonContent } from './uiFactoryPure';

const DARK_BG_COLOR = 0x1a0f05;
const BORDER_COLOR = 0x6a4a2a;
const ACCENT_COLOR = 0xb89040;
const ACCENT_BRIGHT_COLOR = 0xd4a843;
const PANEL_BG_COLOR = 0x1a0f05;
/** 禁用按钮：深檀近不透明底 + 暗金描边 + 可读的次要文字（不用 alpha 叠亮背景发灰） */
const DISABLED_BUTTON_BG = 0x241509;
const DISABLED_BUTTON_TOP = 0x3a2410;
const DISABLED_BUTTON_STROKE = 0x8a6a3c;
const DISABLED_BUTTON_INNER = 0x5a4030;
const DISABLED_TEXT_COLOR = '#c8b48a';
const DISABLED_TEXT_STROKE = '#140b04';
const DISABLED_HINT_COLOR = '#b39c72';

export interface ButtonConfig {
  w?: number;
  h?: number;
  radius?: number;
  textStyle?: Phaser.Types.GameObjects.Text.TextStyle;
  normalBg?: number;
  normalStroke?: number;
  hoverBg?: number;
  hoverStroke?: number;
  pressedBg?: number;
  pressedStroke?: number;
  /** 是否在四角绘制回纹式角饰（用于强调主 CTA，默认关闭） */
  corners?: boolean;
}

export interface DisabledButtonOptions {
  /** 标签前的小图标（与普通按钮 `${icon}  ${label}` 的写法一致） */
  icon?: string;
  /** 状态说明（如「暂无存档」）：同排放得下时跟在标签右侧，放不下自动上下堆叠 */
  hint?: string;
  radius?: number;
  fontSize?: string;
  hintFontSize?: string;
  /** 主标签文字样式覆盖（默认已含禁用态可读配色） */
  textStyle?: Phaser.Types.GameObjects.Text.TextStyle;
  /** 状态说明文字样式覆盖 */
  hintStyle?: Phaser.Types.GameObjects.Text.TextStyle;
}

const DEFAULT_BUTTON: Required<ButtonConfig> = {
  w: 340, h: 80, radius: 6,
  textStyle: {
    fontSize: '36px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
    color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3,
  },
  normalBg: 0x5a3018, normalStroke: 0xc8a050,
  hoverBg: 0x6b3820, hoverStroke: 0xe8d5a3,
  pressedBg: 0x3a2010, pressedStroke: 0xa08040,
  corners: false,
};

export class UIFactory {
  static darkBg(scene: Phaser.Scene, w: number, h: number): void {
    const bg = scene.add.graphics();
    bg.fillStyle(DARK_BG_COLOR, 1);
    bg.fillRect(0, 0, w, h);
    bg.setDepth(DEPTH_BG);
  }

  static darkBgWithBorder(scene: Phaser.Scene, w: number, h: number, borderPadding: number = 16): void {
    UIFactory.darkBg(scene, w, h);
    const border = scene.add.graphics();
    border.setDepth(DEPTH_BG_BORDER);
    border.lineStyle(1, BORDER_COLOR, 0.3);
    border.strokeRect(borderPadding, borderPadding, w - borderPadding * 2, h - borderPadding * 2);
  }

  static darkBgWithCenteredLines(scene: Phaser.Scene, w: number, h: number): void {
    UIFactory.darkBgWithBorder(scene, w, h, 20);
    const line = scene.add.graphics();
    line.setDepth(DEPTH_BG_BORDER);
    line.lineStyle(1, 0x3a2010, 0.3);
    line.lineBetween(0, h * 0.5, w, h * 0.5);
    line.lineBetween(w * 0.5, 0, w * 0.5, h);
  }

  static imageBg(scene: Phaser.Scene, w: number, h: number, textureKey: string): Phaser.GameObjects.Image {
    const img = scene.add.image(w / 2, h / 2, textureKey);
    img.setDepth(DEPTH_BG);
    const scaleX = w / img.width;
    const scaleY = h / img.height;
    img.setScale(Math.max(scaleX, scaleY));
    return img;
  }

  static divider(scene: Phaser.Scene, cx: number, cy: number, half: number = 140): void {
    const gfx = scene.add.graphics();
    gfx.lineStyle(1, ACCENT_COLOR, 0.5);
    gfx.lineBetween(cx - half, cy, cx - 16, cy);
    gfx.lineBetween(cx + 16, cy, cx + half, cy);
    gfx.fillStyle(ACCENT_BRIGHT_COLOR, 0.7);
    gfx.fillCircle(cx, cy, 3);
    gfx.lineStyle(1, ACCENT_COLOR, 0.3);
    gfx.lineBetween(cx - half - 16, cy, cx - half, cy);
    gfx.lineBetween(cx + half, cy, cx + half + 16, cy);
  }

  static panel(
    scene: Phaser.Scene,
    px: number, py: number, pw: number, ph: number,
    title?: string, options?: { radius?: number; bgAlpha?: number; titleFontSize?: string }
  ): void {
    const radius = options?.radius ?? 10;
    const bgAlpha = options?.bgAlpha ?? 0.8;
    const titleFontSize = options?.titleFontSize ?? '30px';

    const gfx = scene.add.graphics();
    gfx.fillStyle(PANEL_BG_COLOR, bgAlpha);
    gfx.fillRoundedRect(px, py, pw, ph, radius);
    gfx.lineStyle(1.5, ACCENT_COLOR, 0.55);
    gfx.strokeRoundedRect(px, py, pw, ph, radius);
    gfx.lineStyle(1, 0x5a4030, 0.2);
    gfx.strokeRoundedRect(px + 3, py + 3, pw - 6, ph - 6, radius - 2);

    if (title) {
      // 先创建标题文字并实测宽高，再据此计算底板（绝不再按字符数硬算宽度 / 固定 32px 高度裁字）
      const titleText = scene.add.text(px, py, title, {
        fontSize: titleFontSize,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#e0b050',
      }).setOrigin(0, 0.5);
      const layout = computeTitlePlateLayout(px, py, pw, titleText.width, titleText.height);
      titleText.setPosition(layout.textX, layout.textY);

      const labelBg = scene.add.graphics();
      labelBg.fillStyle(PANEL_BG_COLOR, 0.9);
      labelBg.fillRoundedRect(layout.x, layout.y, layout.width, layout.height, layout.radius);
      labelBg.lineStyle(1, ACCENT_COLOR, 0.4);
      labelBg.strokeRoundedRect(layout.x, layout.y, layout.width, layout.height, layout.radius);
      // 底板后创建，需把标题文字提回最上层
      scene.children.bringToTop(titleText);
    }
  }

  /**
   * 创建带强制中文换行的文本。
   * 中文没有空格，Phaser 默认 wordWrap 按「词」（空格）切分，整段中文会被当成
   * 一个词而不换行、直接溢出；本方法始终启用 useAdvancedWrap（按字符测量换行）。
   * 新增任何需要换行的中文文本必须使用本方法，禁止手写 wordWrap。
   */
  static wrappedText(
    scene: Phaser.Scene,
    x: number, y: number,
    content: string,
    style: Phaser.Types.GameObjects.Text.TextStyle,
    wrapWidth: number,
  ): Phaser.GameObjects.Text {
    return scene.add.text(x, y, content, {
      ...style,
      wordWrap: { width: wrapWidth, useAdvancedWrap: true },
    });
  }

  static titleFrame(scene: Phaser.Scene, cx: number, cy: number, w: number, h: number): void {
    const gfx = scene.add.graphics();
    const hw = w / 2;
    const hh = h / 2;
    const corner = 24;

    gfx.lineStyle(2, 0xb48c3c, 0.5);
    gfx.strokeRect(cx - hw, cy - hh, w, h);

    const inset = 5;
    gfx.lineStyle(1, 0xb48c3c, 0.2);
    gfx.strokeRect(cx - hw + inset, cy - hh + inset, w - inset * 2, h - inset * 2);

    gfx.lineStyle(2, ACCENT_BRIGHT_COLOR, 0.75);
    gfx.lineBetween(cx - hw, cy - hh + corner, cx - hw, cy - hh);
    gfx.lineBetween(cx - hw, cy - hh, cx - hw + corner, cy - hh);
    gfx.lineBetween(cx + hw - corner, cy - hh, cx + hw, cy - hh);
    gfx.lineBetween(cx + hw, cy - hh, cx + hw, cy - hh + corner);
    gfx.lineBetween(cx - hw, cy + hh - corner, cx - hw, cy + hh);
    gfx.lineBetween(cx - hw, cy + hh, cx - hw + corner, cy + hh);
    gfx.lineBetween(cx + hw - corner, cy + hh, cx + hw, cy + hh);
    gfx.lineBetween(cx + hw, cy + hh, cx + hw, cy + hh - corner);
  }

  /**
   * 禁用态按钮：与普通按钮同尺寸/同位置，深檀近不透明底 + 暗金描边 + 可读的次要文字，
   * 不使用 0.5 alpha（叠在明亮背景上会发灰发白）。不创建任何交互热区，点击不会触发回调。
   * 可带一行状态说明（opts.hint），由 layoutDisabledButtonContent 决定同行或堆叠。
   */
  static disabledButton(
    scene: Phaser.Scene,
    x: number, y: number, w: number, h: number,
    label: string,
    options?: DisabledButtonOptions
  ): Phaser.GameObjects.Container {
    const radius = options?.radius ?? 6;
    const container = scene.add.container(0, 0).setDepth(DEPTH_UI);

    const gfx = scene.add.graphics();
    gfx.fillStyle(DISABLED_BUTTON_BG, 0.97);
    gfx.fillRoundedRect(x - w / 2, y - h / 2, w, h, radius);
    // 顶部微亮层次（与普通按钮同构，但整体保持深色不透明观感）
    gfx.fillStyle(DISABLED_BUTTON_TOP, 0.5);
    gfx.fillRoundedRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, h / 2 - 2, {
      tl: Math.max(0, radius - 2), tr: Math.max(0, radius - 2), bl: 0, br: 0,
    });
    gfx.lineStyle(1.5, DISABLED_BUTTON_STROKE, 0.95);
    gfx.strokeRoundedRect(x - w / 2, y - h / 2, w, h, radius);
    gfx.lineStyle(1, DISABLED_BUTTON_INNER, 0.55);
    gfx.strokeRoundedRect(x - w / 2 + 4, y - h / 2 + 4, w - 8, h - 8, Math.max(0, radius - 2));
    container.add(gfx);

    const mainContent = options?.icon ? `${options.icon}  ${label}` : label;
    const mainText = scene.add.text(0, 0, mainContent, {
      fontSize: options?.fontSize ?? '36px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: DISABLED_TEXT_COLOR,
      stroke: DISABLED_TEXT_STROKE,
      strokeThickness: 2,
      ...(options?.textStyle ?? {}),
    }).setOrigin(0, 0.5);

    let hintText: Phaser.GameObjects.Text | null = null;
    if (options?.hint) {
      hintText = scene.add.text(0, 0, options.hint, {
        fontSize: options?.hintFontSize ?? '26px',
        fontFamily: FONT_FAMILY,
        color: DISABLED_HINT_COLOR,
        stroke: DISABLED_TEXT_STROKE,
        strokeThickness: 1,
        ...(options?.hintStyle ?? {}),
      }).setOrigin(0, 0.5);
    }

    const layout = layoutDisabledButtonContent({
      buttonW: w,
      buttonH: h,
      mainW: mainText.width,
      mainH: mainText.height,
      hintW: hintText?.width ?? 0,
      hintH: hintText?.height ?? 0,
    });
    mainText.setPosition(x + layout.mainX, y + layout.mainY);
    if (hintText) hintText.setPosition(x + layout.hintX, y + layout.hintY);

    container.add(mainText);
    if (hintText) container.add(hintText);

    // 禁用态：无 setInteractive 热区，点击不会触发任何回调
    container.setData('disabled', true);
    return container;
  }

  static button(
    scene: Phaser.Scene,
    x: number, y: number, icon: string, label: string,
    callback: () => void,
    config?: ButtonConfig
  ): Phaser.GameObjects.Container {
    const cfg = { ...DEFAULT_BUTTON, ...config };
    const container = scene.add.container(0, 0).setDepth(DEPTH_UI);

    const gfx = scene.add.graphics();
    const drawNormal = () => {
      gfx.clear();
      gfx.fillStyle(cfg.normalBg, 1);
      gfx.fillRoundedRect(x - cfg.w / 2, y - cfg.h / 2, cfg.w, cfg.h, cfg.radius);
      gfx.fillStyle(cfg.normalBg + 0x201000, 0.35);
      gfx.fillRoundedRect(x - cfg.w / 2 + 2, y - cfg.h / 2 + 2, cfg.w - 4, cfg.h / 2 - 2, { tl: 5, tr: 5, bl: 0, br: 0 });
      gfx.lineStyle(1.5, cfg.normalStroke, 0.85);
      gfx.strokeRoundedRect(x - cfg.w / 2, y - cfg.h / 2, cfg.w, cfg.h, cfg.radius);
      if (cfg.corners) drawCornerAccents(cfg.normalStroke, 0.9);
    };
    const drawHover = () => {
      gfx.clear();
      gfx.fillStyle(cfg.hoverBg, 1);
      gfx.fillRoundedRect(x - cfg.w / 2, y - cfg.h / 2, cfg.w, cfg.h, cfg.radius);
      gfx.fillStyle(cfg.hoverBg + 0x101000, 0.45);
      gfx.fillRoundedRect(x - cfg.w / 2 + 2, y - cfg.h / 2 + 2, cfg.w - 4, cfg.h / 2 - 2, { tl: 5, tr: 5, bl: 0, br: 0 });
      gfx.lineStyle(2, cfg.hoverStroke, 1);
      gfx.strokeRoundedRect(x - cfg.w / 2, y - cfg.h / 2, cfg.w, cfg.h, cfg.radius);
      gfx.lineStyle(4, cfg.hoverStroke - 0x203010, 0.12);
      gfx.strokeRoundedRect(x - cfg.w / 2 - 2, y - cfg.h / 2 - 2, cfg.w + 4, cfg.h + 4, cfg.radius + 2);
      if (cfg.corners) drawCornerAccents(cfg.hoverStroke, 1);
    };
    // 四角回纹式角饰：内缩 9px 的 L 形短线，仅在 corners=true 时绘制
    const drawCornerAccents = (stroke: number, alpha: number) => {
      const inset = 9;
      const len = 14;
      const l = x - cfg.w / 2 + inset;
      const r = x + cfg.w / 2 - inset;
      const t = y - cfg.h / 2 + inset;
      const b = y + cfg.h / 2 - inset;
      gfx.lineStyle(2, stroke, alpha);
      gfx.beginPath();
      gfx.moveTo(l, t + len); gfx.lineTo(l, t); gfx.lineTo(l + len, t);
      gfx.moveTo(r - len, t); gfx.lineTo(r, t); gfx.lineTo(r, t + len);
      gfx.moveTo(r, b - len); gfx.lineTo(r, b); gfx.lineTo(r - len, b);
      gfx.moveTo(l + len, b); gfx.lineTo(l, b); gfx.lineTo(l, b - len);
      gfx.strokePath();
    };
    drawNormal();
    container.add(gfx);

    const text = scene.add.text(x, y, `${icon}  ${label}`, cfg.textStyle).setOrigin(0.5);
    container.add(text);

    let fired = false;
    const zone = scene.add.zone(x, y, cfg.w, cfg.h).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => drawHover());
    zone.on('pointerout', () => drawNormal());
    zone.on('pointerdown', () => {
      // 按下动画期间忽略第二次 pointerdown，避免快速双击触发两次业务回调
      if (fired) return;
      fired = true;
      scene.tweens.add({
        targets: text,
        scaleX: 0.96, scaleY: 0.96, duration: 60, yoyo: true,
        ease: 'Sine.easeInOut',
        onComplete: () => { fired = false; drawNormal(); callback(); },
      });
    });
    container.add(zone);

    return container;
  }

  static closeButton(
    scene: Phaser.Scene, x: number, y: number,
    onClose: () => void,
    sfxKey?: string
  ): void {
    const closeText = scene.add.text(x, y, '✕', {
      fontSize: '38px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#7a5a3a',
      stroke: '#f5f0e2',
      strokeThickness: 1,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    // 透明热区 72×72：满足触控目标 ≥ 72px
    const closeZone = scene.add.zone(x, y, 72, 72)
      .setInteractive({ cursor: 'pointer' })
      .setDepth(DEPTH_OVERLAY_TEXT);
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#7a5a3a'));
    closeZone.on('pointerdown', () => {
      if (sfxKey) scene.sound.play(sfxKey);
      onClose();
    });
  }

  static modalOverlay(
    scene: Phaser.Scene, w: number, h: number,
    onClickOutside: () => void
  ): Phaser.GameObjects.Graphics {
    const overlay = scene.add.graphics();
    overlay.fillStyle(0x000000, 0.7);
    overlay.fillRect(0, 0, w, h);
    overlay.setDepth(DEPTH_OVERLAY);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains);
    overlay.on('pointerdown', () => onClickOutside());
    return overlay;
  }

  /**
   * 绘制蜘蛛网花纹，用于临时牌装饰。
   */
  static drawSpiderWeb(gfx: Phaser.GameObjects.Graphics, cardW: number, cardH: number): void {
    const hw = cardW / 2;
    const hh = cardH / 2;
    const cx = 0;
    const cy = 0;

    gfx.lineStyle(1, 0x88aacc, 0.6);

    gfx.lineBetween(cx, cy, -hw, -hh);
    gfx.lineBetween(cx, cy, hw, -hh * 0.7);
    gfx.lineBetween(cx, cy, -hw * 0.6, hh);
    gfx.lineBetween(cx, cy, hw * 0.8, hh * 0.3);

    gfx.lineBetween(cx, cy, cx, -hh);
    gfx.lineBetween(cx, cy, -hw * 0.3, hh * 0.5);
    gfx.lineBetween(cx, cy, hw * 0.4, -hh * 0.3);

    gfx.lineBetween(-hw * 0.3, -hh * 0.3, -hw * 0.7, -hh * 0.1);
    gfx.lineBetween(-hw * 0.3, -hh * 0.3, -hw * 0.15, -hh * 0.7);
    gfx.lineBetween(hw * 0.5, -hh * 0.2, hw * 0.3, -hh * 0.6);
    gfx.lineBetween(cx, -hh * 0.5, hw * 0.25, -hh * 0.8);

    gfx.lineStyle(0.8, 0x88aacc, 0.35);
    gfx.lineBetween(-hw * 0.15, -hh * 0.7, -hw * 0.45, -hh * 0.55);
    gfx.lineBetween(-hw * 0.7, -hh * 0.1, -hw * 0.5, hh * 0.2);
    gfx.lineBetween(hw * 0.3, -hh * 0.6, hw * 0.6, -hh * 0.4);
    gfx.lineBetween(cx, hh, -hw * 0.4, hh * 0.35);
    gfx.lineBetween(-hw * 0.3, hh * 0.5, -hw * 0.6, hh * 0.1);
  }

  static modalPanel(
    scene: Phaser.Scene,
    x: number, y: number, w: number, h: number,
    radius: number = 8
  ): Phaser.GameObjects.Graphics {
    const panel = scene.add.graphics();
    panel.fillStyle(0xf5f0e5, 0.97);
    panel.fillRoundedRect(x, y, w, h, radius);
    panel.lineStyle(2, 0x8a6830, 0.8);
    panel.strokeRoundedRect(x, y, w, h, radius);
    panel.lineStyle(1, 0xa89878, 0.3);
    panel.strokeRoundedRect(x + 4, y + 4, w - 8, h - 8, radius - 1);
    panel.setDepth(DEPTH_OVERLAY);
    panel.setInteractive(new Phaser.Geom.Rectangle(x, y, w, h), Phaser.Geom.Rectangle.Contains);
    return panel;
  }
}
