/**
 * 新手教程场景（key: 'TutorialScene'）。
 *
 * 入口：
 * - 首次开始新局时由 StartSelectScene 自动进入：`scene.start('TutorialScene', { returnTo: 'MapScene', mode })`；
 * - 主菜单「玩法说明」随时重看：`scene.start('TutorialScene', { returnTo: 'MenuScene' })`。
 * - 自动展示（returnTo 非 MenuScene，或 fromStart=true）时从 lastPage 续读；主菜单重看从第 1 页开始。
 *
 * 交互：
 * - 点击 / 拖拽（不用）：「上一页」「下一页」「开始征程」、圆点页码跳页、右上角返回 / 跳过；
 * - 键盘：← / → 翻页，Enter 下一页（末页完成），Esc 返回 / 跳过；
 * - 翻页时 rebuild 当前页子树（pageContainer），仅构建当前页插图，过渡 190ms 并遵守动画速度设置。
 *
 * 完成或跳过都会调用 markTutorialSeen()；页面切换调用 saveTutorialPage(index)。
 * 返回目标：init.returnTo（默认 'MenuScene'，其它场景 key 原样 start）。
 */
import Phaser from 'phaser';
import { UIFactory } from '../utils/UIFactory';
import { FONT_FAMILY, DEPTH_BG } from '../constants/Layout';
import { getSafeInsets } from '../utils/SafeArea';
import { applyAnimationSpeed } from '../settings/GameSettings';
import { GameAudioManager } from '../utils/GameAudioManager';
import {
  TUTORIAL_FONT,
  computeTutorialLayout,
} from '../tutorial/TutorialLayout';
import type { TutorialLayout, TutorialRect } from '../tutorial/TutorialLayout';
import {
  TUTORIAL_PAGES,
  clampTutorialPage,
  getTutorialPage,
  tutorialSlideDirection,
} from '../tutorial/TutorialData';
import type { TutorialBullet, TutorialPage, TutorialTone } from '../tutorial/TutorialData';
import { createTutorialIllustration } from '../tutorial/TutorialIllustrations';
import {
  loadTutorialProgress,
  markTutorialSeen,
  saveTutorialPage,
} from '../tutorial/TutorialProgress';
import { DOT_BUTTON_GAP, computeDotPagination } from '../utils/onboardingMetrics';

export interface TutorialInitData {
  /** 完成后返回的场景 key，默认 'MenuScene' */
  returnTo?: string;
  /** 模式上下文（可选，仅透传，不影响教程内容） */
  mode?: string;
  /** 是否由「首次开始新局」自动进入（true 时从上次中断页续读；returnTo 非 MenuScene 时同样视为自动进入） */
  fromStart?: boolean;
  /** 可选：显式指定起始页（0 起） */
  startPage?: number;
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'disabled';

interface ButtonPalette {
  bg: number;
  hoverBg: number;
  border: number;
  hoverBorder: number;
  hi: number;
  hiAlpha: number;
  text: string;
}

/** 导航按钮句柄：创建一次后只原地更新样式/文案/回调，不销毁重建（避免输入列表错乱） */
interface NavButtonHandle {
  setState(label: string, variant: ButtonVariant, fontSize: number, onClick?: () => void): void;
}

const BUTTON_PALETTES: Record<ButtonVariant, ButtonPalette> = {
  primary: {
    bg: 0xa86a24, hoverBg: 0xc07c2c, border: 0xf0d488, hoverBorder: 0xfff0c0,
    hi: 0xffe2a0, hiAlpha: 0.22, text: '#fff3d0',
  },
  secondary: {
    bg: 0x4a2c18, hoverBg: 0x5c3820, border: 0xc8a050, hoverBorder: 0xe8d5a3,
    hi: 0xffe2a0, hiAlpha: 0.12, text: '#ffe9b0',
  },
  ghost: {
    bg: 0x24160d, hoverBg: 0x362114, border: 0x9a7a45, hoverBorder: 0xe0b050,
    hi: 0xffe2a0, hiAlpha: 0.08, text: '#ffe9b0',
  },
  disabled: {
    bg: 0x1e140d, hoverBg: 0x1e140d, border: 0x4a3626, hoverBorder: 0x4a3626,
    hi: 0x000000, hiAlpha: 0, text: '#7a6a55',
  },
};

const DEPTH_BACKDROP = 0;
const DEPTH_PAGE = 10;
const DEPTH_HEADER = 20;
const DEPTH_NAV = 25;

/** 圆点行上移 8px、键盘提示下移 4px：热区 68 高 [914,982]，提示 26px 高 [988,1016]，互不重叠且在底部安全区内（底 ≤1040） */
const DOT_Y_OFFSET = -8;
const HINT_Y_OFFSET = 4;
/** 底部提示字号下限（TUTORIAL_FONT.dotHint=23 低于 26px 基线，场景层覆盖） */
const DOT_HINT_FONT_SIZE = 26;
/** 贴士小标签字号下限（TUTORIAL_FONT.tipLabel=25 低于 26px 基线） */
const TIP_LABEL_FONT_SIZE = 26;

const TONE_COLORS: Record<TutorialTone, { text: string; marker: number }> = {
  normal: { text: '#f5e7c6', marker: 0xe0b050 },
  good: { text: '#b7e4a1', marker: 0x8fd66f },
  warn: { text: '#ffb37a', marker: 0xff8a5c },
};

function normalizeReturnTo(value: unknown): string {
  if (typeof value !== 'string') return 'MenuScene';
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : 'MenuScene';
}

function textShadow(): Phaser.Types.GameObjects.Text.TextShadow {
  return { offsetX: 0, offsetY: 2, color: 'rgba(0, 0, 0, 0.65)', blur: 5, fill: true, stroke: false };
}

export class TutorialScene extends Phaser.Scene {
  // ── init 传入（不可变启动参数） ──
  private sceneData: TutorialInitData = {};
  private returnTo = 'MenuScene';
  private fromStart = false;

  // ── 运行期状态（全部由 resetSceneState 重置） ──
  private layout: TutorialLayout = computeTutorialLayout();
  private currentPage = 0;
  private leaving = false;
  private pageContainer: Phaser.GameObjects.Container | null = null;
  private backdropContainer: Phaser.GameObjects.Container | null = null;
  private headerContainer: Phaser.GameObjects.Container | null = null;
  private navContainer: Phaser.GameObjects.Container | null = null;
  private pageIndicator: Phaser.GameObjects.Text | null = null;
  private navPrev: NavButtonHandle | null = null;
  private navNext: NavButtonHandle | null = null;
  private navDotsG: Phaser.GameObjects.Graphics | null = null;
  private navDotsCenters: number[] = [];
  private navDotsY = 0;
  private navDotsHover = -1;

  constructor() {
    super({ key: 'TutorialScene' });
  }

  init(data?: TutorialInitData): void {
    this.sceneData = data ?? {};
  }

  private resetSceneState(): void {
    this.detachKeyboard();
    this.tweens.killAll();
    this.pageContainer?.destroy();
    this.pageContainer = null;
    this.backdropContainer?.destroy();
    this.backdropContainer = null;
    this.headerContainer?.destroy();
    this.headerContainer = null;
    this.navContainer?.destroy();
    this.navContainer = null;
    this.pageIndicator = null;
    this.navPrev = null;
    this.navNext = null;
    this.navDotsG = null;
    this.navDotsCenters = [];
    this.navDotsY = 0;
    this.navDotsHover = -1;
    this.layout = computeTutorialLayout();
    this.currentPage = 0;
    this.leaving = false;
    this.returnTo = normalizeReturnTo(this.sceneData.returnTo);
    this.fromStart = this.sceneData.fromStart === true;
  }

  create(): void {
    this.resetSceneState();
    // 让入场/翻页动画尊重「动画速度」设置（tweens/time timeScale）
    applyAnimationSpeed(this);

    this.layout = computeTutorialLayout(getSafeInsets());
    this.returnTo = normalizeReturnTo(this.sceneData.returnTo);
    this.fromStart = this.sceneData.fromStart === true;

    const savedPage = loadTutorialProgress().lastPage;
    // 自动展示入口（StartSelectScene 只传 returnTo:'MapScene' 与 mode）从上次中断页续读；
    // 主菜单「玩法说明」重看则从第 1 页开始。
    const autoEntry = this.fromStart || this.returnTo !== 'MenuScene';
    let startPage = 0;
    if (typeof this.sceneData.startPage === 'number') {
      startPage = this.sceneData.startPage;
    } else if (autoEntry) {
      startPage = savedPage;
    }
    this.currentPage = clampTutorialPage(startPage);

    this.buildBackground();
    this.buildBackdrop();
    this.buildHeader();
    this.buildNav();
    this.renderPage(this.currentPage, 0);
    this.updatePageIndicator();

    const kb = this.input.keyboard;
    if (kb) {
      kb.on('keydown-LEFT', this.onKeyLeft, this);
      kb.on('keydown-RIGHT', this.onKeyRight, this);
      kb.on('keydown-ENTER', this.onKeyEnter, this);
      kb.on('keydown-ESC', this.onKeyEscape, this);
    }
    this.events.once('shutdown', this.detachKeyboard, this);

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    if (this.cache.audio.exists('bgm_menu')) {
      GameAudioManager.playBgm(this, 'bgm_menu', { loop: true });
    }
  }

  // ═══════════════════════════ 静态骨架 ═══════════════════════════

  private buildBackground(): void {
    const { width, height } = this.scale;
    // 兜底深色底 + 细金边（UIFactory）
    UIFactory.darkBgWithBorder(this, width, height, 16);
    if (this.textures.exists('battle_bg')) {
      const bg = this.add.image(width / 2, height / 2, 'battle_bg').setDepth(DEPTH_BG + 1);
      bg.setScale(Math.max(width / bg.width, height / bg.height));
      // 压暗山水画卷，仅保留若隐若现的纹理
      const shade = this.add.graphics().setDepth(DEPTH_BG + 2);
      shade.fillStyle(0x120a06, 0.9);
      shade.fillRect(0, 0, width, height);
      const vignette = this.add.graphics().setDepth(DEPTH_BG + 3);
      vignette.fillStyle(0xe0b050, 0.035);
      vignette.fillRect(0, 0, width, 8);
      vignette.fillStyle(0x000000, 0.35);
      vignette.fillRect(0, height - 70, width, 70);
    }
    // 边框由 UIFactory 画在 DEPTH_BG_BORDER（-5），位于以上压暗层之上
  }

  private buildBackdrop(): void {
    const L = this.layout;
    const c = L.content;
    const container = this.add.container(0, 0).setDepth(DEPTH_BACKDROP);
    this.backdropContainer = container;

    const g = this.add.graphics();
    g.fillStyle(0x160c06, 0.8);
    g.fillRoundedRect(c.x, c.y, c.w, c.h, 22);
    g.lineStyle(2, 0x8a6830, 0.6);
    g.strokeRoundedRect(c.x, c.y, c.w, c.h, 22);
    g.lineStyle(1, 0x5a4030, 0.35);
    g.strokeRoundedRect(c.x + 7, c.y + 7, c.w - 14, c.h - 14, 17);
    // 顶部细金线 + 中央菱形
    const topLineY = c.y + 1;
    g.fillStyle(0xe0b050, 0.5);
    g.fillRect(c.x + 30, topLineY, 120, 2);
    g.fillRect(c.x + c.w - 150, topLineY, 120, 2);
    // 两栏之间的竖向分隔线
    const lineX = Math.round((L.text.x + L.text.w + L.illustration.x) / 2);
    g.lineStyle(1.5, 0x8a6830, 0.24);
    g.lineBetween(lineX, c.y + 46, lineX, c.y + c.h - 46);
    container.add(g);
  }

  private buildHeader(): void {
    const L = this.layout;
    const container = this.add.container(0, 0).setDepth(DEPTH_HEADER);
    this.headerContainer = container;

    // 标题「玩法说明」
    const title = this.add.text(L.header.titleX, L.header.titleY, '玩法说明', {
      fontSize: `${TUTORIAL_FONT.headerTitle}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#2a1406',
      strokeThickness: 5,
      shadow: textShadow(),
    }).setOrigin(0, 0.5);
    container.add(title);

    // 「新手教程」印章式徽标
    const badgeW = 164;
    const badgeH = 46;
    const badgeX = title.x + title.width + 22;
    const badgeG = this.add.graphics();
    badgeG.fillStyle(0x7a2a1c, 0.95);
    badgeG.fillRoundedRect(badgeX, L.header.titleY - badgeH / 2 + 2, badgeW, badgeH, 8);
    badgeG.lineStyle(1.8, 0xd4a853, 0.9);
    badgeG.strokeRoundedRect(badgeX, L.header.titleY - badgeH / 2 + 2, badgeW, badgeH, 8);
    badgeG.lineStyle(1, 0xffe9b0, 0.3);
    badgeG.strokeRoundedRect(badgeX + 3, L.header.titleY - badgeH / 2 + 5, badgeW - 6, badgeH - 6, 6);
    container.add(badgeG);
    const badgeText = this.add.text(badgeX + badgeW / 2, L.header.titleY + 2, '新手教程', {
      fontSize: '27px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#3a0e08',
      strokeThickness: 2,
    }).setOrigin(0.5);
    container.add(badgeText);

    // 页码指示（右上，返回按钮左侧）
    this.pageIndicator = this.add.text(L.header.pageRightX, L.header.titleY, '', {
      fontSize: `${TUTORIAL_FONT.pageIndicator}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1406',
      strokeThickness: 4,
      shadow: textShadow(),
    }).setOrigin(1, 0.5);
    container.add(this.pageIndicator);

    // 右上角：返回主菜单 / 跳过教程
    const isMenu = this.returnTo === 'MenuScene';
    this.addButton(container, {
      rect: L.header.exit,
      label: isMenu ? '⌂  返回主菜单' : '跳过教程  ›',
      fontSize: 29,
      variant: 'ghost',
      onClick: () => this.exitTutorial(),
    });

    // 标题栏下的细分隔线
    const lineG = this.add.graphics();
    const lineY = L.headerY + 40;
    const leftX = L.content.x + 30;
    const rightX = L.content.x + L.content.w - 30;
    const midX = L.content.x + L.content.w / 2;
    lineG.lineStyle(1.5, 0x8a6830, 0.38);
    lineG.lineBetween(leftX, lineY, midX - 30, lineY);
    lineG.lineBetween(midX + 30, lineY, rightX, lineY);
    lineG.fillStyle(0xe0b050, 0.7);
    lineG.fillPoints([
      new Phaser.Math.Vector2(midX, lineY - 5),
      new Phaser.Math.Vector2(midX + 5, lineY),
      new Phaser.Math.Vector2(midX, lineY + 5),
      new Phaser.Math.Vector2(midX - 5, lineY),
    ], true);
    container.add(lineG);
  }

  private updatePageIndicator(): void {
    if (this.pageIndicator) {
      this.pageIndicator.setText(`${this.currentPage + 1} / ${TUTORIAL_PAGES.length}`);
    }
  }

  // ═══════════════════════════ 按钮 ═══════════════════════════

  private addButton(
    parent: Phaser.GameObjects.Container,
    cfg: { rect: TutorialRect; label: string; fontSize: number; variant: ButtonVariant; onClick?: () => void },
  ): Phaser.GameObjects.Container {
    const { x, y, w, h } = cfg.rect;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const palette = BUTTON_PALETTES[cfg.variant];
    const disabled = cfg.variant === 'disabled';
    const container = this.add.container(0, 0);
    parent.add(container);

    const bg = this.add.graphics();
    container.add(bg);
    const draw = (hover: boolean): void => {
      bg.clear();
      if (!disabled) {
        bg.fillStyle(0x000000, 0.3);
        bg.fillRoundedRect(x + 2, y + 5, w, h, 16);
      }
      bg.fillStyle(hover && !disabled ? palette.hoverBg : palette.bg, 1);
      bg.fillRoundedRect(x, y, w, h, 16);
      if (palette.hiAlpha > 0 && !disabled) {
        bg.fillStyle(palette.hi, palette.hiAlpha);
        bg.fillRoundedRect(x + 2, y + 2, w - 4, Math.max(8, h * 0.4), { tl: 14, tr: 14, bl: 0, br: 0 });
      }
      bg.lineStyle(disabled ? 1.5 : 2.5, hover && !disabled ? palette.hoverBorder : palette.border, disabled ? 0.65 : 0.95);
      bg.strokeRoundedRect(x, y, w, h, 16);
      if (cfg.variant === 'primary') {
        bg.lineStyle(1, 0x5a3010, 0.35);
        bg.strokeRoundedRect(x + 5, y + 5, w - 10, h - 10, 12);
      }
    };
    draw(false);

    const label = this.add.text(cx, cy, cfg.label, {
      fontSize: `${cfg.fontSize}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: palette.text,
      stroke: disabled ? '#120a06' : '#2a1008',
      strokeThickness: disabled ? 2 : 4,
    }).setOrigin(0.5);
    container.add(label);

    if (disabled || !cfg.onClick) return container;

    const onClick = cfg.onClick;
    const zone = this.add.zone(cx, cy, w, h).setInteractive({ cursor: 'pointer' });
    container.add(zone);
    zone.on('pointerover', () => {
      draw(true);
      label.setScale(1.025);
    });
    zone.on('pointerout', () => {
      draw(false);
      label.setScale(1);
    });
    zone.on('pointerdown', () => {
      this.playSfx();
      onClick();
    });
    return container;
  }

  /**
   * 导航按钮：创建一次，之后只原地更新样式/文案/回调。
   * 不在翻页回调里销毁并重建可交互 Zone —— 那会让 InputPlugin 的列表错乱（旧 Zone 残留、新 Zone 不生效）。
   */
  private createNavButton(parent: Phaser.GameObjects.Container, rect: TutorialRect): NavButtonHandle {
    const { x, y, w, h } = rect;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const container = this.add.container(0, 0);
    parent.add(container);
    const bg = this.add.graphics();
    container.add(bg);
    const label = this.add.text(cx, cy, '', {
      fontSize: `${TUTORIAL_FONT.buttonSmall}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 4,
    }).setOrigin(0.5);
    container.add(label);
    const zone = this.add.zone(cx, cy, w, h).setInteractive({ cursor: 'pointer' });
    container.add(zone);

    let variant: ButtonVariant = 'secondary';
    let onClick: (() => void) | undefined;
    let hovered = false;

    const draw = (): void => {
      const palette = BUTTON_PALETTES[variant];
      const disabled = variant === 'disabled';
      bg.clear();
      if (!disabled) {
        bg.fillStyle(0x000000, 0.3);
        bg.fillRoundedRect(x + 2, y + 5, w, h, 16);
      }
      bg.fillStyle(hovered && !disabled ? palette.hoverBg : palette.bg, 1);
      bg.fillRoundedRect(x, y, w, h, 16);
      if (palette.hiAlpha > 0 && !disabled) {
        bg.fillStyle(palette.hi, palette.hiAlpha);
        bg.fillRoundedRect(x + 2, y + 2, w - 4, Math.max(8, h * 0.4), { tl: 14, tr: 14, bl: 0, br: 0 });
      }
      bg.lineStyle(disabled ? 1.5 : 2.5, hovered && !disabled ? palette.hoverBorder : palette.border, disabled ? 0.65 : 0.95);
      bg.strokeRoundedRect(x, y, w, h, 16);
      if (variant === 'primary') {
        bg.lineStyle(1, 0x5a3010, 0.35);
        bg.strokeRoundedRect(x + 5, y + 5, w - 10, h - 10, 12);
      }
      label.setScale(hovered && !disabled ? 1.025 : 1);
    };

    zone.on('pointerover', () => {
      hovered = true;
      draw();
    });
    zone.on('pointerout', () => {
      hovered = false;
      draw();
    });
    zone.on('pointerdown', () => {
      if (variant === 'disabled' || !onClick) return;
      this.playSfx();
      onClick();
    });

    return {
      setState: (text: string, nextVariant: ButtonVariant, fontSize: number, nextOnClick?: () => void): void => {
        variant = nextVariant;
        onClick = nextOnClick;
        if (nextVariant === 'disabled') hovered = false;
        const palette = BUTTON_PALETTES[variant];
        label.setText(text);
        label.setFontSize(fontSize);
        label.setColor(palette.text);
        label.setStroke(variant === 'disabled' ? '#120a06' : '#2a1008', variant === 'disabled' ? 2 : 4);
        draw();
      },
    };
  }

  /** 构建整套导航（只创建一次）：上一页 / 下一页 / 8 个圆点 / 键盘提示 */
  private buildNav(): void {
    const L = this.layout;
    const total = TUTORIAL_PAGES.length;
    const nav = this.add.container(0, 0).setDepth(DEPTH_NAV);
    this.navContainer = nav;

    this.navPrev = this.createNavButton(nav, L.nav.prev);
    this.navNext = this.createNavButton(nav, L.nav.next);

    // 圆点页码：热区 68×68（≥66）、步距 76，8 个点整体居中于左右按钮之间且互不相交。
    // 布局由 onboardingMetrics.computeDotPagination 计算，空间不足时自动压缩步距/热区。
    const dots = computeDotPagination({
      count: total,
      centerX: L.nav.dotsCenterX,
      centerY: L.nav.dotsY + DOT_Y_OFFSET,
      leftBound: L.nav.prev.x + L.nav.prev.w + DOT_BUTTON_GAP,
      rightBound: L.nav.next.x - DOT_BUTTON_GAP,
    });
    this.navDotsCenters = dots.centers;
    this.navDotsY = dots.y;
    this.navDotsHover = -1;
    const dotG = this.add.graphics();
    this.navDotsG = dotG;
    nav.add(dotG);

    for (let i = 0; i < total; i++) {
      const zone = this.add.zone(dots.centers[i]!, dots.y, dots.hitSize, dots.hitSize).setInteractive({ cursor: 'pointer' });
      nav.add(zone);
      zone.on('pointerover', () => {
        this.navDotsHover = i;
        this.drawNavDots();
      });
      zone.on('pointerout', () => {
        if (this.navDotsHover === i) {
          this.navDotsHover = -1;
          this.drawNavDots();
        }
      });
      zone.on('pointerdown', () => {
        if (i === this.currentPage) return;
        this.playSfx();
        this.goToPage(i);
      });
    }

    // 键盘提示
    const hint = this.add.text(L.nav.dotsCenterX, L.nav.hintY + HINT_Y_OFFSET, '方向键翻页 · Enter 下一页 · Esc 返回', {
      fontSize: `${DOT_HINT_FONT_SIZE}px`,
      fontFamily: FONT_FAMILY,
      color: '#d8c49a',
      stroke: '#120a06',
      strokeThickness: 2,
    }).setOrigin(0.5);
    nav.add(hint);

    this.updateNav();
  }

  /** 原地刷新导航状态：只改文案/样式/圆点高亮，不增删任何可交互对象 */
  private updateNav(): void {
    const total = TUTORIAL_PAGES.length;
    const isFirst = this.currentPage <= 0;
    const isLast = this.currentPage >= total - 1;
    this.navPrev?.setState(
      '‹  上一页',
      isFirst ? 'disabled' : 'secondary',
      TUTORIAL_FONT.buttonSmall,
      isFirst ? undefined : () => this.goToPage(this.currentPage - 1),
    );
    this.navNext?.setState(
      isLast ? '开始征程  ✦' : '下一页  ›',
      'primary',
      TUTORIAL_FONT.button,
      () => {
        if (this.currentPage >= TUTORIAL_PAGES.length - 1) this.finish();
        else this.goToPage(this.currentPage + 1);
      },
    );
    this.drawNavDots();
  }

  /** 重绘圆点：当前页为外圈柔光 + 更宽的亮金药丸 + 亮边；未选中为暗金小圆点 */
  private drawNavDots(): void {
    const dotG = this.navDotsG;
    if (!dotG) return;
    const total = TUTORIAL_PAGES.length;
    dotG.clear();
    for (let i = 0; i < total; i++) {
      const x = this.navDotsCenters[i]!;
      const y = this.navDotsY;
      const active = i === this.currentPage;
      if (active) {
        dotG.fillStyle(0xe0b050, 0.22);
        dotG.fillRoundedRect(x - 27, y - 15, 54, 30, 15);
        dotG.fillStyle(0xe0b050, 1);
        dotG.fillRoundedRect(x - 22, y - 10, 44, 20, 10);
        dotG.lineStyle(2, 0xfff0c0, 0.95);
        dotG.strokeRoundedRect(x - 22, y - 10, 44, 20, 10);
      } else {
        const hovered = i === this.navDotsHover;
        if (hovered) {
          dotG.fillStyle(0x7a5a30, 1);
          dotG.fillCircle(x, y, 11);
        }
        dotG.fillStyle(hovered ? 0x6a4b2c : 0x59422a, 1);
        dotG.fillCircle(x, y, 8);
        dotG.lineStyle(1.6, hovered ? 0xe8d5a3 : 0xb08a50, 0.9);
        dotG.strokeCircle(x, y, 8);
      }
    }
  }

  // ═══════════════════════════ 页面渲染 ═══════════════════════════

  /** 翻页（direction: 1 新页自右滑入，-1 自左滑入，0 首次入场） */
  private renderPage(index: number, direction: 1 | -1 | 0): void {
    if (this.pageContainer) {
      this.tweens.killTweensOf(this.pageContainer);
      this.pageContainer.destroy();
      this.pageContainer = null;
    }
    const page = getTutorialPage(index);
    const container = this.add.container(0, 0).setDepth(DEPTH_PAGE);
    this.pageContainer = container;

    this.buildTextColumn(container, page);
    this.buildIllustration(container, page);

    container.setAlpha(0);
    container.x = direction === 0 ? 0 : direction * 48;
    container.y = direction === 0 ? 18 : 0;
    this.tweens.add({
      targets: container,
      alpha: 1,
      x: 0,
      y: 0,
      duration: 190,
      ease: 'Cubic.easeOut',
    });
  }

  private bulletStyle(tone: TutorialTone | undefined, size: number, lineSpacing: number): Phaser.Types.GameObjects.Text.TextStyle {
    const colors = TONE_COLORS[tone ?? 'normal'];
    return {
      fontSize: `${size}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: colors.text,
      stroke: '#170b05',
      strokeThickness: 3,
      lineSpacing,
      shadow: textShadow(),
    };
  }

  private buildTextColumn(container: Phaser.GameObjects.Container, page: TutorialPage): void {
    const L = this.layout;
    const tx = L.text.x;
    const tw = L.text.w;
    const top = L.text.top;

    // ── kicker：小菱形 + 小标题 ──
    const kickerG = this.add.graphics();
    const kx = tx + 10;
    const ky = top + 18;
    kickerG.fillStyle(0xe0b050, 0.95);
    kickerG.fillPoints([
      new Phaser.Math.Vector2(kx, ky - 9),
      new Phaser.Math.Vector2(kx + 9, ky),
      new Phaser.Math.Vector2(kx, ky + 9),
      new Phaser.Math.Vector2(kx - 9, ky),
    ], true);
    kickerG.lineStyle(1.5, 0xfff0c0, 0.55);
    kickerG.strokePoints([
      new Phaser.Math.Vector2(kx, ky - 12),
      new Phaser.Math.Vector2(kx + 12, ky),
      new Phaser.Math.Vector2(kx, ky + 12),
      new Phaser.Math.Vector2(kx - 12, ky),
    ], true);
    container.add(kickerG);

    const kicker = this.add.text(tx + 32, ky, page.kicker, {
      fontSize: `${TUTORIAL_FONT.kicker}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#e8b858',
      stroke: '#1a0d05',
      strokeThickness: 3,
      shadow: textShadow(),
    }).setOrigin(0, 0.5);
    container.add(kicker);

    // ── 大标题 ──
    const titleY = top + 42;
    const title = this.add.text(tx, titleY, page.title, {
      fontSize: `${TUTORIAL_FONT.title}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#2a1406',
      strokeThickness: 5,
      shadow: textShadow(),
    }).setOrigin(0, 0);
    container.add(title);

    // ── 副标题 ──
    let cursorY = titleY + title.height + 6;
    if (page.subtitle) {
      const subtitle = UIFactory.wrappedText(this, tx, cursorY, page.subtitle, {
        fontSize: `${TUTORIAL_FONT.subtitle}px`,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#d9c39a',
        stroke: '#170b05',
        strokeThickness: 3,
        lineSpacing: 8,
        shadow: textShadow(),
      }, tw);
      subtitle.setOrigin(0, 0);
      container.add(subtitle);
      cursorY += subtitle.height + 14;
    }

    // ── 装饰分隔线 ──
    const divG = this.add.graphics();
    const divY = Math.round(cursorY);
    const midX = tx + tw / 2;
    divG.lineStyle(1.5, 0x8a6830, 0.5);
    divG.lineBetween(tx, divY, midX - 18, divY);
    divG.lineBetween(midX + 18, divY, tx + tw, divY);
    divG.fillStyle(0xe0b050, 0.85);
    divG.fillPoints([
      new Phaser.Math.Vector2(midX, divY - 5),
      new Phaser.Math.Vector2(midX + 5, divY),
      new Phaser.Math.Vector2(midX, divY + 5),
      new Phaser.Math.Vector2(midX - 5, divY),
    ], true);
    container.add(divG);

    const bulletsTop = divY + 26;

    // ── 底部小贴士（先量高度，再把剩余空间留给要点） ──
    // 贴士标签 68×40（26px 字号），文案起点右移至 tx+98，与标签留 12px 间隙
    const TIP_PILL_W = 68;
    const TIP_PILL_H = 40;
    const TIP_TEXT_X = 98;
    const tipWrap = tw - TIP_TEXT_X - 16;
    let tipText: Phaser.GameObjects.Text | undefined;
    let tipTop = L.text.bottom;
    if (page.tip) {
      tipText = UIFactory.wrappedText(this, tx + TIP_TEXT_X, 0, page.tip, {
        fontSize: `${TUTORIAL_FONT.tip}px`,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#e9d8b8',
        stroke: '#170b05',
        strokeThickness: 2,
        lineSpacing: 8,
        shadow: textShadow(),
      }, tipWrap);
      tipText.setOrigin(0, 0.5);
      const tipH = Math.max(68, tipText.height + 26);
      tipTop = L.text.bottom - tipH;
      const tipG = this.add.graphics();
      tipG.fillStyle(0x24150c, 0.92);
      tipG.fillRoundedRect(tx, tipTop, tw, tipH, 14);
      tipG.lineStyle(1.6, 0x9a7a45, 0.65);
      tipG.strokeRoundedRect(tx, tipTop, tw, tipH, 14);
      tipG.fillStyle(0xe0b050, 0.85);
      tipG.fillRoundedRect(tx + 1.5, tipTop + 12, 5, tipH - 24, 2.5);
      tipG.fillStyle(0x3a2412, 1);
      tipG.fillRoundedRect(tx + 16, tipTop + tipH / 2 - TIP_PILL_H / 2, TIP_PILL_W, TIP_PILL_H, 9);
      tipG.lineStyle(1.5, 0xd9a441, 0.8);
      tipG.strokeRoundedRect(tx + 16, tipTop + tipH / 2 - TIP_PILL_H / 2, TIP_PILL_W, TIP_PILL_H, 9);
      container.add(tipG);
      const tipLabel = this.add.text(tx + 16 + TIP_PILL_W / 2, tipTop + tipH / 2 + 1, '贴士', {
        fontSize: `${TIP_LABEL_FONT_SIZE}px`,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffd98a',
      }).setOrigin(0.5);
      container.add(tipLabel);
      tipText.setPosition(tx + TIP_TEXT_X, tipTop + tipH / 2);
      container.add(tipText);
    }

    // ── 要点：自动适配字号与间距（绝不溢出到贴士/面板外） ──
    const bullets = page.bullets;
    const bulletsBottom = tipTop - 18;
    const availH = Math.max(60, bulletsBottom - bulletsTop);
    const indent = L.text.bulletIndent;
    const textX = tx + indent;
    const textW = tw - indent;
    const MIN_GAP = 8;
    const MAX_GAP = 26;

    let fontSize: number = TUTORIAL_FONT.bullet;
    let gap = MIN_GAP;
    let items: Array<{ textObj: Phaser.GameObjects.Text; bullet: TutorialBullet; height: number }> = [];

    const build = (size: number, lineSpacing: number): number => {
      for (const item of items) item.textObj.destroy();
      items = bullets.map((bullet) => {
        const textObj = UIFactory.wrappedText(
          this, textX, 0, bullet.text, this.bulletStyle(bullet.tone, size, lineSpacing), textW,
        );
        textObj.setOrigin(0, 0);
        return { textObj, bullet, height: textObj.height };
      });
      const totalH = items.reduce((sum, item) => sum + item.height, 0);
      const n = items.length;
      gap = n > 1 ? Phaser.Math.Clamp((availH - totalH) / (n - 1), MIN_GAP, MAX_GAP) : 0;
      return totalH;
    };

    // 先按基准字号排；若放不下（极窄安全区/超长文案），逐级缩小到 bulletMin
    let totalH = build(fontSize, 14);
    while (totalH + gap * (bullets.length - 1) > availH && fontSize > TUTORIAL_FONT.bulletMin) {
      fontSize -= 1;
      totalH = build(fontSize, fontSize <= TUTORIAL_FONT.bulletMin ? 8 : 10);
    }

    const usedH = totalH + gap * Math.max(0, bullets.length - 1);
    let y = bulletsTop + Math.max(0, (availH - usedH) / 2);

    const markerG = this.add.graphics();
    container.add(markerG);
    items.forEach((item) => {
      const colors = TONE_COLORS[item.bullet.tone ?? 'normal'];
      const markerX = tx + 15;
      const markerY = y + Math.round(fontSize * 0.68);
      // 菱形标记 + 外圈
      markerG.lineStyle(1.6, colors.marker, 0.4);
      markerG.strokeCircle(markerX, markerY, 12);
      markerG.fillStyle(colors.marker, 0.95);
      markerG.fillPoints([
        new Phaser.Math.Vector2(markerX, markerY - 7),
        new Phaser.Math.Vector2(markerX + 7, markerY),
        new Phaser.Math.Vector2(markerX, markerY + 7),
        new Phaser.Math.Vector2(markerX - 7, markerY),
      ], true);

      item.textObj.setPosition(textX, y);
      container.add(item.textObj);
      y += item.height + gap;
    });
  }

  private buildIllustration(container: Phaser.GameObjects.Container, page: TutorialPage): void {
    const ill = createTutorialIllustration(this, page.illustration);
    const L = this.layout.illustration;
    ill.setPosition(L.x, L.y);
    ill.setScale(L.scale);
    container.add(ill);
  }

  // ═══════════════════════════ 导航 / 生命周期 ═══════════════════════════

  /** 跳到指定页（夹取到合法范围；相同页不重复重建） */
  private goToPage(index: number): void {
    if (this.leaving) return;
    const target = clampTutorialPage(index);
    if (target === this.currentPage && this.pageContainer) return;
    const direction = tutorialSlideDirection(this.currentPage, target);
    this.currentPage = target;
    saveTutorialPage(target);
    this.updatePageIndicator();
    this.updateNav();
    this.renderPage(target, direction);
  }

  /** 完成教程（末页「开始征程」/ Enter） */
  private finish(): void {
    if (this.leaving) return;
    markTutorialSeen();
    this.leaveToReturn();
  }

  /** 跳过 / 返回主菜单（右上角按钮 / Esc） */
  private exitTutorial(): void {
    if (this.leaving) return;
    markTutorialSeen();
    this.leaveToReturn();
  }

  private leaveToReturn(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.detachKeyboard();
    this.tweens.killAll();
    this.scene.start(this.returnTo);
  }

  private onKeyLeft(): void {
    if (this.leaving) return;
    this.goToPage(this.currentPage - 1);
  }

  private onKeyRight(): void {
    if (this.leaving) return;
    this.goToPage(this.currentPage + 1);
  }

  private onKeyEnter(): void {
    if (this.leaving) return;
    if (this.currentPage >= TUTORIAL_PAGES.length - 1) this.finish();
    else this.goToPage(this.currentPage + 1);
  }

  private onKeyEscape(): void {
    if (this.leaving) return;
    this.exitTutorial();
  }

  private detachKeyboard(): void {
    const kb = this.input?.keyboard;
    if (!kb) return;
    kb.off('keydown-LEFT', this.onKeyLeft, this);
    kb.off('keydown-RIGHT', this.onKeyRight, this);
    kb.off('keydown-ENTER', this.onKeyEnter, this);
    kb.off('keydown-ESC', this.onKeyEscape, this);
  }

  private playSfx(): void {
    if (this.cache.audio.exists('sfx_button')) {
      GameAudioManager.playSfx(this, 'sfx_button');
    }
  }

  // ═══════════════════════════ 调试/QA 只读访问器 ═══════════════════════════

  /** 当前页码（0 起） */
  getCurrentPage(): number {
    return this.currentPage;
  }

  /** 当前生效的布局（只读快照） */
  getLayout(): TutorialLayout {
    return this.layout;
  }
}
