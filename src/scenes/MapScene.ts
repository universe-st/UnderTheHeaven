import Phaser from 'phaser';
import type { EnemyCharacterId } from '../models/Character';
import { ENEMY_CHARACTER_LIST, PLAYER_CHARACTERS } from '../models/Character';
import type { MapNode, NodeType, RunState, BuCiCard } from '../models/RunState';
import { enemyVitalityFor, isRunComplete, isRunOver, chapterStartFloor, runTopBarText, ROSTER_MAX } from '../models/RunState';
import { getGameMode } from '../models/GameModes';
import * as RunManager from '../models/RunManager';
import { UIFactory } from '../utils/UIFactory';
import { addFilterMaskIfSupported } from '../utils/filterMask';
import {
  MAP_FUTURE_ALPHA,
  MAP_HINT_FONT_SIZE,
  MAP_HINT_LINE_OFFSET,
  MAP_LABEL_FONT_SIZE,
  MAP_LABEL_HALF_W,
  MAP_LABEL_OFFSET_Y,
  MAP_LINK_STYLES,
  MAP_MISSED_ALPHA,
  MAP_NODE_RADIUS,
  MAP_READY_LABEL,
  MAP_READY_PILL_CENTER_Y,
  MAP_READY_PILL_H,
  ROSTER_AVATAR_SIZE,
  ROSTER_BADGE_LEFT_PAD,
  ROSTER_CARD_AVATAR_CENTER_Y,
  ROSTER_CARD_NAME_CENTER_Y,
  ROSTER_COLS,
  ROSTER_EMPTY_BUCI_H,
  classifyMapLink,
  computeDragHintPosition,
  computeLayerBandGeometry,
  computeLinkGeometry,
  computeRosterLayout,
  computeScrollPanel,
  shouldShowDragHint,
  type LayerBandGeometry,
} from '../utils/mapVisuals';
import { GameAudioManager } from '../utils/GameAudioManager';
import { FONT_FAMILY, AVATAR_SOURCE_SIZE, DEPTH_BG, DEPTH_OVERLAY, DEPTH_UI, DEPTH_OVERLAY_TEXT, NODE_ICON_DISPLAY, CURRENCY_ICON_DISPLAY } from '../constants/Layout';
import { applyAnimationSpeed } from '../settings/GameSettings';
import { getSafeInsets, SAFE_EDGE_X_BASE } from '../utils/SafeArea';
import { MapEventModal } from './managers/MapEventModal';
import { RestModal } from './managers/RestModal';
import { DeckModal } from './managers/DeckModal';
import { BuciBarManager } from './managers/BuciBarManager';
import { rollEvent, applyEventChoice } from '../models/Events';
import { applyRestOption, type RestOptionId } from '../models/RestSite';
import { paginatePassAnyNodeCandidates, rankPassAnyNodeCandidates } from '../models/NodeChoice';
import { purchase } from '../models/Shop';
import {
  triggerSkipBattle,
  triggerEventAutopick,
  applyNodeEnterHooks,
  resolvePassAnyNode,
  resolveAdvanceFloor,
} from '../engine/BuciEffects';

/** 与 GameScene 的 runMode 契约负载 */
interface RunModePayload {
  nodeId: string;
  nodeType: NodeType;
  floor: number;
  enemyId: EnemyCharacterId;
  enemyVitality: number;
}

const LAYER_STRIDE = 210;
const CONTENT_PAD_TOP = 170;
const CONTENT_PAD_BOTTOM = 210;
const NODE_RADIUS = MAP_NODE_RADIUS;
const TOP_BAR_H = 96;
const TOP_BUTTON_W = 240;
const TOP_BUTTON_H = 64;
const TOP_BUTTON_GAP = 16;

/** 节点图标：加载键（古风水墨 PNG，见 LoadingScene.loadAssets） */
const NODE_ICONS: Record<NodeType, string> = {
  normal: 'node_normal_gold',
  elite: 'node_elite',
  boss: 'node_boss',
  shop: 'node_shop',
  event: 'node_event',
  rest: 'node_rest',
};

const NODE_LABELS: Record<NodeType, string> = {
  normal: '普通',
  elite: '精英',
  boss: 'Boss',
  shop: '黄金台',
  event: '事件',
  rest: '驿站',
};

const NODE_DESCS: Record<NodeType, string> = {
  normal: '普通战斗\n胜利奖励：通宝 8-15',
  elite: '精英战斗\n强敌当前，胜利奖励：通宝 20-30',
  boss: 'Boss 战\n守关强敌，战败天命损失双倍',
  shop: '黄金台\n招募人物、购置卜辞',
  event: '事件\n未知的际遇',
  rest: '驿站\n歇脚回复天命、操练牌技或整理行囊',
};

export class MapScene extends Phaser.Scene {
  private mapContainer: Phaser.GameObjects.Container | null = null;
  private mapBackdrop: Phaser.GameObjects.Container | null = null;
  private mapHint: Phaser.GameObjects.Container | null = null;
  private rosterModal: Phaser.GameObjects.Container | null = null;
  private rosterBody: Phaser.GameObjects.Container | null = null;
  private rosterMask: Phaser.GameObjects.Graphics | null = null;
  private rosterScrollGfx: Phaser.GameObjects.Graphics | null = null;
  private rosterScrollMax = 0;
  private rosterScrollOffset = 0;
  private rosterViewportTop = 0;
  private rosterViewportH = 0;
  private rosterScrollTrack = { x: 0, y: 0, w: 0, h: 0 };
  private rosterDragging = false;
  private rosterDragStartY = 0;
  private rosterDragStartOffset = 0;
  private confirmModal: Phaser.GameObjects.Container | null = null;
  private nodeChooser: Phaser.GameObjects.Container | null = null;
  private eventModal: MapEventModal;
  private restModal: RestModal;
  private deckModal: DeckModal;
  private destinyText: Phaser.GameObjects.Text | null = null;
  private tongbaoText: Phaser.GameObjects.Text | null = null;
  private tongbaoIcon: Phaser.GameObjects.Image | null = null;
  private floorText: Phaser.GameObjects.Text | null = null;
  private buciBar: BuciBarManager | null = null;
  private isDragging = false;
  private dragMoved = false;
  private dragStartY = 0;
  private mapStartY = 0;

  /** 阵容弹窗滚动（滚轮 / 拖动）——箭头字段便于 add/off 成对注销 */
  private readonly onRosterWheel = (_p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number): void => {
    if (!this.rosterModal || this.rosterScrollMax <= 0) return;
    this.setRosterScroll(this.rosterScrollOffset + dy);
  };

  private readonly onRosterPointerMove = (p: Phaser.Input.Pointer): void => {
    if (!this.rosterModal || !this.rosterDragging || this.rosterScrollMax <= 0) return;
    this.setRosterScroll(this.rosterDragStartOffset + (this.rosterDragStartY - p.y));
  };

  private readonly onRosterPointerUp = (): void => {
    this.rosterDragging = false;
  };

  private readonly onRosterEscape = (): void => {
    if (this.rosterModal) this.closeRosterModal();
  };

  constructor() {
    super({ key: 'MapScene' });
    this.eventModal = new MapEventModal(this);
    this.restModal = new RestModal(this);
    this.deckModal = new DeckModal(this);
  }

  private resetSceneState(): void {
    this.mapContainer?.destroy();
    this.mapContainer = null;
    this.mapBackdrop?.destroy();
    this.mapBackdrop = null;
    this.mapHint?.destroy();
    this.mapHint = null;
    this.closeRosterModal();
    this.confirmModal?.destroy();
    this.confirmModal = null;
    this.nodeChooser?.destroy(true);
    this.nodeChooser = null;
    this.eventModal.close();
    this.restModal.close();
    this.deckModal.close();
    this.buciBar?.destroy();
    this.buciBar = null;
    this.destinyText = null;
    this.tongbaoText = null;
    this.tongbaoIcon = null;
    this.floorText = null;
    this.isDragging = false;
    this.dragMoved = false;
    this.tweens.killAll();
  }

  create(): void {
    this.resetSceneState();
    applyAnimationSpeed(this);

    const existingRun = RunManager.getRun();
    if (existingRun && isRunOver(existingRun)) {
      this.scene.start('RunEndScene', { victory: false });
      return;
    }
    if (existingRun && isRunComplete(existingRun)) {
      this.scene.start('RunEndScene', { victory: true });
      return;
    }
    if (!existingRun) {
      RunManager.startNewRun();
    }

    const { width, height } = this.scale;
    this.cameras.main.fadeIn(300);

    UIFactory.darkBgWithBorder(this, width, height, 8);

    this.buildMap();
    this.buildTopBar();
    this.buildBuciBar();
    this.setupDragInput();
    this.showPendingInterest();

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    GameAudioManager.playBgm(this, 'bgm_menu', { loop: true });
  }

  // ── 地图布局 ──

  /** 当前章节地图高度：按当前 layers 层数（快速/无尽 9 层、标准 36 层）计算 */
  private contentHeight(): number {
    const layerCount = RunManager.getRun()?.layers.length ?? 1;
    return CONTENT_PAD_TOP + Math.max(0, layerCount - 1) * LAYER_STRIDE + CONTENT_PAD_BOTTOM;
  }

  /** 当前章节第一层的全局楼层号（无尽第 2 轮为 10，其余为 1） */
  private currentChapterStartFloor(): number {
    const run = RunManager.getRun();
    return run ? chapterStartFloor(run) : 1;
  }

  /** 章节第一层在底部，章节最后一层在顶部（基于全局楼层号与当前章节起始层计算） */
  private layerY(floor: number): number {
    return this.contentHeight() - CONTENT_PAD_BOTTOM - (floor - this.currentChapterStartFloor()) * LAYER_STRIDE;
  }

  private nodeX(node: MapNode, layerCount: number, cx: number): number {
    return cx + (node.index - (layerCount - 1) / 2) * 400;
  }

  private clampMapY(y: number): number {
    const minY = this.scale.height - this.contentHeight() - 30;
    return Phaser.Math.Clamp(y, minY, 0);
  }

  private buildMap(): void {
    const run = RunManager.getRun();
    if (!run) return;

    this.buildMapBackdrop();

    const { width, height } = this.scale;
    const cx = width / 2;
    const scroll = computeScrollPanel(width, height, TOP_BAR_H);
    const currentY = this.layerY(run.floor);

    this.mapContainer?.destroy();
    const container = this.add.container(0, 0);

    // 当前层横向金带（画在连线与节点之下，不参与交互；y ∈ [currentY-92, currentY+50]）
    const band = computeLayerBandGeometry(currentY, scroll.left, scroll.width);
    const bandGfx = this.add.graphics();
    this.drawCurrentLayerBand(bandGfx, band);
    container.add(bandGfx);
    // 当前层小印章（卷轴左侧，随地图滚动；宽 116、高 112，竖向 y ∈ [currentY-56, currentY+56]）
    container.add(this.createCurrentLayerSeal(run.floor, scroll.left, currentY));

    // 相邻层节点连线：按权重分类（已走路径 / 通往当前层 / 当前节点→上层 / 其余暗线），
    // 两端按节点圆与标签的排除区修剪，不穿过图标与文字。
    const linkGfx = this.add.graphics();
    for (let f = 0; f < run.layers.length - 1; f++) {
      const lower = run.layers[f]!;
      const upper = run.layers[f + 1]!;
      for (const a of lower) {
        for (const b of upper) {
          const kind = classifyMapLink(a, b, run.floor);
          const style = MAP_LINK_STYLES[kind];
          const geo = computeLinkGeometry(
            this.nodeX(a, lower.length, cx), this.layerY(a.floor),
            this.nodeX(b, upper.length, cx), this.layerY(b.floor),
          );
          if (!geo) continue;
          if (kind === 'path') {
            linkGfx.lineStyle(style.width + 3, style.color, 0.16);
            linkGfx.lineBetween(geo.x1, geo.y1, geo.x2, geo.y2);
          }
          linkGfx.lineStyle(style.width, style.color, style.alpha);
          linkGfx.lineBetween(geo.x1, geo.y1, geo.x2, geo.y2);
        }
      }
    }
    container.add(linkGfx);

    for (const layer of run.layers) {
      for (const node of layer) {
        container.add(this.createNode(node, layer.length, cx, run));
      }
    }

    this.mapContainer = container;
    container.y = this.clampMapY(height * 0.5 - currentY);

    // 固定操作提示：仅内容高度超过一屏时显示
    this.buildDragHint();
  }

  private createNode(node: MapNode, layerCount: number, cx: number, run: RunState): Phaser.GameObjects.Container {
    const nc = this.add.container(this.nodeX(node, layerCount, cx), this.layerY(node.floor));
    const r = NODE_RADIUS;
    const isPast = node.floor < run.floor;
    const selectable = node.floor === run.floor && !node.cleared && !isRunComplete(run);

    const g = this.add.graphics();
    if (isPast) {
      if (node.cleared) {
        g.fillStyle(0x33281a, 1);
        g.lineStyle(2, 0x8a7448, 0.9);
      } else {
        g.fillStyle(0x160e08, 1);
        g.lineStyle(1.5, 0x4a3a24, 0.8);
      }
    } else if (selectable) {
      g.fillStyle(0x2a1709, 1);
      g.lineStyle(2.5, 0xd4a843, 1);
    } else {
      g.fillStyle(0x160e08, 1);
      g.lineStyle(1.5, 0x6a4e34, 0.85);
    }
    g.fillCircle(0, 0, r);
    g.strokeCircle(0, 0, r);
    nc.add(g);

    // 图标：古风 PNG，按状态调节明暗（已过层压暗；未来层由容器整体调亮至可读）
    const icon = this.add.image(0, -2, NODE_ICONS[node.type]).setOrigin(0.5);
    icon.setScale(NODE_ICON_DISPLAY / icon.width);
    if (isPast) {
      icon.setAlpha(node.cleared ? 0.75 : 0.35);
    }
    nc.add(icon);

    if (isPast) {
      nc.add(this.add.text(r - 6, -r + 6, node.cleared ? '✓' : '✗', {
        fontSize: '30px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: node.cleared ? '#a8d070' : '#a05030',
        stroke: '#1a0a04',
        strokeThickness: 3,
      }).setOrigin(0.5));
    }

    // 层·类型标签：26px 基线（中心 y=+80 → y ∈ [60,100]，与当前层横带底 gap 10、与下一层节点圆顶 gap 64）；
    // 过宽（无尽大层数/极端文案）时等比压缩，防止溢出到相邻列。
    const labelColor = selectable ? '#ffe1a0' : node.cleared ? '#d8c48a' : isPast ? '#94825f' : '#c4b084';
    const label = this.add.text(0, MAP_LABEL_OFFSET_Y, `第${node.floor}层·${NODE_LABELS[node.type]}`, {
      fontSize: `${MAP_LABEL_FONT_SIZE}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: labelColor,
      stroke: '#140a04',
      strokeThickness: 3,
    }).setOrigin(0.5);
    const maxLabelW = MAP_LABEL_HALF_W * 2;
    if (label.width > maxLabelW) {
      label.setScale(maxLabelW / label.width);
    }
    nc.add(label);

    if (selectable) {
      // 脉冲金色描边（半径 r+10，不压 26px 标签）
      const glow = this.add.graphics();
      glow.lineStyle(3, 0xe8c060, 0.95);
      glow.strokeCircle(0, 0, r + 10);
      glow.setAlpha(0.25);
      nc.add(glow);
      this.tweens.add({
        targets: glow,
        alpha: 0.95,
        duration: 900,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });

      // 「可前往」标签：节点标签正下方（y 中心 128，高 36；与标签底 gap 10、与下一层节点圆顶 gap 18）
      const pillW = 104;
      const pillTop = MAP_READY_PILL_CENTER_Y - MAP_READY_PILL_H / 2;
      const pill = this.add.graphics();
      pill.fillStyle(0x2a1709, 0.94);
      pill.fillRoundedRect(-pillW / 2, pillTop, pillW, MAP_READY_PILL_H, MAP_READY_PILL_H / 2);
      pill.lineStyle(1.5, 0xd4a843, 0.9);
      pill.strokeRoundedRect(-pillW / 2, pillTop, pillW, MAP_READY_PILL_H, MAP_READY_PILL_H / 2);
      nc.add(pill);
      nc.add(this.add.text(0, MAP_READY_PILL_CENTER_Y, MAP_READY_LABEL, {
        fontSize: '26px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
        stroke: '#0a0603',
        strokeThickness: 2,
      }).setOrigin(0.5));

      // 热区 132×202（不缩小，≥66px）：覆盖节点圆 + 标签 + 「可前往」，y ∈ [-56, +146]
      const zoneTop = -(r + 10);
      const zoneBottom = MAP_READY_PILL_CENTER_Y + MAP_READY_PILL_H / 2;
      const zone = this.add.zone(0, (zoneTop + zoneBottom) / 2, r * 2 + 40, zoneBottom - zoneTop)
        .setInteractive({ cursor: 'pointer' });
      zone.on('pointerup', () => {
        if (!this.dragMoved) {
          this.onNodeTapped(node);
        }
      });
      nc.add(zone);
    }

    // 未来层：容器 0.72（≥0.55）保持可读，图标再略压；已过未清理岔路 0.6
    if (!isPast && !selectable) {
      icon.setAlpha(0.86);
      nc.setAlpha(MAP_FUTURE_ALPHA);
    } else if (isPast && !node.cleared) {
      nc.setAlpha(MAP_MISSED_ALPHA);
    }

    return nc;
  }

  /** 当前层横向金带：极低 alpha 金色晕 + 上下边线（不注册交互）；y 区间 [centerY-92, centerY+50] */
  private drawCurrentLayerBand(g: Phaser.GameObjects.Graphics, band: LayerBandGeometry): void {
    const { x, y, width: w, height: h, centerY } = band;
    g.fillStyle(0xd4a843, 0.03);
    g.fillRoundedRect(x, y, w, h, 18);
    g.fillStyle(0xe0b85a, 0.04);
    g.fillRoundedRect(x + 40, centerY - 62, w - 80, 108, 16);
    g.fillStyle(0xf0c66a, 0.045);
    g.fillRoundedRect(x + 120, centerY - 42, w - 240, 68, 14);
    g.lineStyle(1.5, 0xd4a843, 0.26);
    g.lineBetween(x + 36, y + 1, x + w - 36, y + 1);
    g.lineBetween(x + 36, y + h - 1, x + w - 36, y + h - 1);
    g.fillStyle(0xf0d088, 0.5);
    g.fillCircle(x + 20, centerY - 2, 4);
    g.fillCircle(x + w - 20, centerY - 2, 4);
  }

  /**
   * 当前层小印章（卷轴左侧，随地图滚动）。
   * 边界：宽 116、高 112 → 竖向 y ∈ [layerY-56, layerY+56]（在横带 [layerY-92, layerY+50] 内，
   * 不与上一/下一层节点标签（±104 处）重叠，gap ≥48）；横向在卷轴左缘内缩 14，
   * 2400 画布下右缘 x=590，与最左节点光环左缘 x=744 gap=154；1280 画布下 gap=14 ≥10。
   */
  private createCurrentLayerSeal(floor: number, scrollLeft: number, layerY: number): Phaser.GameObjects.Container {
    const w = 116;
    const h = 112;
    const seal = this.add.container(scrollLeft + 14 + w / 2, layerY);
    const g = this.add.graphics();
    g.fillStyle(0x1c1008, 0.94);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 8);
    g.lineStyle(2, 0xd4a843, 0.85);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 8);
    g.lineStyle(1, 0xb89040, 0.4);
    g.strokeRoundedRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 5);
    seal.add(g);
    const lineStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontSize: '26px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#0a0603',
      strokeThickness: 2,
    };
    seal.add(this.add.text(0, -36, '当前', lineStyle).setOrigin(0.5));
    seal.add(this.add.text(0, 0, '所在', lineStyle).setOrigin(0.5));
    seal.add(this.add.text(0, 36, `第${floor}层`, { ...lineStyle, color: '#d8b878' }).setOrigin(0.5));
    return seal;
  }

  // ── 地图氛围（固定层，不随拖动迁移；不注册交互，不拦截节点点击，不缩热区） ──

  /**
   * 古卷/水墨氛围：居中纵向卷轴（computeScrollPanel：顶栏下方 y=104 → 画布底 y=1072；宽 1480）+
   * 深檀半透明底 + 极淡纸纹/云纹/远山剪影 + 两侧卷轴轴杆 + 外侧淡墨暗角。
   * 全部程序化 Graphics，固定在屏幕坐标（depth = DEPTH_BG+2），不产生新资源/Loading 键。
   */
  private buildMapBackdrop(): void {
    this.mapBackdrop?.destroy();
    this.mapBackdrop = null;

    const { width, height } = this.scale;
    const panel = computeScrollPanel(width, height, TOP_BAR_H);
    const x = Math.round(panel.left);
    const y = Math.round(panel.top);
    const w = Math.round(panel.width);
    const h = Math.round(panel.height);

    const container = this.add.container(0, 0).setDepth(DEPTH_BG + 2);
    const g = this.add.graphics();

    // 叠层模拟渐变（横向/纵向），兼容 Canvas 渲染器
    const fade = (
      fx: number, fy: number, fw: number, fh: number,
      color: number, a0: number, a1: number, horizontal: boolean,
    ): void => {
      if (fw <= 0 || fh <= 0) return;
      const steps = horizontal ? 24 : 18;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        g.fillStyle(color, a0 + (a1 - a0) * t);
        if (horizontal) {
          g.fillRect(fx + (fw / steps) * i, fy, fw / steps + 1, fh);
        } else {
          g.fillRect(fx, fy + (fh / steps) * i, fw, fh / steps + 1);
        }
      }
    };

    // 两侧淡墨暗角（卷轴外）
    fade(0, TOP_BAR_H, x, height - TOP_BAR_H, 0x060402, 0.78, 0.06, true);
    fade(x + w, TOP_BAR_H, width - (x + w), height - TOP_BAR_H, 0x060402, 0.06, 0.78, true);

    // 卷轴投影 + 深檀底板
    g.fillStyle(0x050302, 0.55);
    g.fillRoundedRect(x - 8, y - 2, w + 16, h + 8, 22);
    g.fillStyle(0x24160c, 0.97);
    g.fillRoundedRect(x, y, w, h, 16);

    // 上下压暗
    fade(x + 18, y + 2, w - 36, 220, 0x080503, 0.52, 0, false);
    fade(x + 18, y + h - 240, w - 36, 236, 0x080503, 0, 0.46, false);

    // 中央柔光（节点区略亮一档，但不抢节点对比）
    fade(x + w * 0.18, y + 10, w * 0.32, h - 20, 0x5a3c20, 0, 0.10, true);
    fade(x + w * 0.5, y + 10, w * 0.32, h - 20, 0x5a3c20, 0.10, 0, true);

    // 极淡纸纹（确定性伪随机，重建时一致）
    let seed = 20261228;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    const grainW = w - 64;
    for (let i = 0; i < 72; i++) {
      const gy = y + 26 + rand() * (h - 52);
      const gx = x + 30 + rand() * (grainW - 40);
      const len = 40 + rand() * 300;
      g.lineStyle(1, 0xd8b98a, 0.02 + rand() * 0.03);
      g.lineBetween(gx, gy, Math.min(x + w - 30, gx + len), gy + (rand() - 0.5) * 2);
    }
    for (let i = 0; i < 18; i++) {
      const gx = x + 30 + rand() * grainW;
      const gy = y + 30 + rand() * (h - 80);
      g.lineStyle(1, 0x8a6a44, 0.02 + rand() * 0.025);
      g.lineBetween(gx, gy, gx + (rand() - 0.5) * 4, Math.min(y + h - 24, gy + 60 + rand() * 160));
    }

    // 极淡云纹（只放卷轴两侧，避开节点列）
    const cloud = (ccx: number, ccy: number, s: number, alpha: number): void => {
      g.fillStyle(0x7a5632, alpha);
      g.fillEllipse(ccx, ccy, 150 * s, 44 * s);
      g.fillEllipse(ccx - 46 * s, ccy + 10 * s, 100 * s, 34 * s);
      g.fillEllipse(ccx + 52 * s, ccy + 6 * s, 110 * s, 36 * s);
      g.fillEllipse(ccx + 18 * s, ccy - 22 * s, 84 * s, 40 * s);
      g.lineStyle(2, 0xb08a58, alpha * 1.5);
      g.strokeEllipse(ccx + 6 * s, ccy - 6 * s, 170 * s, 60 * s);
      g.strokeEllipse(ccx + 30 * s, ccy + 8 * s, 90 * s, 30 * s);
    };
    cloud(x + w * 0.14, y + h * 0.16, 0.9, 0.05);
    cloud(x + w * 0.86, y + h * 0.24, 0.8, 0.045);
    cloud(x + w * 0.12, y + h * 0.58, 0.75, 0.04);
    cloud(x + w * 0.87, y + h * 0.68, 0.85, 0.045);

    // 远山剪影（卷轴底部，低对比）
    const base = y + h - 30;
    g.fillStyle(0x3a2a1c, 0.24);
    g.fillPoints([
      new Phaser.Math.Vector2(x + 24, base),
      new Phaser.Math.Vector2(x + w * 0.14, base - 96),
      new Phaser.Math.Vector2(x + w * 0.24, base - 52),
      new Phaser.Math.Vector2(x + w * 0.36, base - 138),
      new Phaser.Math.Vector2(x + w * 0.48, base - 68),
      new Phaser.Math.Vector2(x + w * 0.60, base - 120),
      new Phaser.Math.Vector2(x + w * 0.72, base - 60),
      new Phaser.Math.Vector2(x + w * 0.84, base - 104),
      new Phaser.Math.Vector2(x + w - 24, base),
    ], true);
    g.fillStyle(0x0a0603, 0.32);
    g.fillPoints([
      new Phaser.Math.Vector2(x + 24, base + 8),
      new Phaser.Math.Vector2(x + w * 0.20, base - 58),
      new Phaser.Math.Vector2(x + w * 0.32, base - 24),
      new Phaser.Math.Vector2(x + w * 0.46, base - 78),
      new Phaser.Math.Vector2(x + w * 0.58, base - 34),
      new Phaser.Math.Vector2(x + w * 0.72, base - 66),
      new Phaser.Math.Vector2(x + w * 0.86, base - 30),
      new Phaser.Math.Vector2(x + w - 24, base + 8),
    ], true);

    // 卷轴边框与四角回纹
    g.lineStyle(2, 0xb89040, 0.3);
    g.strokeRoundedRect(x + 10, y + 10, w - 20, h - 20, 10);
    g.lineStyle(1, 0xd4a843, 0.16);
    g.strokeRoundedRect(x + 16, y + 16, w - 32, h - 32, 8);
    const corner = 48;
    g.lineStyle(3, 0xd4a843, 0.38);
    const corners: [number, number, number, number][] = [
      [x + 22, y + 22, 1, 1],
      [x + w - 22, y + 22, -1, 1],
      [x + 22, y + h - 22, 1, -1],
      [x + w - 22, y + h - 22, -1, -1],
    ];
    for (const [cx0, cy0, sx, sy] of corners) {
      g.lineBetween(cx0, cy0, cx0 + corner * sx, cy0);
      g.lineBetween(cx0, cy0, cx0, cy0 + corner * sy);
    }

    // 两侧卷轴轴杆 + 轴头（底端自然延伸到画布下缘）
    const rodW = 26;
    for (const rx of [x - rodW / 2, x + w - rodW / 2]) {
      g.fillStyle(0x050302, 0.45);
      g.fillRoundedRect(rx - 5, y - 12, rodW + 10, h + 24, 14);
      g.fillStyle(0x3a2412, 1);
      g.fillRoundedRect(rx, y - 14, rodW, h + 28, 10);
      g.fillStyle(0x6a4a2c, 0.55);
      g.fillRect(rx + 6, y - 8, 5, h + 16);
      g.fillStyle(0x1a0e08, 0.5);
      g.fillRect(rx + rodW - 7, y - 8, 4, h + 16);
      for (const cy of [y - 18, y + h + 18]) {
        g.fillStyle(0x8a6a34, 1);
        g.fillCircle(rx + rodW / 2, cy, 15);
        g.fillStyle(0xd4a843, 0.85);
        g.fillCircle(rx + rodW / 2, cy, 8);
        g.fillStyle(0x3a2412, 0.9);
        g.fillCircle(rx + rodW / 2, cy, 3);
      }
    }

    container.add(g);
    this.mapBackdrop = container;
  }

  /**
   * 固定操作提示（仅内容超一屏时显示）：固定在卷轴左侧留白区的左下角。
   * 边界（2400×1080）：x ∈ [24, 276]（卷轴左缘 460，最左节点热区 x=734 → 留白 ≥184），
   * y ∈ [936, 1032]（顶栏底 96、卜辞栏底 208、画布下缘 48）。卷轴内任何滚动位置都不会与提示相交。
   */
  private buildDragHint(): void {
    this.mapHint?.destroy();
    this.mapHint = null;
    const { width, height } = this.scale;
    if (!shouldShowDragHint(this.contentHeight(), height)) return;

    const insets = getSafeInsets();
    const scroll = computeScrollPanel(width, height, TOP_BAR_H);
    const pos = computeDragHintPosition(width, height, insets.bottom, scroll.left);
    const w = pos.width;
    const h = pos.height;
    const g = this.add.graphics();
    g.fillStyle(0x140c06, 0.86);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 16);
    g.lineStyle(1.5, 0xc8a050, 0.45);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 16);
    const style = {
      fontSize: `${MAP_HINT_FONT_SIZE}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#d8c49a',
      stroke: '#0a0603',
      strokeThickness: 3,
    } as const;
    const line1 = this.add.text(0, -MAP_HINT_LINE_OFFSET, '上下拖动查看地图', style).setOrigin(0.5);
    const line2 = this.add.text(0, MAP_HINT_LINE_OFFSET, '点选金色节点前往', style).setOrigin(0.5);
    this.mapHint = this.add.container(pos.x, pos.y, [g, line1, line2]).setDepth(DEPTH_UI - 50);
  }

  // ── 拖拽滚动 ──

  private modalOpen(): boolean {
    return this.rosterModal !== null || this.confirmModal !== null || this.nodeChooser !== null || this.restModal.isOpen
      || this.eventModal.isOpen || this.deckModal.isOpen;
  }

  private setupDragInput(): void {
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.modalOpen() || !this.mapContainer) return;
      this.isDragging = true;
      this.dragMoved = false;
      this.dragStartY = p.y;
      this.mapStartY = this.mapContainer.y;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.isDragging || !this.mapContainer) return;
      const dy = p.y - this.dragStartY;
      if (Math.abs(dy) > 10) {
        this.dragMoved = true;
      }
      this.mapContainer.y = this.clampMapY(this.mapStartY + dy);
    });
    this.input.on('pointerup', () => {
      this.isDragging = false;
    });
  }

  // ── 节点交互 ──

  private onNodeTapped(node: MapNode): void {
    const run = RunManager.getRun();
    if (!run) return;
    if (node.floor !== run.floor || node.cleared || isRunComplete(run)) return;
    GameAudioManager.playSfx(this, 'sfx_button');
    this.showNodeConfirm(node);
  }

  private showNodeConfirm(node: MapNode): void {
    this.closeConfirm();

    const { width, height } = this.scale;
    const cx = width / 2;
    const panelW = 640;
    const panelH = 420;
    const px = (width - panelW) / 2;
    const py = (height - panelH) / 2;

    const container = this.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.confirmModal = container;

    container.add(UIFactory.modalOverlay(this, width, height, () => this.closeConfirm()));
    container.add(UIFactory.modalPanel(this, px, py, panelW, panelH, 10));

    // 无尽模式 Boss 层确认弹窗标注当前轮次
    const run = RunManager.getRun();
    const isEndlessBoss = !!run && node.type === 'boss' && getGameMode(run.mode).endless;
    const titleText = isEndlessBoss
      ? `第${node.floor}层 · Boss（第${run!.cycle}轮）`
      : `第${node.floor}层 · ${NODE_LABELS[node.type]}`;
    container.add(this.add.text(cx, py + 58, titleText, {
      fontSize: '42px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#3a2010',
      stroke: '#f0e8d8',
      strokeThickness: 3,
    }).setOrigin(0.5));

    container.add(this.add.text(cx, py + 170, NODE_DESCS[node.type], {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#4a3018',
      align: 'center',
      lineSpacing: 14,
    }).setOrigin(0.5));

    const btnStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3,
    };
    container.add(UIFactory.button(this, cx - 150, py + panelH - 78, '▸', '前 往', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.enterNode(node);
    }, { w: 220, h: 72, textStyle: btnStyle }));
    container.add(UIFactory.button(this, cx + 150, py + panelH - 78, '✕', '取 消', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.closeConfirm();
    }, { w: 220, h: 72, textStyle: btnStyle }));
  }

  private closeConfirm(): void {
    this.confirmModal?.destroy();
    this.confirmModal = null;
  }

  private enterNode(node: MapNode): void {
    this.closeConfirm();
    const run = RunManager.getRun();
    if (!run) return;

    // 水雷屯：进入节点 +N 通宝（一次性触发并结算、消耗）
    applyNodeEnterHooks(run);
    RunManager.save();
    this.refreshTopBar();

    if (node.type === 'shop') {
      this.scene.start('ShopScene', { nodeId: node.id });
      return;
    }
    if (node.type === 'rest') {
      this.openRestModal(node);
      return;
    }
    if (node.type === 'event') {
      // 天雷无妄：事件节点弹选项前自动随机选一个（无需玩家点击），并回天命
      const autopick = triggerEventAutopick(run);
      if (autopick !== null) {
        RunManager.save();
        this.showBuciHint(autopick);
        this.autoResolveEvent(node);
        return;
      }
      this.eventModal.open(run, {
        onBattle: () => this.startEventBattle(node),
        onDone: () => this.completeEventNode(node),
      });
      return;
    }
    // 战斗节点（normal/elite/boss）：天山遁触发则跳过战斗、按胜利结算
    const skip = triggerSkipBattle(run);
    if (skip !== null) {
      RunManager.save();
      this.showBuciHint(skip);
      this.completeBattleNodeBySkip(node);
      return;
    }
    this.startBattle(node);
  }

  /** 打开驿站三选一弹窗（rest 节点） */
  private openRestModal(node: MapNode): void {
    const run = RunManager.getRun();
    if (!run) return;
    this.restModal.show(run, {
      onChoose: (choice: RestOptionId) => this.completeRestNode(node, choice),
    });
  }

  /**
   * 完成驿站选择：应用三选一效果 → 按普通节点结算利息并推进一层。
   * 天命已满时歇脚在模型层被拒绝且不消耗节点。
   */
  private completeRestNode(node: MapNode, choice: RestOptionId): void {
    const run = RunManager.getRun();
    if (!run) return;
    const result = applyRestOption(run, choice);
    if (!result.ok) {
      this.showBuciHint(result.reason ?? '无法休整');
      return;
    }
    const settled = RunManager.settleNodeClear(node);
    if (!settled) return;
    RunManager.save();
    const interest = RunManager.consumePendingInterest();
    this.buildMap();
    this.refreshTopBar();
    this.showBuciHint(interest > 0 ? `${result.message} · 利息 +${interest}` : result.message);
  }

  /**
   * 天山遁跳过战斗：按胜利结算推进（清节点/推进层数/加通宝/存档），不进入战斗。
   * 复刻 applyVictory 结算语义，与 completeEventNode 一致；
   * 若跳过的恰为当前模式最后一层 Boss（快速 9 层 / 标准 36 层），与正常战斗胜利一样跳转 RunEndScene；
   * 无尽模式不跳结算，结算内已生成下一轮地图，随后 buildMap 展示新一轮。
   */
  private completeBattleNodeBySkip(node: MapNode): void {
    const run = RunManager.getRun();
    if (!run) return;
    const reward = RunManager.settleNodeClear(node);
    if (!reward) return;
    RunManager.save();
    if (isRunComplete(run)) {
      this.scene.start('RunEndScene', { victory: true });
      return;
    }
    this.buildMap();
    this.refreshTopBar();
    this.showPendingInterest();
  }

  /**
   * 天雷无妄自动结算事件：随机抽取事件 → 随机选一个选项（无玩家交互）。
   * 伏兵（startBattle）照常分流进入战斗；流浪武士招募与手动路径一致执行购买；
   * 否则按普通完成推进。
   */
  private autoResolveEvent(node: MapNode): void {
    const run = RunManager.getRun();
    if (!run) return;
    const event = rollEvent(run, Math.random);
    const choiceIdx = Math.floor(Math.random() * event.choices.length);
    const result = applyEventChoice(run, event, choiceIdx, Math.random);
    if (result.shopItem) {
      purchase(run, result.shopItem);
    }
    RunManager.save();
    if (result.startBattle) {
      this.startEventBattle(node);
      return;
    }
    this.completeEventNode(node);
  }

  private startBattle(node: MapNode): void {
    const run = RunManager.getRun();
    const enemyId = node.enemyId
      ?? ENEMY_CHARACTER_LIST[Math.floor(Math.random() * ENEMY_CHARACTER_LIST.length)]!.id;
    const runMode: RunModePayload = {
      nodeId: node.id,
      nodeType: node.type,
      floor: node.floor,
      enemyId,
      enemyVitality: enemyVitalityFor(node, run ?? undefined),
    };
    this.scene.start('GameScene', { runMode });
  }

  /** 伏兵事件战斗：敌人随机，气数按普通节点曲线（层数 × 100）叠加模式/轮次倍率；节点由 GameScene 胜利后清理 */
  private startEventBattle(node: MapNode): void {
    const run = RunManager.getRun();
    const enemyId = ENEMY_CHARACTER_LIST[Math.floor(Math.random() * ENEMY_CHARACTER_LIST.length)]!.id;
    const runMode: RunModePayload = {
      nodeId: node.id,
      nodeType: 'event',
      floor: node.floor,
      enemyId,
      // 事件战斗按普通节点曲线计气数（enemyVitalityFor 对 event 返回 0，故以 normal 代入结算倍率）
      enemyVitality: enemyVitalityFor({ ...node, type: 'normal' }, run ?? undefined),
    };
    this.scene.start('GameScene', { runMode });
  }

  /** 普通事件（含招募）处理完：事件节点通宝奖励为 0，仅推进层数（利息照常结算） */
  private completeEventNode(node: MapNode): void {
    RunManager.settleNodeClear(node);
    RunManager.save();
    this.buildMap();
    this.refreshTopBar();
    // 事件完成不重建场景，需就地消费利息提示
    this.showPendingInterest();
  }

  // ── 卜辞触发提示 ──

  /** 被动卦触发（天山遁/天雷无妄等）的浮动提示 */
  private showBuciHint(message: string): void {
    const { width, height } = this.scale;
    const cx = width / 2;
    const txt = this.add.text(cx, height * 0.34, message, {
      fontSize: '48px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffd700',
      stroke: '#1a0800',
      strokeThickness: 5,
    }).setOrigin(0.5).setAlpha(0).setDepth(DEPTH_OVERLAY_TEXT);

    this.tweens.add({
      targets: txt,
      alpha: { from: 0, to: 1 },
      scale: { from: 0.6, to: 1 },
      duration: 320,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: txt,
          y: txt.y - 80,
          alpha: 0,
          delay: 800,
          duration: 1300,
          ease: 'Sine.easeIn',
          onComplete: () => txt.destroy(),
        });
      },
    });
  }

  // ── 利息动画提示 ──

  /**
   * 节点通过（战斗胜利 / 商店离开 / 事件完成）返回地图时，
   * 消费 RunManager 记录的利息并播放上浮动画，明确提示利息结算。
   */
  private showPendingInterest(): void {
    const interest = RunManager.consumePendingInterest();
    if (interest <= 0) return;
    const { width, height } = this.scale;
    const cx = width / 2;

    const txt = this.add.text(cx, height * 0.34, `利息 +${interest}`, {
      fontSize: '52px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffd700',
      stroke: '#1a0800',
      strokeThickness: 5,
    }).setOrigin(0.5).setAlpha(0).setDepth(DEPTH_OVERLAY_TEXT);

    this.tweens.add({
      targets: txt,
      alpha: { from: 0, to: 1 },
      scale: { from: 0.6, to: 1 },
      duration: 320,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: txt,
          y: txt.y - 100,
          alpha: 0,
          delay: 800,
          duration: 1300,
          ease: 'Sine.easeIn',
          onComplete: () => txt.destroy(),
        });
      },
    });
  }

  // ── 顶栏 ──

  private buildTopBar(): void {
    const { width } = this.scale;
    const run = RunManager.getRun();
    if (!run) return;

    const bar = this.add.container(0, 0).setDepth(DEPTH_UI);

    const g = this.add.graphics();
    // 顶栏必须完全遮住卷轴滚动内容：半透明会让上方楼层的节点/标签透到标题后面。
    g.fillStyle(0x140a04, 1);
    g.fillRect(0, 0, width, TOP_BAR_H);
    g.lineStyle(1.5, 0xb89040, 0.5);
    g.lineBetween(0, TOP_BAR_H, width, TOP_BAR_H);
    bar.add(g);

    this.destinyText = this.add.text(60, TOP_BAR_H / 2, '', {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0, 0.5);
    const coinIcon = this.add.image(440, TOP_BAR_H / 2, 'node_tongbao').setOrigin(0, 0.5);
    coinIcon.setScale(CURRENCY_ICON_DISPLAY / coinIcon.width);
    this.tongbaoIcon = coinIcon;
    this.tongbaoText = this.add.text(440 + CURRENCY_ICON_DISPLAY + 6, TOP_BAR_H / 2, '', {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0, 0.5);
    this.floorText = this.add.text(width / 2, TOP_BAR_H / 2, '', {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf80',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0.5);
    bar.add([this.destinyText, this.tongbaoIcon, this.tongbaoText, this.floorText]);

    // 右侧按钮避开曲面屏安全边：右边界 = width - max(safeInsets.right, SAFE_EDGE_X_BASE)
    const insets = getSafeInsets();
    const safeRight = width - Math.max(insets.right, SAFE_EDGE_X_BASE);
    const rosterX = safeRight - TOP_BUTTON_W / 2;
    const deckX = rosterX - TOP_BUTTON_W - TOP_BUTTON_GAP;

    const deckBtn = UIFactory.button(this, deckX, TOP_BAR_H / 2, '牌', '组', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.deckModal.open(run);
    }, {
      w: TOP_BUTTON_W, h: TOP_BUTTON_H,
      textStyle: { fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3 },
    });
    bar.add(deckBtn);

    const rosterBtn = UIFactory.button(this, rosterX, TOP_BAR_H / 2, '☰', '阵 容', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.showRosterModal();
    }, {
      w: TOP_BUTTON_W, h: TOP_BUTTON_H,
      textStyle: { fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3 },
    });
    bar.add(rosterBtn);

    this.refreshTopBar();
  }

  private refreshTopBar(): void {
    const run = RunManager.getRun();
    if (!run) return;
    this.destinyText?.setText(`❤ 天命 ${run.destiny}/${run.destinyMax}`);
    this.tongbaoText?.setText(`通宝 ${run.tongbao}`);
    this.floorText?.setText(runTopBarText(run));
    // 数字/轮次过宽时缩放进度文本，避免压到左侧通宝或右侧「牌组/阵容」按钮
    if (this.floorText) {
      const { width } = this.scale;
      const cx = width / 2;
      const insets = getSafeInsets();
      const safeRight = width - Math.max(insets.right, SAFE_EDGE_X_BASE);
      const deckLeft = safeRight - TOP_BUTTON_W * 2 - TOP_BUTTON_GAP;
      const leftLimit = this.tongbaoText ? this.tongbaoText.x + this.tongbaoText.width + 24 : 700;
      const halfAvail = Math.max(100, Math.min(deckLeft - 24 - cx, cx - leftLimit - 24));
      const maxW = halfAvail * 2;
      this.floorText.setScale(this.floorText.width > maxW ? maxW / this.floorText.width : 1);
    }
    // 天命/通宝变化后同步卜辞栏（使用/出售/触发都会改变对局状态）
    this.buciBar?.refresh();
  }

  /**
   * 卜辞栏（地图行动卦可点「使用」：震为雷选任意节点通过 / 雷泽归妹直接推进一层；其余仅展示）。
   * 摆放在顶栏下方右侧：
   *   顶栏（TOP_BAR_H=96）: y ∈ [0, 96]
   *   卜辞栏（SLOT_H=100）: 中心 y=158 → y ∈ [108, 208]，与顶栏底 gap=12 ≥ 10 ✅
   *   最右节点（第 2 列中心 x=width/2+600=1800）: 卜辞栏左边缘 = width-190-188 = width-378，
   *   与 x=1800 的 gap ≥ 220（width=2400） ✅
   */
  private buildBuciBar(): void {
    const { width } = this.scale;
    this.buciBar?.destroy();
    this.buciBar = new BuciBarManager(this, {
      x: width - 190,
      y: 158,
      context: 'map',
      onMapAction: (card) => this.handleMapAction(card),
      onStateChanged: () => this.refreshTopBar(),
    });
    this.buciBar.refresh();
  }

  /** 地图行动卦：震为雷（选任意节点通过）/ 雷泽归妹（推进一层） */
  private handleMapAction(card: BuCiCard): void {
    const run = RunManager.getRun();
    if (!run) return;
    if (card.effect.kind === 'pass_any_node') {
      this.showNodeChooser();
      return;
    }
    if (card.effect.kind === 'advance_floor') {
      // 章节/无尽边界保护：当前章节最后一层不可再推进；无尽 Boss 层需正面迎战
      // （避免跳过 Boss 后 floor 越出当前 layers 导致无尽地图无节点可选）
      const cfg = getGameMode(run.mode);
      const layerFloors = run.layers.flat().map((n) => n.floor);
      const lastLayerFloor = layerFloors.length > 0 ? Math.max(...layerFloors) : run.floor;
      const onBossFloor = run.layers.some((layer) => layer.some((n) => n.floor === run.floor && n.type === 'boss'));
      if (run.floor >= lastLayerFloor) {
        this.showBuciHint('雷泽归妹：已至当前章节尽头，不可推进');
        return;
      }
      if (cfg.endless && onBossFloor) {
        this.showBuciHint('雷泽归妹：Boss 层需正面迎战');
        return;
      }
      const nextFloor = resolveAdvanceFloor(run);
      if (nextFloor === null) {
        this.showBuciHint('雷泽归妹：当前不可推进');
        return;
      }
      RunManager.save();
      this.showBuciHint(`【雷泽归妹】直接推进到第 ${nextFloor} 层`);
      this.buciBar?.refresh();
      if (isRunComplete(run)) {
        this.scene.start('RunEndScene', { victory: true });
        return;
      }
      this.buildMap();
      this.refreshTopBar();
      return;
    }
  }

  /** 震为雷：列出所有未通过节点供选择（弹窗内点击即通过结算） */
  private showNodeChooser(): void {
    const run = RunManager.getRun();
    if (!run) return;
    this.closeNodeChooser();
    const { width, height } = this.scale;
    const cx = width / 2;
    const ranked = rankPassAnyNodeCandidates(run);
    if (ranked.length === 0) {
      this.showBuciHint('震为雷：没有可通过的节点');
      return;
    }

    // 面板 1100×560，居中（px=650, py=260）。
    // 垂直区间：标题 py+44(20..68) / 说明 py+90(72..108) / 候选网格 py+116..py+424 / 翻页条 py+470±33(437..503) / 底部留白 31。
    const panelW = 1100;
    const panelH = 560;
    const px = (width - panelW) / 2;
    const py = (height - panelH) / 2;
    const cellW = 478;
    const cellH = 62;
    const gapX = 24;
    const gapY = 16;
    const gridTop = py + 116;
    const listLeft = px + 60;

    const container = this.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.nodeChooser = container;
    let page = 0;
    let locked = false;
    const close = (): void => {
      this.closeNodeChooser();
    };

    container.add(UIFactory.modalOverlay(this, width, height, () => {
      if (!locked) close();
    }));
    container.add(UIFactory.modalPanel(this, px, py, panelW, panelH, 10));
    // 拦截面板区域点击，避免误触遮罩关闭
    container.add(this.add.zone(px, py, panelW, panelH).setOrigin(0).setInteractive());

    container.add(this.add.text(cx, py + 44, '选择要直接通过的节点（震为雷）', {
      fontSize: '34px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010',
      stroke: '#f0e8d8', strokeThickness: 3,
    }).setOrigin(0.5));
    const infoText = this.add.text(cx, py + 90, '', {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6a4a2a',
    }).setOrigin(0.5);
    container.add(infoText);

    const closeText = this.add.text(px + panelW - 38, py + 34, '✕', {
      fontSize: '36px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6a4a2a',
    }).setOrigin(0.5);
    const closeZone = this.add.zone(px + panelW - 38, py + 34, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerdown', () => {
      if (locked) return;
      locked = true;
      GameAudioManager.playSfx(this, 'sfx_button');
      close();
    });
    container.add([closeText, closeZone]);

    const listLayer = this.add.container(0, 0);
    container.add(listLayer);

    let pageText: Phaser.GameObjects.Text | null = null;
    let prevBtn: Phaser.GameObjects.Container | null = null;
    let nextBtn: Phaser.GameObjects.Container | null = null;
    const renderPage = (): void => {
      const view = paginatePassAnyNodeCandidates(run, page);
      page = view.page;
      infoText.setText(`共 ${view.total} 个未通过节点 · 当前第 ${run.floor} 层 · 第 ${view.page + 1}/${view.pageCount} 页`);
      pageText?.setText(`${view.page + 1} / ${view.pageCount}`);
      prevBtn?.setAlpha(view.page > 0 ? 1 : 0.4);
      nextBtn?.setAlpha(view.page < view.pageCount - 1 ? 1 : 0.4);
      listLayer.removeAll(true);
      view.items.forEach((n, i) => {
        const col = i % 2;
        const rowIdx = Math.floor(i / 2);
        const x = listLeft + col * (cellW + gapX);
        const top = gridTop + rowIdx * (cellH + gapY);
        const ry = top + cellH / 2;
        const isCurrent = n.floor === run.floor;
        const bg = this.add.graphics();
        bg.fillStyle(isCurrent ? 0x44260c : 0x2a1508, 1);
        bg.fillRoundedRect(x, top, cellW, cellH, 8);
        bg.lineStyle(1.5, isCurrent ? 0xd8b46a : 0x6a4a2a, isCurrent ? 0.9 : 0.6);
        bg.strokeRoundedRect(x, top, cellW, cellH, 8);
        listLayer.add(bg);
        const label = `${NODE_LABELS[n.type]} · 第 ${n.floor} 层${isCurrent ? ' · 当前' : ''}`;
        listLayer.add(this.add.text(x + 20, ry, label, {
          fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
          color: isCurrent ? '#ffe9b0' : '#e8d5a3',
          stroke: '#1a0800', strokeThickness: 2,
        }).setOrigin(0, 0.5));
        listLayer.add(this.add.text(x + cellW - 18, ry, '›', {
          fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: isCurrent ? '#ffd77a' : '#9a7a45',
        }).setOrigin(1, 0.5));
        const zone = this.add.zone(x, top, cellW, cellH).setOrigin(0).setInteractive({ cursor: 'pointer' });
        zone.on('pointerdown', () => {
          if (locked) return;
          locked = true;
          GameAudioManager.playSfx(this, 'sfx_button');
          close();
          const advanced = n.floor === run.floor;
          const result = resolvePassAnyNode(run, n);
          if (!result) {
            this.showBuciHint('震为雷：该节点已通过');
            return;
          }
          RunManager.save();
          const note = advanced ? '' : '（低层，未推进当前层）';
          const interestNote = result.interest > 0 ? ` · 利息 +${result.interest}` : '';
          this.showBuciHint(`【震为雷】通过${NODE_LABELS[n.type]}·第${n.floor}层${note}：通宝 +${result.reward}${interestNote}`);
          this.buciBar?.refresh();
          if (isRunComplete(run)) {
            this.scene.start('RunEndScene', { victory: true });
            return;
          }
          this.buildMap();
          this.refreshTopBar();
        });
        listLayer.add(zone);
      });
    };

    const navY = py + 470;
    prevBtn = UIFactory.button(this, cx - 230, navY, '◀', '上一页', () => {
      if (locked || page <= 0) return;
      page -= 1;
      renderPage();
    }, { w: 230, h: 66, textStyle: { fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 2 } });
    nextBtn = UIFactory.button(this, cx + 230, navY, '▶', '下一页', () => {
      if (locked) return;
      const view = paginatePassAnyNodeCandidates(run, page + 1);
      if (view.page === page) return;
      page = view.page;
      renderPage();
    }, { w: 230, h: 66, textStyle: { fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 2 } });
    pageText = this.add.text(cx, navY, '', {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#4a3018',
    }).setOrigin(0.5);
    container.add([prevBtn, pageText, nextBtn]);
    renderPage();
  }

  private closeNodeChooser(): void {
    if (!this.nodeChooser) return;
    this.nodeChooser.destroy(true);
    this.nodeChooser = null;
  }

  // ── 阵容弹窗 ──

  private showRosterModal(): void {
    const run = RunManager.getRun();
    if (!run || this.rosterModal) return;

    const { width, height } = this.scale;
    const cx = width / 2;
    const rosterCount = run.roster.length;

    // 先按实际折行高度测量卜辞（26px、两列、useAdvancedWrap），再计算面板动态高度。
    // 面板：标题区 y ∈ [py+12, py+90]（标题中心 py+54、关闭热区 py-4..py+68）；
    //       正文从 py+112 起；底部留白 44（超高时改为 56 的滚动提示条）。
    const probe = computeRosterLayout({
      width, height, rosterCount, buciCount: run.buciCards.length, buciRowHeights: [],
    });
    const buciTexts: Phaser.GameObjects.Text[][] = [];
    const buciRowHeights: number[] = [];
    if (run.buciCards.length > 0) {
      const rowCount = Math.ceil(run.buciCards.length / 2);
      for (let row = 0; row < rowCount; row++) {
        const entries = run.buciCards.slice(row * 2, row * 2 + 2);
        const texts = entries.map((buci) => {
          const label = `${buci.name}${buci.count > 1 ? ` ×${buci.count}` : ''}  ${buci.desc}`;
          return UIFactory.wrappedText(this, 0, 0, label, {
            fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
            color: '#3a2812', lineSpacing: 4,
          }, probe.buciWrapW).setOrigin(0, 0);
        });
        buciTexts.push(texts);
        buciRowHeights.push(Math.max(...texts.map((t) => t.height)));
      }
    }
    const layout = computeRosterLayout({
      width, height, rosterCount, buciCount: run.buciCards.length, buciRowHeights,
    });

    const container = this.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.rosterModal = container;

    // 遮罩点击关闭（保留）
    container.add(UIFactory.modalOverlay(this, width, height, () => this.closeRosterModal()));
    // 面板（modalPanel 自带交互区，拦截遮罩点击，避免点面板误关）
    const panel = UIFactory.modalPanel(this, layout.px, layout.py, layout.panelW, layout.panelH, 10);
    container.add(panel);

    // 标题 + 人数进度徽标（左）+ 关闭热区 72px（右）
    container.add(this.add.text(cx, layout.titleY, '阵  容', {
      fontSize: '44px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010',
      stroke: '#f0e8d8', strokeThickness: 3,
    }).setOrigin(0.5));

    const badgeText = this.add.text(0, 0, `已招募 ${rosterCount} / ${ROSTER_MAX}`, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0',
    }).setOrigin(0, 0.5);
    const badgeW = badgeText.width + 36;
    const badgeH = 46;
    const badgeLeft = layout.px + ROSTER_BADGE_LEFT_PAD;
    const badgeG = this.add.graphics();
    badgeG.fillStyle(0x3a2014, 0.94);
    badgeG.fillRoundedRect(badgeLeft, layout.badgeY - badgeH / 2, badgeW, badgeH, badgeH / 2);
    badgeG.lineStyle(1.5, 0xd4a843, 0.85);
    badgeG.strokeRoundedRect(badgeLeft, layout.badgeY - badgeH / 2, badgeW, badgeH, badgeH / 2);
    badgeText.setPosition(badgeLeft + 18, layout.badgeY);
    container.add([badgeG, badgeText]);

    const closeText = this.add.text(layout.px + layout.panelW - 40, layout.py + 32, '✕', {
      fontSize: '36px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#6a4a2a',
    }).setOrigin(0.5);
    const closeZone = this.add.zone(layout.px + layout.panelW - 40, layout.py + 32, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#6a4a2a'));
    closeZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.closeRosterModal();
    });
    container.add([closeText, closeZone]);

    // ── 正文（固定网格 + 卜辞）；超高时装入滚动容器 ──
    const body = this.add.container(0, layout.viewportTop);
    this.rosterBody = body;
    const cardGfx = this.add.graphics();
    body.add(cardGfx);

    const avatarFrame = ROSTER_AVATAR_SIZE + 12;
    for (let i = 0; i < layout.slots; i++) {
      const col = i % ROSTER_COLS;
      const row = Math.floor(i / ROSTER_COLS);
      const left = layout.gridLeft + col * (layout.cardW + layout.cardGapX);
      const top = layout.localGridTop + row * (layout.cardH + layout.cardGapY);
      const cardCx = left + layout.cardW / 2;
      if (i < run.roster.length) {
        const id = run.roster[i]!;
        // 浅宣纸卡片 + 金边 + 内框
        cardGfx.fillStyle(0xece0c6, 0.92);
        cardGfx.fillRoundedRect(left, top, layout.cardW, layout.cardH, 12);
        cardGfx.lineStyle(2, 0xc8a050, 0.95);
        cardGfx.strokeRoundedRect(left, top, layout.cardW, layout.cardH, 12);
        cardGfx.lineStyle(1, 0xb89040, 0.35);
        cardGfx.strokeRoundedRect(left + 5, top + 5, layout.cardW - 10, layout.cardH - 10, 8);
        // 头像金框衬底（深檀）
        cardGfx.fillStyle(0x2a1408, 1);
        cardGfx.fillRoundedRect(cardCx - avatarFrame / 2, top + ROSTER_CARD_AVATAR_CENTER_Y - avatarFrame / 2, avatarFrame, avatarFrame, 10);
        cardGfx.lineStyle(2.5, 0xd4a843, 0.95);
        cardGfx.strokeRoundedRect(cardCx - avatarFrame / 2, top + ROSTER_CARD_AVATAR_CENTER_Y - avatarFrame / 2, avatarFrame, avatarFrame, 10);
        // 头像：512 源图 setScale 规则（96/512）
        const img = this.add.image(cardCx, top + ROSTER_CARD_AVATAR_CENTER_Y, `char_${id}`);
        img.setScale(ROSTER_AVATAR_SIZE / AVATAR_SOURCE_SIZE);
        body.add(img);
        const name = this.add.text(cardCx, top + ROSTER_CARD_NAME_CENTER_Y, PLAYER_CHARACTERS[id].name, {
          fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#2a1008',
          stroke: '#f5f0e2', strokeThickness: 2,
        }).setOrigin(0.5);
        if (name.width > layout.cardW - 16) name.setScale((layout.cardW - 16) / name.width);
        body.add(name);
      } else {
        // 空位：淡描边占位 + 头像虚位圆 + 轻提示
        cardGfx.fillStyle(0xe9dcc0, 0.22);
        cardGfx.fillRoundedRect(left, top, layout.cardW, layout.cardH, 12);
        cardGfx.lineStyle(1.5, 0xb49a70, 0.55);
        cardGfx.strokeRoundedRect(left, top, layout.cardW, layout.cardH, 12);
        cardGfx.fillStyle(0xd8c8a8, 0.28);
        cardGfx.fillCircle(cardCx, top + ROSTER_CARD_AVATAR_CENTER_Y, 46);
        cardGfx.lineStyle(1.5, 0xb8a480, 0.45);
        cardGfx.strokeCircle(cardCx, top + ROSTER_CARD_AVATAR_CENTER_Y, 46);
        body.add(this.add.text(cardCx, top + ROSTER_CARD_NAME_CENTER_Y, '虚位以待', {
          fontSize: '26px', fontFamily: FONT_FAMILY, color: '#a08c68',
        }).setOrigin(0.5));
      }
    }

    body.add(this.add.text(cx, layout.localBuciTitleY, '卜 辞 牌', {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010',
      stroke: '#f0e8d8', strokeThickness: 2,
    }).setOrigin(0.5));

    if (run.buciCards.length === 0) {
      body.add(this.add.text(cx, layout.localBuciTop + ROSTER_EMPTY_BUCI_H / 2, '（尚未获得卜辞）', {
        fontSize: '26px', fontFamily: FONT_FAMILY, color: '#7a5a2a',
      }).setOrigin(0.5));
    } else {
      // 两列布局：逐行按最高文本实际高度累加 y，长卜辞完整换行不重叠
      let rowY = layout.localBuciTop;
      buciTexts.forEach((texts, row) => {
        texts.forEach((t, col) => {
          t.setPosition(layout.buciColX[col]!, rowY);
          body.add(t);
        });
        rowY += (buciRowHeights[row] ?? 0) + layout.buciRowGap;
      });
    }
    container.add(body);

    // 内容超高时：蒙版裁剪正文区 + 滚轮/拖动滚动 + 滚动条 + 底部提示
    this.rosterScrollMax = layout.scrollMax;
    this.rosterScrollOffset = 0;
    this.rosterViewportTop = layout.viewportTop;
    this.rosterViewportH = layout.viewportH;

    if (layout.scrollable) {
      // Phaser 4 WebGL 不支持 GeometryMask（会告警且不裁剪），改用 filters 遮罩；
      // Canvas 渲染器按既有工具降级为不裁剪（不抛错）。
      const maskShape = this.add.graphics();
      maskShape.fillStyle(0xffffff, 1);
      maskShape.fillRect(layout.px + 8, layout.viewportTop, layout.panelW - 16, layout.viewportH);
      maskShape.setDepth(-10000);
      this.rosterMask = maskShape;
      body.enableFilters();
      addFilterMaskIfSupported(body, maskShape);

      const scrollGfx = this.add.graphics();
      container.add(scrollGfx);
      this.rosterScrollGfx = scrollGfx;
      this.rosterScrollTrack = {
        x: layout.px + layout.panelW - 26,
        y: layout.viewportTop + 6,
        w: 6,
        h: Math.max(0, layout.viewportH - 12),
      };

      container.add(this.add.text(cx, layout.footerY, '↕ 上下滑动查看全部', {
        fontSize: '26px', fontFamily: FONT_FAMILY, color: '#7a5a2a',
      }).setOrigin(0.5));

      this.input.on('wheel', this.onRosterWheel);
      this.input.on('pointermove', this.onRosterPointerMove);
      this.input.on('pointerup', this.onRosterPointerUp);
      panel.on('pointerdown', (p: Phaser.Input.Pointer) => {
        if (this.rosterScrollMax <= 0) return;
        this.rosterDragging = true;
        this.rosterDragStartY = p.y;
        this.rosterDragStartOffset = this.rosterScrollOffset;
      });
      this.applyRosterScroll();
    }

    // Escape 关闭（与遮罩点击、右上 72px 热区并存）
    this.input.keyboard?.on('keydown-ESC', this.onRosterEscape);
  }

  /** 滚动到指定位置（0..scrollMax），同步正文容器与滚动条 */
  private setRosterScroll(offset: number): void {
    const next = Phaser.Math.Clamp(offset, 0, this.rosterScrollMax);
    if (next === this.rosterScrollOffset) return;
    this.rosterScrollOffset = next;
    this.applyRosterScroll();
  }

  private applyRosterScroll(): void {
    if (this.rosterBody) {
      this.rosterBody.y = this.rosterViewportTop - this.rosterScrollOffset;
    }
    if (!this.rosterScrollGfx) return;
    const g = this.rosterScrollGfx;
    g.clear();
    const { x, y, w, h } = this.rosterScrollTrack;
    if (h <= 0) return;
    g.fillStyle(0x5a3a1a, 0.16);
    g.fillRoundedRect(x, y, w, h, w / 2);
    const total = Math.max(1, this.rosterViewportH + this.rosterScrollMax);
    const thumbH = Math.max(48, Math.min(h, Math.round(h * (this.rosterViewportH / total))));
    const travel = Math.max(0, h - thumbH);
    const ratio = this.rosterScrollMax > 0 ? this.rosterScrollOffset / this.rosterScrollMax : 0;
    g.fillStyle(0x8a6830, 0.75);
    g.fillRoundedRect(x, y + Math.round(travel * ratio), w, thumbH, w / 2);
  }

  private closeRosterModal(): void {
    this.input.off('wheel', this.onRosterWheel);
    this.input.off('pointermove', this.onRosterPointerMove);
    this.input.off('pointerup', this.onRosterPointerUp);
    this.input.keyboard?.off('keydown-ESC', this.onRosterEscape);
    this.rosterMask?.destroy();
    this.rosterMask = null;
    this.rosterModal?.destroy();
    this.rosterModal = null;
    this.rosterBody = null;
    this.rosterScrollGfx = null;
    this.rosterScrollMax = 0;
    this.rosterScrollOffset = 0;
    this.rosterViewportTop = 0;
    this.rosterViewportH = 0;
    this.rosterDragging = false;
  }
}
