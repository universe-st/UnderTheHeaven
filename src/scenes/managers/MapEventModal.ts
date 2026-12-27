import type Phaser from 'phaser';
import type { RunState } from '../../models/RunState';
import type { GameEvent, EventDelta } from '../../models/Events';
import {
  applyEventChoice,
  captureEventState,
  diffEventState,
  makeBattleDelta,
  rollEvent,
} from '../../models/Events';
import {
  describeChoiceHint,
  deltaTone,
  EVENT_POOL_META,
  type ChoiceHint,
  type ChoiceHintTone,
  type DeltaTone,
} from '../../models/EventPresentation';
import { purchase } from '../../models/Shop';
import { UIFactory } from '../../utils/UIFactory';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { FONT_FAMILY, DEPTH_OVERLAY } from '../../constants/Layout';

export interface MapEventModalCallbacks {
  /** 事件触发伏兵战斗：弹窗已关闭，由调用方按契约进入 GameScene */
  onBattle(): void;
  /** 事件结算完毕（含流浪武士招募购买）：由调用方 applyVictory + 存档 + 重建地图 */
  onDone(): void;
}

/** 事件背景图 key 前缀：public/events/event_bg_<eventId>.jpg */
export function eventBgKey(eventId: string): string {
  return `event_bg_${eventId}`;
}

// ── 弹窗布局（2400×1080 画布）──────────────────────────────
// 面板 1360×920 居中：px=520, py=80 → 四边留白 ≥80（满足 ≥32 安全边距）。
// 纵向分区（相对面板顶）：徽标 36~82｜标题中心 132（66px）｜分隔线 190｜正文顶 220｜
// 正文底 = 选项区顶 - 48（滚动提示带）｜选项区底 = 920 - 44。
const PANEL_W = 1360;
const PANEL_H = 920;
const PANEL_RADIUS = 16;
const IMG_PAD = 8; // 背景图内嵌边距（露出面板金边）
const PAD_X = 64; // 面板左右内边距（正文、选项按钮共用）
const BADGE_TOP_OFF = 36;
const BADGE_H = 46;
const TITLE_Y_OFF = 132;
const DIVIDER_Y_OFF = 190;
const BODY_Y_OFF = 220;
const SCROLLBAR_RIGHT_OFF = 52; // 滚动条中心距面板右
const SCROLL_HINT_GAP = 24; // 滚动提示中心距正文底
const SCROLL_HINT_BAND = 48; // 正文区与下方元素之间预留给滚动提示的带状间距
const CHOICE_H = 100;
const CHOICE_GAP = 16;
const CHOICES_BOTTOM_OFF = 44;
const CONT_BTN_W = 400;
const CONT_BTN_H = 94;
const CHIP_H = 56;
const CHIP_GAP_X = 16;
const CHIP_GAP_Y = 12;
const CHIP_PAD_X = 26;
const CHIP_MIN_W = 140;
const CHIPS_GAP = 26; // 正文↔chips↔按钮之间的竖向间距

const TEXT_TITLE_COLOR = '#ffe9b0';
const TEXT_BODY_COLOR = '#f6ead0';

/** 选项提示色调：正向金、风险橙红、负面红、中性米灰（不可用时统一灰显） */
const HINT_COLORS: Record<ChoiceHintTone, string> = {
  good: '#ffd98a',
  bad: '#ff9a86',
  risky: '#ffb066',
  neutral: '#c9b896',
};
const HINT_DISABLED_COLOR = '#8f8779';

/** 结果 chips 配色：上涨金色 / 下降红色 / 战斗警示橙 / 中性灰 */
const CHIP_TONES: Record<DeltaTone, { fill: number; border: number; text: string }> = {
  good: { fill: 0x33260c, border: 0xd8b45c, text: '#ffe08a' },
  bad: { fill: 0x3a1512, border: 0xd86a5a, text: '#ffb3a6' },
  battle: { fill: 0x3a2208, border: 0xe08a3a, text: '#ffb066' },
  neutral: { fill: 0x262422, border: 0x6a6358, text: '#cfc6b4' },
};

/** 带阴影+高光描边的文字样式（shadow 深色投影、stroke 亮色高光描边） */
function glowingTextStyle(
  fontSize: string,
  opts?: {
    color?: string;
    strokeColor?: string;
    strokeThickness?: number;
    fontStyle?: string;
    align?: 'center' | 'left' | 'right' | 'justify';
    lineSpacing?: number;
    shadowBlur?: number;
  }
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontSize,
    fontFamily: FONT_FAMILY,
    fontStyle: opts?.fontStyle ?? 'bold',
    color: opts?.color ?? TEXT_BODY_COLOR,
    align: opts?.align ?? 'center',
    lineSpacing: opts?.lineSpacing ?? 14,
    stroke: opts?.strokeColor ?? '#2a1406',
    strokeThickness: opts?.strokeThickness ?? 4,
    shadow: {
      offsetX: 3,
      offsetY: 4,
      color: 'rgba(8, 2, 0, 0.9)',
      blur: opts?.shadowBlur ?? 6,
      stroke: true,
      fill: true,
    },
  };
}

const CONTINUE_BUTTON_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontSize: '34px',
  fontFamily: FONT_FAMILY,
  fontStyle: 'bold',
  color: '#ffe9b0',
  stroke: '#2a1008',
  strokeThickness: 3,
  shadow: {
    offsetX: 2,
    offsetY: 3,
    color: 'rgba(8, 2, 0, 0.85)',
    blur: 4,
    stroke: true,
    fill: true,
  },
};

interface ChipSpec {
  label: string;
  tone: DeltaTone;
}

interface ChoiceButtonOpts {
  x: number;
  y: number;
  w: number;
  h: number;
  index: number;
  label: string;
  hint: ChoiceHint;
  disabled: boolean;
  onClick: () => void;
}

/**
 * 地图事件弹窗 v4：
 * 抽取随机事件 → 稀有度徽标 + 标题 + 可滚动正文 → 带收益/风险预览与禁用态的选项按钮
 * → applyEventChoice 结算 → 结果页（风味描述 + 实际收益 chips）→「继续 / 迎战」分流。
 *
 * 视觉：深檀底 + 米白字 + 金边 + 四角回纹；事件背景插画铺底并叠加暗色渐变遮罩；
 * 交互：滚轮 / 触摸（指针）拖动 / 惯性滚动；不可用选项（通宝不足 / 满天命回血 /
 * 卜辞栏满 / 队伍已满等）灰显禁用并展示原因；关闭/切换时清理所有输入监听、惯性计时器、
 * 几何蒙版与补间，避免泄漏。
 */
export class MapEventModal {
  private container: Phaser.GameObjects.Container | null = null;

  // ── 滚动状态 ─────────────────────────────
  private scrollContent: Phaser.GameObjects.Text | null = null;
  private scrollThumbGfx: Phaser.GameObjects.Graphics | null = null;
  private scrollBaseY = 0;
  private scrollOffset = 0;
  private scrollMax = 0;
  private scrollGeom = { trackX: 0, areaY: 0, areaH: 0 };
  private dragging = false;
  private dragLastY = 0;
  private dragSamples: { t: number; y: number }[] = [];
  private inertiaEvent: Phaser.Time.TimerEvent | null = null;
  private inertiaVelocity = 0;
  private maskShapes: Phaser.GameObjects.Graphics[] = [];
  private fadeTween: Phaser.Tweens.Tween | null = null;

  private readonly onWheel = (pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[], deltaX: number, deltaY: number): void => {
    if (!this.scrollContent || this.scrollMax <= 0) return;
    this.stopInertia();
    this.scrollOffset += deltaY;
    this.applyScroll();
  };

  private readonly onDragMove = (pointer: Phaser.Input.Pointer): void => {
    if (!this.dragging) return;
    const dy = pointer.y - this.dragLastY;
    this.dragLastY = pointer.y;
    const now = this.scene.time.now;
    this.dragSamples.push({ t: now, y: pointer.y });
    if (this.dragSamples.length > 4) this.dragSamples.shift();
    this.scrollOffset -= dy;
    this.applyScroll();
  };

  private readonly onDragEnd = (): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.scene.input.off('pointermove', this.onDragMove);
    this.scene.input.off('pointerup', this.onDragEnd);
    this.scene.input.off('pointerupoutside', this.onDragEnd);

    // 惯性：取最近 ~120ms 的位移计算松手速度
    const now = this.scene.time.now;
    const recent = this.dragSamples.filter((s) => now - s.t <= 120);
    this.dragSamples = [];
    if (recent.length >= 2) {
      const first = recent[0]!;
      const last = recent[recent.length - 1]!;
      const dt = last.t - first.t;
      if (dt > 0) {
        const v = ((last.y - first.y) / dt) * 1000; // px/s（手指上移 = 内容下移）
        this.startInertia(-v);
        return;
      }
    }
    this.scrollContent?.setTint(0xffffff);
  };

  constructor(private readonly scene: Phaser.Scene) {}

  get isOpen(): boolean {
    return this.container !== null;
  }

  open(run: RunState, callbacks: MapEventModalCallbacks): void {
    const event = rollEvent(run, Math.random);
    this.showChoices(run, event, callbacks);
  }

  close(): void {
    this.dragging = false;
    this.scene.input.off('pointermove', this.onDragMove);
    this.scene.input.off('pointerup', this.onDragEnd);
    this.scene.input.off('pointerupoutside', this.onDragEnd);
    this.scene.input.off('wheel', this.onWheel);
    this.stopInertia();
    if (this.fadeTween) {
      this.fadeTween.remove();
      this.fadeTween = null;
    }
    for (const g of this.maskShapes) g.destroy();
    this.maskShapes = [];
    if (this.container) {
      this.scene.tweens.killTweensOf(this.container);
      this.container.destroy(true);
      this.container = null;
    }
    this.scrollContent = null;
    this.scrollThumbGfx = null;
    this.scrollOffset = 0;
    this.scrollMax = 0;
    this.dragSamples = [];
  }

  private playOpenFade(container: Phaser.GameObjects.Container): void {
    // 注意：不能从 alpha=0 起步 —— Phaser 的输入命中检测（inputCandidate → parent.willRender）
    // 会跳过 alpha=0 的容器子树；若淡入补间尚未推进（低帧率 / 后台标签页 / 无头截图），
    // 选项与「继续」按钮在淡入完成前会全部点不动。从 0.55 起步既保留淡入仪式感，又保证首帧即可交互。
    container.setAlpha(0.55);
    this.fadeTween = this.scene.tweens.add({
      targets: container,
      alpha: 1,
      duration: 160,
      ease: 'Sine.easeOut',
      onComplete: () => { this.fadeTween = null; },
    });
  }

  private stopInertia(): void {
    if (this.inertiaEvent) {
      this.inertiaEvent.remove(false);
      this.inertiaEvent = null;
    }
    this.inertiaVelocity = 0;
  }

  private startInertia(velocity: number): void {
    this.stopInertia();
    if (Math.abs(velocity) < 80) {
      this.scrollContent?.setTint(0xffffff);
      return;
    }
    this.inertiaVelocity = velocity;
    this.inertiaEvent = this.scene.time.addEvent({
      delay: 16,
      loop: true,
      callback: () => {
        if (!this.scrollContent) {
          this.stopInertia();
          return;
        }
        const dt = 0.016;
        this.scrollOffset += this.inertiaVelocity * dt;
        this.inertiaVelocity *= Math.exp(-4.2 * dt); // 指数衰减
        this.applyScroll();
        if (Math.abs(this.inertiaVelocity) < 60) {
          this.stopInertia();
        }
      },
    });
  }

  /** 应用滚动偏移并重绘滚动条（无滚动需求时不显示滚动条） */
  private applyScroll(): void {
    if (!this.scrollContent || !this.scrollThumbGfx) return;
    this.scrollOffset = Math.min(this.scrollMax, Math.max(0, this.scrollOffset));
    this.scrollContent.y = this.scrollBaseY - this.scrollOffset;

    const gfx = this.scrollThumbGfx;
    gfx.clear();
    if (this.scrollMax <= 0) return;

    const { trackX, areaY, areaH } = this.scrollGeom;
    const thumbH = Math.max(48, Math.min(areaH, (areaH / this.scrollContent.height) * areaH));
    const progress = this.scrollMax > 0 ? this.scrollOffset / this.scrollMax : 0;
    const thumbY = areaY + (areaH - thumbH) * progress;

    gfx.fillStyle(0x000000, 0.4);
    gfx.fillRoundedRect(trackX - 5, areaY, 10, areaH, 5);
    gfx.lineStyle(1, 0xc8a050, 0.4);
    gfx.strokeRoundedRect(trackX - 5, areaY, 10, areaH, 5);
    gfx.fillStyle(0xe8c878, 0.95);
    gfx.fillRoundedRect(trackX - 5, thumbY, 10, thumbH, 5);
  }

  // ── 背景 / 头部 ─────────────────────────────

  private buildBackdrop(
    container: Phaser.GameObjects.Container,
    event: GameEvent | null,
    px: number,
    py: number,
    bodyH: number,
  ): void {
    const radius = PANEL_RADIUS;

    // 1. 深色底板（图片内嵌时露出的金边由下面的描边提供）
    const panelBg = this.scene.add.graphics();
    panelBg.fillStyle(0x1a0f05, 0.96);
    panelBg.fillRoundedRect(px, py, PANEL_W, PANEL_H, radius);
    panelBg.lineStyle(2.5, 0xc8a050, 0.95);
    panelBg.strokeRoundedRect(px, py, PANEL_W, PANEL_H, radius);
    panelBg.lineStyle(1, 0x8a6830, 0.6);
    panelBg.strokeRoundedRect(px + 5, py + 5, PANEL_W - 10, PANEL_H - 10, radius - 3);
    container.add(panelBg);

    // 2. 事件背景插画（圆角蒙版 + cover 铺满）
    const imgX = px + IMG_PAD;
    const imgY = py + IMG_PAD;
    const imgW = PANEL_W - IMG_PAD * 2;
    const imgH = PANEL_H - IMG_PAD * 2;
    const key = event ? eventBgKey(event.id) : '';
    if (key && this.scene.textures.exists(key)) {
      const img = this.scene.add.image(px + PANEL_W / 2, py + PANEL_H / 2, key);
      const s = Math.max(imgW / img.width, imgH / img.height);
      img.setScale(s);
      // 圆角蒙版（记录以便 close 时销毁，避免 Graphics 泄漏）
      const maskShape = this.scene.add.graphics();
      maskShape.fillStyle(0xffffff, 1);
      maskShape.fillRoundedRect(imgX, imgY, imgW, imgH, radius);
      maskShape.setVisible(false);
      this.maskShapes.push(maskShape);
      img.setMask(maskShape.createGeometryMask());
      container.add(img);
    }

    // 3. 暗色遮罩：整体压暗 + 头部/正文区加深（近似纵向渐变，保证米白文字对比度）
    const dim = this.scene.add.graphics();
    dim.fillStyle(0x000000, 0.44);
    dim.fillRoundedRect(imgX, imgY, imgW, imgH, radius);
    // 头部区域加深，向下渐隐到正文顶部
    dim.fillGradientStyle(0x0c0602, 0x0c0602, 0x0c0602, 0x0c0602, 0.66, 0.66, 0.5, 0.5);
    dim.fillRect(imgX + radius, imgY, imgW - radius * 2, 190);
    dim.fillGradientStyle(0x0c0602, 0x0c0602, 0x0c0602, 0x0c0602, 0.5, 0.5, 0.0, 0.0);
    dim.fillRect(imgX + radius, imgY + 190, imgW - radius * 2, 34);
    // 正文阅读区底板（圆角暗色带，左右与面板保持 ≥40px 边距）
    dim.fillStyle(0x120803, 0.5);
    dim.fillRoundedRect(px + 40, py + BODY_Y_OFF - 18, PANEL_W - 80, Math.max(60, bodyH + 36), 14);
    container.add(dim);

    // 4. 四角回纹 + 菱形角饰（收在面板四角 48px 内，不与内容区相交）
    const ornament = this.scene.add.graphics();
    const inset = 16;
    const arm = 18;
    const corners = [
      { x: px + inset, y: py + inset, dx: 1, dy: 1 },
      { x: px + PANEL_W - inset, y: py + inset, dx: -1, dy: 1 },
      { x: px + inset, y: py + PANEL_H - inset, dx: 1, dy: -1 },
      { x: px + PANEL_W - inset, y: py + PANEL_H - inset, dx: -1, dy: -1 },
    ];
    for (const c of corners) {
      ornament.lineStyle(2, 0xc8a050, 0.9);
      ornament.beginPath();
      ornament.moveTo(c.x, c.y + c.dy * arm);
      ornament.lineTo(c.x, c.y);
      ornament.lineTo(c.x + c.dx * arm, c.y);
      ornament.strokePath();
      ornament.fillStyle(0xf0d9a0, 0.95);
      ornament.fillCircle(c.x, c.y, 3.5);
      // 小菱形角饰
      const mx = c.x + c.dx * (arm + 9);
      const my = c.y + c.dy * (arm + 9);
      const d = 6;
      ornament.fillStyle(0xc8a050, 0.65);
      ornament.fillTriangle(mx, my - d, mx + d, my, mx - d, my);
      ornament.fillTriangle(mx, my + d, mx + d, my, mx - d, my);
    }
    container.add(ornament);
  }

  /** 稀有度徽标（左上）+ 标题（居中）+ 分隔饰线 */
  private buildHeader(
    container: Phaser.GameObjects.Container,
    event: GameEvent,
    kicker: string,
    title: string,
    cx: number,
    px: number,
    py: number,
  ): void {
    const meta = EVENT_POOL_META[event.pool];
    const badgeX = px + PAD_X;
    const badgeY = py + BADGE_TOP_OFF;
    const badgeText = this.scene.add.text(
      badgeX + 24,
      badgeY + BADGE_H / 2,
      `◆ ${kicker} · ${meta.label}`,
      {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: meta.text,
      },
    ).setOrigin(0, 0.5);
    const badgeW = badgeText.width + 46;
    const badgeGfx = this.scene.add.graphics();
    badgeGfx.fillStyle(meta.fill, 0.94);
    badgeGfx.fillRoundedRect(badgeX, badgeY, badgeW, BADGE_H, BADGE_H / 2);
    badgeGfx.lineStyle(2, meta.border, 0.95);
    badgeGfx.strokeRoundedRect(badgeX, badgeY, badgeW, BADGE_H, BADGE_H / 2);
    badgeGfx.fillStyle(meta.accent, 0.95);
    badgeGfx.fillRoundedRect(badgeX + 9, badgeY + 12, 5, BADGE_H - 24, 2.5);
    container.add(badgeGfx);
    container.add(badgeText);

    // 标题（66px ≥ 52px）
    container.add(
      this.scene.add.text(cx, py + TITLE_Y_OFF, title, glowingTextStyle('66px', {
        color: TEXT_TITLE_COLOR,
        strokeColor: '#fff3d0',
        strokeThickness: 5,
        shadowBlur: 10,
      })).setOrigin(0.5),
    );

    // 标题分隔饰线：两侧细线 + 中央菱形
    const divY = py + DIVIDER_Y_OFF;
    const div = this.scene.add.graphics();
    div.lineStyle(1.5, 0xc8a050, 0.75);
    div.lineBetween(cx - 210, divY, cx - 18, divY);
    div.lineBetween(cx + 18, divY, cx + 210, divY);
    div.fillStyle(0xf0d9a0, 0.95);
    div.fillTriangle(cx, divY - 8, cx + 8, divY, cx - 8, divY);
    div.fillTriangle(cx, divY + 8, cx + 8, divY, cx - 8, divY);
    container.add(div);
  }

  // ── 正文滚动区 ─────────────────────────────

  /** 构建正文滚动区：中文强制换行 + 蒙版 + 滚轮/触摸拖动/惯性滚动 + 可见滚动条 + 滚动提示 */
  private buildScrollBody(
    container: Phaser.GameObjects.Container,
    text: string,
    px: number,
    py: number,
    areaH: number,
  ): void {
    const areaX = px + PAD_X;
    const areaY = py + BODY_Y_OFF;
    // 右侧留 48px 给滚动条（滚动条中心 px+PANEL_W-52）
    const areaW = PANEL_W - PAD_X * 2 - 48;
    const trackX = px + PANEL_W - SCROLLBAR_RIGHT_OFF;

    const body = UIFactory.wrappedText(
      this.scene,
      areaX,
      areaY,
      text,
      glowingTextStyle('32px', {
        color: TEXT_BODY_COLOR,
        strokeColor: '#1c0e04',
        strokeThickness: 3,
        fontStyle: 'normal',
        align: 'left',
        lineSpacing: 14,
        shadowBlur: 5,
      }),
      areaW,
    ).setOrigin(0, 0);
    this.scrollContent = body;
    this.scrollBaseY = areaY;
    this.scrollGeom = { trackX, areaY, areaH };
    this.scrollMax = Math.max(0, body.height - areaH);
    this.scrollOffset = 0;

    // 蒙版：仅正文区可见（记录以便 close 时销毁）
    const maskShape = this.scene.add.graphics();
    maskShape.fillStyle(0xffffff, 1);
    maskShape.fillRect(areaX - 6, areaY - 6, areaW + 12, areaH + 12);
    maskShape.setVisible(false);
    this.maskShapes.push(maskShape);
    body.setMask(maskShape.createGeometryMask());
    container.add(body);

    // 滚动提示：仅在内容超出一屏（可滚动）时显示
    if (this.scrollMax > 0) {
      container.add(this.scene.add.text(
        px + PANEL_W / 2,
        areaY + areaH + SCROLL_HINT_GAP,
        '↕ 上下滑动阅读 ↕',
        {
          fontSize: '26px',
          fontFamily: FONT_FAMILY,
          fontStyle: 'bold',
          color: '#e8d19a',
          stroke: '#1a0c02',
          strokeThickness: 3,
        },
      ).setOrigin(0.5).setAlpha(0.88));
    }

    // 滚动条
    const thumbGfx = this.scene.add.graphics();
    container.add(thumbGfx);
    this.scrollThumbGfx = thumbGfx;
    this.applyScroll();

    // 正文拖动区（仅正文区，不遮挡底部选项按钮）
    const dragZone = this.scene.add.zone(
      px + PAD_X + areaW / 2,
      areaY + areaH / 2,
      areaW + 24,
      areaH,
    ).setInteractive({ cursor: 'grab' });
    dragZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.scrollMax <= 0) return;
      this.stopInertia();
      this.dragging = true;
      this.dragLastY = pointer.y;
      this.dragSamples = [{ t: this.scene.time.now, y: pointer.y }];
      this.scene.input.off('pointermove', this.onDragMove);
      this.scene.input.off('pointerup', this.onDragEnd);
      this.scene.input.off('pointerupoutside', this.onDragEnd);
      this.scene.input.on('pointermove', this.onDragMove);
      this.scene.input.on('pointerup', this.onDragEnd);
      this.scene.input.on('pointerupoutside', this.onDragEnd);
    });
    container.add(dragZone);
  }

  // ── 选项按钮（序号 + 主文案 + 收益/风险提示 + 禁用态） ─────────────

  private buildChoiceButton(container: Phaser.GameObjects.Container, opts: ChoiceButtonOpts): void {
    const { x, y, w, h, index, label, hint, disabled, onClick } = opts;
    const left = x - w / 2;
    const top = y - h / 2;

    const gfx = this.scene.add.graphics();
    const draw = (hover: boolean): void => {
      gfx.clear();
      if (disabled) {
        gfx.fillStyle(0x231d17, 0.94);
        gfx.fillRoundedRect(left, top, w, h, 12);
        gfx.lineStyle(2, 0x5a5148, 0.8);
        gfx.strokeRoundedRect(left, top, w, h, 12);
        return;
      }
      gfx.fillStyle(hover ? 0x6b3a20 : 0x4a2814, 0.97);
      gfx.fillRoundedRect(left, top, w, h, 12);
      // 左侧高亮饰条
      gfx.fillStyle(hover ? 0xf0d9a0 : 0xc8a050, hover ? 0.95 : 0.75);
      gfx.fillRoundedRect(left + 10, top + 16, 6, h - 32, 3);
      gfx.lineStyle(2, hover ? 0xf0d9a0 : 0xc8a050, 0.95);
      gfx.strokeRoundedRect(left, top, w, h, 12);
    };
    draw(false);
    container.add(gfx);

    // 序号圆章
    const badgeX = left + 56;
    const badgeGfx = this.scene.add.graphics();
    badgeGfx.fillStyle(disabled ? 0x3a3632 : 0x2a1608, 1);
    badgeGfx.fillCircle(badgeX, y, 23);
    badgeGfx.lineStyle(2, disabled ? 0x6a6258 : 0xc8a050, 0.95);
    badgeGfx.strokeCircle(badgeX, y, 23);
    container.add(badgeGfx);
    container.add(this.scene.add.text(badgeX, y, String(index), {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: disabled ? '#8f8779' : '#ffe9b0',
    }).setOrigin(0.5));

    // 主文案（34px）
    const textX = left + 98;
    container.add(this.scene.add.text(textX, y - 19, label, {
      fontSize: '34px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: disabled ? '#9a917f' : '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 3,
    }).setOrigin(0, 0.5));

    // 收益 / 风险提示（28px，按语义着色；不可用时灰显并展示原因）
    const hintText = this.scene.add.text(textX, y + 23, hint.text, {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'normal',
      color: disabled ? HINT_DISABLED_COLOR : HINT_COLORS[hint.tone],
    }).setOrigin(0, 0.5);
    container.add(hintText);

    // 右侧箭头 / 禁用标记
    container.add(this.scene.add.text(left + w - 42, y, disabled ? '✕' : '▸', {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: disabled ? '#6a6258' : '#e8c878',
    }).setOrigin(0.5));

    if (disabled) return; // 不可用选项不注册交互，杜绝误点

    const zone = this.scene.add.zone(x, y, w, h).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => draw(true));
    zone.on('pointerout', () => draw(false));
    let chosen = false;
    zone.on('pointerdown', () => {
      // 事件选项必须只结算一次：快速双击/连点忽略后续 pointerdown
      if (chosen) return;
      chosen = true;
      zone.disableInteractive();
      draw(true);
      onClick();
    });
    container.add(zone);
  }

  // ── 选择页 ─────────────────────────────

  private showChoices(run: RunState, event: GameEvent, callbacks: MapEventModalCallbacks): void {
    this.close();

    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const px = (width - PANEL_W) / 2;
    const py = (height - PANEL_H) / 2;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.container = container;

    container.add(UIFactory.modalOverlay(this.scene, width, height, () => { /* 事件必须做出选择 */ }));
    // 面板点击拦截层（防点击穿透到遮罩；选项 zone 在之后加入，位于其上）
    container.add(this.scene.add.zone(cx, py + PANEL_H / 2, PANEL_W, PANEL_H).setInteractive());

    // 选项区纵向占位：最多 3 项（3×100 + 2×16 = 332），2 项时正文获得更多空间
    const n = event.choices.length;
    const choicesH = n * CHOICE_H + Math.max(0, n - 1) * CHOICE_GAP;
    const choicesBottom = py + PANEL_H - CHOICES_BOTTOM_OFF;
    const choicesTop = choicesBottom - choicesH;
    const bodyTop = py + BODY_Y_OFF;
    const bodyH = Math.max(140, choicesTop - SCROLL_HINT_BAND - bodyTop);

    this.buildBackdrop(container, event, px, py, bodyH);
    this.buildHeader(container, event, '遭遇', event.title, cx, px, py);
    this.buildScrollBody(container, event.description, px, py, bodyH);

    event.choices.forEach((choice, idx) => {
      const hint = describeChoiceHint(run, choice);
      this.buildChoiceButton(container, {
        x: cx,
        y: choicesTop + CHOICE_H / 2 + idx * (CHOICE_H + CHOICE_GAP),
        w: PANEL_W - PAD_X * 2,
        h: CHOICE_H,
        index: idx + 1,
        label: choice.label,
        hint,
        disabled: hint.disabled === true,
        onClick: () => {
          GameAudioManager.playSfx(this.scene, 'sfx_button');
          this.resolve(run, event, idx, callbacks);
        },
      });
    });

    this.scene.input.on('wheel', this.onWheel);
    this.playOpenFade(container);
  }

  // ── 结算与结果页 ─────────────────────────────

  private resolve(run: RunState, event: GameEvent, choiceIdx: number, callbacks: MapEventModalCallbacks): void {
    const choice = event.choices[choiceIdx];
    const before = captureEventState(run);
    const result = applyEventChoice(run, event, choiceIdx, Math.random);

    let description = result.description;
    let deltas: EventDelta[] = result.deltas ?? [];
    if (result.shopItem) {
      const purchased = purchase(run, result.shopItem);
      description += purchased ? '招募成功！' : '（通宝不足或阵容已满，招募作罢。）';
      // 购买发生在 applyEventChoice 之后：重新对比前后状态，纳入招募/扣款的实际变化
      deltas = diffEventState(before, run);
      if (result.startBattle) {
        deltas.push(makeBattleDelta(run, choice?.effect.type === 'battle_with_reward'));
      }
    }

    this.showResult(event, description, result.startBattle === true, deltas, result.success, callbacks);
  }

  private showResult(
    event: GameEvent,
    description: string,
    startBattle: boolean,
    deltas: EventDelta[],
    success: boolean,
    callbacks: MapEventModalCallbacks,
  ): void {
    this.close();

    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const px = (width - PANEL_W) / 2;
    const py = (height - PANEL_H) / 2;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.container = container;

    container.add(UIFactory.modalOverlay(this.scene, width, height, () => { /* 等待点击继续 */ }));
    container.add(this.scene.add.zone(cx, py + PANEL_H / 2, PANEL_W, PANEL_H).setInteractive());

    // 1. chips 先测量文本宽度 → 贪心分行 → 得到 chips 区高度，再决定正文高度
    const chipSpecs: ChipSpec[] = deltas.length > 0
      ? deltas.map((d) => ({ label: d.label, tone: deltaTone(d) }))
      : [{
          label: success ? '此次际遇未带来实际变化' : '此愿未成 · 未产生变化',
          tone: 'neutral' as DeltaTone,
        }];
    const chipTexts = chipSpecs.map((spec) => this.scene.add.text(0, 0, spec.label, {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: CHIP_TONES[spec.tone].text,
    }).setOrigin(0, 0.5).setVisible(false));
    const chipWidths = chipTexts.map((t) => Math.max(CHIP_MIN_W, Math.ceil(t.width) + CHIP_PAD_X * 2));
    const maxChipsW = PANEL_W - PAD_X * 2;
    const rows: { indices: number[]; width: number }[] = [];
    for (let i = 0; i < chipSpecs.length; i++) {
      const w = chipWidths[i]!;
      const last = rows[rows.length - 1];
      if (last && last.width + CHIP_GAP_X + w <= maxChipsW) {
        last.width += CHIP_GAP_X + w;
        last.indices.push(i);
      } else {
        rows.push({ indices: [i], width: w });
      }
    }
    const chipsH = rows.length * CHIP_H + Math.max(0, rows.length - 1) * CHIP_GAP_Y;

    const buttonTop = py + PANEL_H - CHOICES_BOTTOM_OFF - CONT_BTN_H;
    const chipsBottom = buttonTop - CHIPS_GAP;
    const chipsTop = chipsBottom - chipsH;
    const bodyTop = py + BODY_Y_OFF;
    // 正文底与 chips 之间同样预留滚动提示带（48px），避免「上下滑动阅读」与 chips 重叠
    const bodyH = Math.max(120, chipsTop - SCROLL_HINT_BAND - bodyTop);

    // 2. 背景 / 头部 / 正文
    this.buildBackdrop(container, event, px, py, bodyH);
    this.buildHeader(container, event, '际遇', '际 遇', cx, px, py);
    this.buildScrollBody(container, description, px, py, bodyH);

    // 3. 放置 chips（底色在山形前插入，文字置于其上）
    let rowY = chipsTop;
    for (const row of rows) {
      let x = cx - row.width / 2;
      for (const i of row.indices) {
        const spec = chipSpecs[i]!;
        const w = chipWidths[i]!;
        const tone = CHIP_TONES[spec.tone];
        const bg = this.scene.add.graphics();
        bg.fillStyle(tone.fill, 0.96);
        bg.fillRoundedRect(x, rowY, w, CHIP_H, CHIP_H / 2);
        bg.lineStyle(2, tone.border, 0.95);
        bg.strokeRoundedRect(x, rowY, w, CHIP_H, CHIP_H / 2);
        container.add(bg);
        const t = chipTexts[i]!;
        t.setVisible(true).setPosition(x + w / 2, rowY + CHIP_H / 2).setOrigin(0.5);
        container.add(t);
        x += w + CHIP_GAP_X;
      }
      rowY += CHIP_H + CHIP_GAP_Y;
    }

    // 4. 继续 / 迎战（高 94 ≥ 84）
    const btn = UIFactory.button(
      this.scene,
      cx,
      buttonTop + CONT_BTN_H / 2,
      startBattle ? '⚔' : '▸',
      startBattle ? '迎 战' : '继 续',
      () => {
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        this.close();
        if (startBattle) {
          callbacks.onBattle();
        } else {
          callbacks.onDone();
        }
      },
      { w: CONT_BTN_W, h: CONT_BTN_H, textStyle: CONTINUE_BUTTON_STYLE },
    );
    container.add(btn);

    this.scene.input.on('wheel', this.onWheel);
    this.playOpenFade(container);
  }
}
