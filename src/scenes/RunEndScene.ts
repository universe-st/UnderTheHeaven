import Phaser from 'phaser';
import * as RunManager from '../models/RunManager';
import type { GameModeId } from '../models/GameModes';
import { getGameMode } from '../models/GameModes';
import { runProgressText } from '../models/RunState';
import { UIFactory } from '../utils/UIFactory';
import { GameAudioManager } from '../utils/GameAudioManager';
import { loadAudioSettings } from '../AudioSettings';
import { FONT_FAMILY, DEPTH_BG_BORDER, DEPTH_UI } from '../constants/Layout';
import { applyAnimationSpeed } from '../settings/GameSettings';
import {
  RESULT_VISUALS,
  buildResultStats,
  fitFontSize,
  resolveResultOutcome,
  type ResultOutcome,
  type ResultStatItem,
  type ResultVisual,
} from '../utils/resultPresentation';

interface RunStats {
  mode: GameModeId;
  cycle: number;
  floor: number;
  /** 到达层数展示文本：quick/standard `第 x / 总 层`；endless `第 x 层 · 第 y 轮` */
  progressText: string;
  battlesWon: number;
  bossKills: number;
  tongbao: number;
  rosterCount: number;
}

const BUTTON_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontSize: '32px',
  fontFamily: FONT_FAMILY,
  fontStyle: 'bold',
  color: '#ffe9b0',
  stroke: '#2a1008',
  strokeThickness: 3,
};

const BUTTON_W = 320;
const BUTTON_H = 76;
const BUTTON_GAP = 28;

// ── 战绩卡片（2400×1080 基准，坐标全部由画布宽高推导） ──
// 2 行 × 3 列：征途模式 / 到达层数 / 战斗胜场 + Boss 击杀 / 剩余通宝 / 阵容角色
const STAT_COLS = 3;
const STAT_CARD_W = 372;
const STAT_CARD_H = 158;
const STAT_GAP_X = 28;
const STAT_GAP_Y = 24;
const STAT_TEXT_PAD = 28;
const STAT_SEAL_SIZE = 46;
/** 数值可用宽度：卡片内宽（左右各 28） */
const STAT_VALUE_MAX_W = STAT_CARD_W - STAT_TEXT_PAD * 2;
/** 卡片网格总宽度：3×372 + 2×28 = 1172 */
const STAT_GRID_W = STAT_COLS * STAT_CARD_W + (STAT_COLS - 1) * STAT_GAP_X;

/**
 * 一局结算场景：进场景时读取战绩后立即清空存档。
 * - 标准/快速通关 → 「天下归一」+ victory_jingle；失败 → 「天命已尽」+ bgm_failure。
 * - 无尽模式（永不“通关”，只在天命归零时结算）→ 「无尽终章」。
 * - 三枚按钮：再来一局（同模式 → 开始三选一）、更换模式（→ ModeSelectScene）、返回主菜单。
 */
export class RunEndScene extends Phaser.Scene {
  private victory = false;
  private stats: RunStats = emptyStats();
  private outcome: ResultOutcome = 'defeat';

  constructor() {
    super({ key: 'RunEndScene' });
  }

  init(data: { victory: boolean }): void {
    this.victory = data?.victory === true;
  }

  private resetSceneState(): void {
    this.stats = emptyStats();
    this.outcome = 'defeat';
    this.tweens.killAll();
  }

  create(): void {
    this.resetSceneState();
    applyAnimationSpeed(this);

    const run = RunManager.getRun();
    if (run) {
      const mode = getGameMode(run.mode).id;
      this.stats = {
        mode,
        cycle: run.cycle,
        floor: run.floor,
        progressText: runProgressText(run),
        battlesWon: run.battlesWon,
        bossKills: run.bossKills,
        tongbao: run.tongbao,
        rosterCount: run.roster.length,
      };
    }
    // 战绩已取出，通关 / 无尽结算 / 失败均结算完毕，清除存档
    RunManager.clear();

    const isEndless = getGameMode(this.stats.mode).endless;
    this.outcome = resolveResultOutcome(this.victory, isEndless);
    const visual = RESULT_VISUALS[this.outcome];

    const { width, height } = this.scale;
    const cx = width / 2;
    const k = height / 1080;

    this.cameras.main.fadeIn(400);

    UIFactory.darkBgWithBorder(this, width, height, 8);

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    if (this.victory && !isEndless) {
      const jingle = this.sound.add('victory_jingle', { volume: loadAudioSettings().sfxVolume });
      GameAudioManager.track(this, jingle);
      jingle.play();
    } else {
      GameAudioManager.playBgm(this, 'bgm_failure', { loop: false });
    }

    // ── 氛围光（位于背景之上、所有文字之下，不遮挡标题字） ──
    this.createAmbientGlow(cx, width, height, visual);

    // ── 结果印章（y=80，高 82 → [39,121]，在安全边距内） ──
    this.createResultSeal(cx, 80 * k, visual);

    // ── 标题：y=218，92px 字号（视觉高度约 [154,282]），与印章底间隔约 33px ──
    const title = this.add.text(cx, 218 * k, visual.title, {
      fontSize: '92px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: visual.titleColor,
      stroke: '#1a0800',
      strokeThickness: 6,
    }).setOrigin(0.5);

    this.tweens.add({
      targets: title,
      scaleX: { from: 0.5, to: 1 },
      scaleY: { from: 0.5, to: 1 },
      duration: 400,
      ease: 'Back.easeOut',
    });

    // 分隔线：y=306，位于标题下缘（≈282）下方 24px
    UIFactory.divider(this, cx, 306 * k);

    // ── 「战绩」印章小标题：y=360，高 52 → [334,386] ──
    this.createStatsHeader(cx, 360 * k, visual.accentColor);

    // ── 6 项战绩卡片：y 从 416 开始，两行总高 340 → [416,756] ──
    const items = buildResultStats({
      modeName: getGameMode(this.stats.mode).name,
      progressText: this.stats.progressText,
      battlesWon: this.stats.battlesWon,
      bossKills: this.stats.bossKills,
      tongbao: this.stats.tongbao,
      rosterCount: this.stats.rosterCount,
    });
    this.createStatCards(cx, 416 * k, items, visual);

    // ── 题词：y=822，位于卡片底（756）与按钮顶（922）之间 ──
    this.add.text(cx, 822 * k, visual.flavorText, {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#c8a050',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5).setAlpha(0.9);

    // ── 三枚按钮居中排布：总宽 3×320 + 2×28 = 1016，中心 ±508 ──
    // 按钮中心 y = height - 120 → 2400×1080 下为 960，纵向区间 [922,998]，底边距 82
    const btnY = height - 120 * k;
    const step = BUTTON_W + BUTTON_GAP;
    const btnX = [cx - step, cx, cx + step];

    // “再来一局”主按钮：暖金描边光晕，拉开与次按钮的层级
    this.createPrimaryHalo(btnX[0]!, btnY, visual.accentColor);

    UIFactory.button(this, btnX[0]!, btnY, '↻', '再来一局', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      // 同模式直接进入开局三选一（选定人杰后才创建新局）
      GameAudioManager.stopBgm(this);
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.scene.start('StartSelectScene', { mode: this.stats.mode });
      });
    }, {
      w: BUTTON_W, h: BUTTON_H, textStyle: BUTTON_STYLE,
      normalBg: 0x6b3a1c, normalStroke: 0xe8d5a3,
      hoverBg: 0x7d4826, hoverStroke: 0xfff0c8,
    });

    UIFactory.button(this, btnX[1]!, btnY, '⇄', '更换模式', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      GameAudioManager.stopBgm(this);
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.scene.start('ModeSelectScene', { preselect: this.stats.mode });
      });
    }, { w: BUTTON_W, h: BUTTON_H, textStyle: BUTTON_STYLE });

    UIFactory.button(this, btnX[2]!, btnY, '⌂', '返回主菜单', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      RunManager.clear();
      GameAudioManager.stopBgm(this);
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.scene.start('MenuScene');
      });
    }, { w: BUTTON_W, h: BUTTON_H, textStyle: BUTTON_STYLE });
  }

  // ═══════════════════════════════════════════════
  //  氛围与装饰（程序化 Graphics，不新增资源）
  // ═══════════════════════════════════════════════

  /**
   * 柔和氛围光：ADD 混合的多层椭圆。位于背景（DEPTH_BG=-10）之上、
   * 普通 UI（depth 0）之下，不遮挡任何文字。
   */
  private createAmbientGlow(cx: number, width: number, height: number, visual: ResultVisual): void {
    const g = this.add.graphics().setDepth(DEPTH_BG_BORDER - 1);
    g.setBlendMode(Phaser.BlendModes.ADD);

    // 1) 标题区背后的径向光晕：由外向内叠层，越靠中心越亮
    const titleCY = height * 0.2;
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      const rx = width * (0.34 - 0.26 * t);
      const ry = height * (0.22 - 0.16 * t);
      g.fillStyle(visual.glowColor, 0.01 + 0.026 * t);
      g.fillEllipse(cx, titleCY, rx * 2, ry * 2);
    }

    // 2) 横向光带：贯穿标题与统计区，向左右渐隐
    const bandCY = height * 0.36;
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      g.fillStyle(visual.glowColor, 0.008 + 0.009 * t);
      g.fillEllipse(cx, bandCY, width * (0.96 - 0.2 * t), height * (0.46 - 0.16 * t));
    }

    // 3) 底部两侧的回光（朱红/暗金），压住下方空黑
    g.fillStyle(visual.glowEdgeColor, 0.055);
    g.fillEllipse(width * 0.1, height * 0.95, width * 0.42, height * 0.5);
    g.fillEllipse(width * 0.9, height * 0.95, width * 0.42, height * 0.5);
  }

  /**
   * 结果印章：朱红/深檀方印 + 双线金边 + 左右金线菱饰。
   * 以 cy 为中心，方印高 82（cy=80 时区间 [39,121]），装饰线不进入标题区。
   */
  private createResultSeal(cx: number, cy: number, visual: ResultVisual): void {
    const size = 82;
    const half = size / 2;
    const g = this.add.graphics();

    // 左右延伸金线：距印章 30px 起，向外 420px，不遮挡标题字（标题在下方独立一行）
    const lineInner = half + 30;
    const lineOuter = 420;
    g.lineStyle(2, visual.accentColor, 0.5);
    g.lineBetween(cx - lineOuter, cy, cx - lineInner, cy);
    g.lineBetween(cx + lineInner, cy, cx + lineOuter, cy);
    for (const dir of [-1, 1] as const) {
      const ex = cx + dir * lineOuter;
      g.fillStyle(visual.accentColor, 0.85);
      g.fillPoints([
        new Phaser.Math.Vector2(ex - 8, cy),
        new Phaser.Math.Vector2(ex, cy - 8),
        new Phaser.Math.Vector2(ex + 8, cy),
        new Phaser.Math.Vector2(ex, cy + 8),
      ], true);
      const mx = cx + dir * (lineInner + 28);
      g.fillStyle(visual.accentColor, 0.6);
      g.fillPoints([
        new Phaser.Math.Vector2(mx - 5, cy),
        new Phaser.Math.Vector2(mx, cy - 5),
        new Phaser.Math.Vector2(mx + 5, cy),
        new Phaser.Math.Vector2(mx, cy + 5),
      ], true);
    }

    // 印章底 + 双线金边
    g.fillStyle(visual.sealColor, 0.96);
    g.fillRoundedRect(cx - half, cy - half, size, size, 12);
    g.lineStyle(2.5, visual.accentColor, 0.92);
    g.strokeRoundedRect(cx - half, cy - half, size, size, 12);
    g.lineStyle(1, 0xf2e6c8, 0.32);
    g.strokeRoundedRect(cx - half + 5, cy - half + 5, size - 10, size - 10, 8);

    const sealText = this.add.text(cx, cy, visual.sealChar, {
      fontSize: '46px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#fdf2d8',
      stroke: '#3a0c08',
      strokeThickness: 3,
    }).setOrigin(0.5);

    this.tweens.add({
      targets: sealText,
      scaleX: { from: 0.6, to: 1 },
      scaleY: { from: 0.6, to: 1 },
      duration: 300,
      delay: 60,
      ease: 'Back.easeOut',
    });
  }

  /**
   * 「战绩」印章小标题 + 两侧延伸线。
   * 以 cy 为中心，印章高 52（cy=360 时区间 [334,386]）。
   */
  private createStatsHeader(cx: number, cy: number, accent: number): void {
    const sealW = 150;
    const sealH = 52;
    const g = this.add.graphics();

    // 两侧横线：从印章外 28px 延伸到卡片网格外缘（±(1172/2 - 26)）
    const lineStart = sealW / 2 + 28;
    const lineEnd = STAT_GRID_W / 2 - 26;
    g.lineStyle(1.5, accent, 0.42);
    g.lineBetween(cx - lineEnd, cy, cx - lineStart, cy);
    g.lineBetween(cx + lineStart, cy, cx + lineEnd, cy);
    for (const dir of [-1, 1] as const) {
      const dx = cx + dir * (lineStart + 26);
      g.fillStyle(accent, 0.75);
      g.fillPoints([
        new Phaser.Math.Vector2(dx - 6, cy),
        new Phaser.Math.Vector2(dx, cy - 6),
        new Phaser.Math.Vector2(dx + 6, cy),
        new Phaser.Math.Vector2(dx, cy + 6),
      ], true);
    }

    // 印章底：朱红 + 金边 + 内细线（沿用名人堂组标题的印章样式）
    g.fillStyle(0x8e2f22, 0.93);
    g.fillRoundedRect(cx - sealW / 2, cy - sealH / 2, sealW, sealH, 8);
    g.lineStyle(1.5, 0xd4a843, 0.78);
    g.strokeRoundedRect(cx - sealW / 2, cy - sealH / 2, sealW, sealH, 8);
    g.lineStyle(0.75, 0xe8d5a3, 0.32);
    g.strokeRoundedRect(cx - sealW / 2 + 3, cy - sealH / 2 + 3, sealW - 6, sealH - 6, 6);

    this.add.text(cx, cy, '战 绩', {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#fdf2d8',
      stroke: '#5a1010',
      strokeThickness: 2,
    }).setOrigin(0.5);
  }

  /**
   * 2×3 战绩卡片。top 为网格上缘（y=416 时两行占 [416,756]）。
   * 每张卡片：UIFactory.panel 无标题底（不依赖标题牌修复）+ 图标印章 + 标签 + 大号数值。
   */
  private createStatCards(cx: number, top: number, items: ResultStatItem[], visual: ResultVisual): void {
    const startX = cx - STAT_GRID_W / 2;
    items.forEach((item, i) => {
      const col = i % STAT_COLS;
      const row = Math.floor(i / STAT_COLS);
      const x = startX + col * (STAT_CARD_W + STAT_GAP_X);
      const y = top + row * (STAT_CARD_H + STAT_GAP_Y);

      // 卡片底：复用共享面板样式，不传标题（避免标题牌裁字/贴边）
      UIFactory.panel(this, x, y, STAT_CARD_W, STAT_CARD_H, undefined, { radius: 12, bgAlpha: 0.86 });

      const deco = this.add.graphics();
      // 顶部纸面提亮
      deco.fillStyle(0x3a1c0a, 0.3);
      deco.fillRoundedRect(x + 1.5, y + 1.5, STAT_CARD_W - 3, 42, { tl: 11, tr: 11, bl: 0, br: 0 });
      // 左上金角
      deco.lineStyle(2, visual.accentColor, 0.75);
      deco.lineBetween(x, y + 20, x, y);
      deco.lineBetween(x, y, x + 20, y);
      // 右上单字印章（46×46，位于 x+w-28-46，纵向 [y+20, y+66]）
      const sx = x + STAT_CARD_W - STAT_TEXT_PAD - STAT_SEAL_SIZE;
      const sy = y + 20;
      deco.fillStyle(0x2a1407, 0.95);
      deco.fillRoundedRect(sx, sy, STAT_SEAL_SIZE, STAT_SEAL_SIZE, 8);
      deco.lineStyle(1.2, visual.accentColor, 0.55);
      deco.strokeRoundedRect(sx, sy, STAT_SEAL_SIZE, STAT_SEAL_SIZE, 8);
      this.add.text(sx + STAT_SEAL_SIZE / 2, sy + STAT_SEAL_SIZE / 2, item.sealChar, {
        fontSize: '26px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#e0b050',
        stroke: '#1a0800',
        strokeThickness: 1,
      }).setOrigin(0.5);

      // 标签：y+42（字高约 34 → [y+25, y+59]），左对齐，与右侧印章（起点 x+298）不交集
      this.add.text(x + STAT_TEXT_PAD, y + 42, item.label, {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#d0a860',
        stroke: '#1a0800',
        strokeThickness: 2,
      }).setOrigin(0, 0.5);

      // 大号数值：y+102（46px 字高约 64 → [y+70, y+134]），与印章底（y+66）留 4px 以上
      const value = this.add.text(x + STAT_TEXT_PAD, y + 102, item.value, {
        fontSize: `${item.valueFontSize}px`,
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#fff0c8',
        stroke: '#1a0800',
        strokeThickness: 2,
      }).setOrigin(0, 0.5);
      // 长文本（如无尽轮次）按实测宽度逐级收缩，保证不溢出卡片内边距
      let size = item.valueFontSize;
      for (let pass = 0; pass < 3 && value.width > STAT_VALUE_MAX_W; pass++) {
        const next = fitFontSize(value.width, size, STAT_VALUE_MAX_W, 24);
        if (next >= size) break;
        size = next;
        value.setFontSize(size);
      }
    });
  }

  /** 主按钮光晕：位于按钮容器（DEPTH_UI）之下，仅作层级强调，不拦截点击 */
  private createPrimaryHalo(x: number, y: number, accent: number): void {
    const g = this.add.graphics().setDepth(DEPTH_UI - 1);
    g.lineStyle(12, accent, 0.1);
    g.strokeRoundedRect(x - BUTTON_W / 2 - 5, y - BUTTON_H / 2 - 5, BUTTON_W + 10, BUTTON_H + 10, 10);
    g.lineStyle(2.5, 0xe8d5a3, 0.32);
    g.strokeRoundedRect(x - BUTTON_W / 2 - 4, y - BUTTON_H / 2 - 4, BUTTON_W + 8, BUTTON_H + 8, 9);
  }
}

function emptyStats(): RunStats {
  return {
    mode: 'standard',
    cycle: 1,
    floor: 0,
    progressText: '第 0 / 36 层',
    battlesWon: 0,
    bossKills: 0,
    tongbao: 0,
    rosterCount: 0,
  };
}
