import Phaser from 'phaser';
import type { GameModeConfig, GameModeId } from '../models/GameModes';
import { GAME_MODES, getGameMode } from '../models/GameModes';
import { PLAYER_VITALITY } from '../models/RunState';
import { UIFactory } from '../utils/UIFactory';
import { GameAudioManager } from '../utils/GameAudioManager';
import { FONT_FAMILY, DEPTH_UI } from '../constants/Layout';
import { applyAnimationSpeed } from '../settings/GameSettings';

const CARD_W = 620;
const CARD_H = 650;
const CARD_GAP = 40;
const CARD_TOP = 226;
const CARD_RADIUS = 16;

const DIFFICULTY_TAG: Record<GameModeId, string> = {
  quick: '轻松',
  standard: '标准',
  endless: '挑战',
};

/** 每种模式的主题色与印章字符（沿用既有低饱和墨绿/金/朱红体系） */
const MODE_THEMES: Record<GameModeId, { accent: number; accentText: string; band: number; seal: string }> = {
  quick: { accent: 0x3f8f7f, accentText: '#a8e6d4', band: 0x16332d, seal: '疾' },
  standard: { accent: 0xd4a843, accentText: '#ffdf90', band: 0x3a2a10, seal: '鼎' },
  endless: { accent: 0xb8543a, accentText: '#ffb38a', band: 0x3a1810, seal: '∞' },
};

/**
 * 征途模式选择场景（2400×1080）：
 * 三张横向大卡片（快速局 / 标准局 / 无尽模式），每张展示难度星标、层数/轮次、
 * 初始天命、战斗气数、敌人强度、模式描述与「选择此模式」按钮。
 *
 * 布局（2400×1080）：
 * - 标题 y=98 · 副标题 y=158 · 分割线 y=194
 * - 卡片：top=226、高 650 → 底 876；宽 620 × 3 + 间距 40 × 2 = 1940，左右边缘各 230（≥100）
 * - 底部「返回主菜单」按钮 y=972（高 72 → 936..1008，与卡片底 gap=60，不压卡片、不贴底）
 * - 卡面顶部：左上主题印章 68×68（left+38..left+106 × top+16..top+84）、
 *   模式名（top+46..top+106，居中、宽约 208）、右上角标签（右缘 left+596、top+13..top+59）
 *   —— 印章与模式名水平 gap ≥100，模式名与标签水平 gap ≥50，三者互不重叠
 * - 接收 init({ preselect })，高亮上次模式并显示「上次选择」小标签；
 *   无 preselect 时仅在标准局卡显示「推荐」标签，两者互斥
 */
export class ModeSelectScene extends Phaser.Scene {
  private preselect: GameModeId | null = null;
  private cardContainers: Phaser.GameObjects.Container[] = [];

  constructor() {
    super({ key: 'ModeSelectScene' });
  }

  init(data?: { preselect?: GameModeId }): void {
    const requested = data?.preselect;
    this.preselect = requested && GAME_MODES.some((m) => m.id === requested) ? requested : null;
  }

  private resetSceneState(): void {
    for (const c of this.cardContainers) c.destroy();
    this.cardContainers = [];
    this.tweens.killAll();
  }

  create(): void {
    this.resetSceneState();
    applyAnimationSpeed(this);

    const { width, height } = this.scale;
    const cx = width / 2;

    this.cameras.main.fadeIn(300);
    UIFactory.darkBgWithBorder(this, width, height, 8);

    this.add.text(cx, 98, '选择征途模式', {
      fontSize: '64px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#3a2010',
      strokeThickness: 4,
    }).setOrigin(0.5);

    this.add.text(cx, 158, '不同长度，同样的一局定天下', {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#e8b858',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);

    UIFactory.divider(this, cx, 194);

    // 三张卡片横向居中：总宽 1940，左边缘 (2400-1940)/2 = 230
    const totalW = GAME_MODES.length * CARD_W + (GAME_MODES.length - 1) * CARD_GAP;
    const startX = (width - totalW) / 2;
    GAME_MODES.forEach((cfg, i) => {
      const cardCx = startX + i * (CARD_W + CARD_GAP) + CARD_W / 2;
      const cardCy = CARD_TOP + CARD_H / 2;
      this.createModeCard(cardCx, cardCy, cfg, i);
    });

    UIFactory.button(this, cx, 972, '⌂', '返回主菜单', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.goBack();
    }, {
      w: 320, h: 72,
      textStyle: { fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3 },
    });

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    GameAudioManager.playBgm(this, 'bgm_menu', { loop: true });
  }

  /** 卡片核心信息行：层数/轮次、初始天命、战斗气数、敌人强度 */
  private infoRows(cfg: GameModeConfig): [string, string][] {
    const floorsText = cfg.endless
      ? `每轮 ${cfg.chapterFloors} 层 · 无限`
      : `${cfg.initialFloors} 层 · ${Math.floor(cfg.initialFloors / cfg.bossEvery)} 个 Boss`;
    const destinyText = `${cfg.initialDestiny} / ${cfg.initialDestinyMax}`;
    const vitalityText = cfg.playerVitalityBonus > 0
      ? `${PLAYER_VITALITY + cfg.playerVitalityBonus}（+${cfg.playerVitalityBonus}）`
      : `${PLAYER_VITALITY}`;
    const enemyText = cfg.endless
      ? `每轮 +${Math.round(cfg.enemyScalePerCycle * 100)}%`
      : cfg.enemyVitalityScale < 1
        ? `×${cfg.enemyVitalityScale}（更轻松）`
        : `×${cfg.enemyVitalityScale}（标准）`;
    return [
      ['层数 / 轮次', floorsText],
      ['初始天命', destinyText],
      ['战斗气数', vitalityText],
      ['敌人强度', enemyText],
    ];
  }

  private createModeCard(cardCx: number, cardCy: number, cfg: GameModeConfig, order: number): void {
    const isPreselected = this.preselect === cfg.id;
    const isRecommended = this.preselect === null && cfg.id === 'standard';
    const theme = MODE_THEMES[cfg.id];
    const card = this.add.container(cardCx, cardCy).setDepth(DEPTH_UI);
    this.cardContainers.push(card);

    const left = -CARD_W / 2;
    const top = -CARD_H / 2;

    // 卡面底板（hover / 上次选择 / 推荐时重绘描边）
    const bg = this.add.graphics();
    const drawBg = (hover = false) => {
      bg.clear();
      bg.fillStyle(0x1f1208, 0.94);
      bg.fillRoundedRect(left, top, CARD_W, CARD_H, CARD_RADIUS);
      // 顶部主题色横带（96px 高，印章与标签、模式名都位于其中）
      bg.fillStyle(theme.band, isPreselected ? 0.85 : 0.6);
      bg.fillRoundedRect(left + 2, top + 2, CARD_W - 4, 96, { tl: CARD_RADIUS - 2, tr: CARD_RADIUS - 2, bl: 0, br: 0 });
      bg.fillStyle(theme.accent, hover ? 0.16 : 0.1);
      bg.fillRoundedRect(left + 2, top + 2, CARD_W - 4, 96, { tl: CARD_RADIUS - 2, tr: CARD_RADIUS - 2, bl: 0, br: 0 });
      if (isPreselected) {
        bg.lineStyle(hover ? 3.5 : 3, hover ? 0xf0dca8 : 0xd4a843, 1);
        bg.strokeRoundedRect(left, top, CARD_W, CARD_H, CARD_RADIUS);
        bg.lineStyle(1, 0xd4a843, 0.35);
        bg.strokeRoundedRect(left + 7, top + 7, CARD_W - 14, CARD_H - 14, CARD_RADIUS - 4);
      } else if (isRecommended) {
        bg.lineStyle(hover ? 3 : 2.4, hover ? 0xf0dca8 : theme.accent, hover ? 1 : 0.9);
        bg.strokeRoundedRect(left, top, CARD_W, CARD_H, CARD_RADIUS);
        bg.lineStyle(1, theme.accent, 0.3);
        bg.strokeRoundedRect(left + 7, top + 7, CARD_W - 14, CARD_H - 14, CARD_RADIUS - 4);
      } else {
        bg.lineStyle(hover ? 2.5 : 1.5, hover ? theme.accent : 0x5a4030, hover ? 1 : 0.8);
        bg.strokeRoundedRect(left, top, CARD_W, CARD_H, CARD_RADIUS);
        if (hover) {
          // 底光：hover 时卡片下缘泛出主题色柔光
          bg.fillStyle(theme.accent, 0.1);
          bg.fillRoundedRect(left + 16, top + CARD_H - 58, CARD_W - 32, 44, { tl: 16, tr: 16, bl: CARD_RADIUS - 8, br: CARD_RADIUS - 8 });
        }
      }
    };
    drawBg();
    card.add(bg);

    // 左上主题印章：68×68，中心 (left+72, top+50) → [left+38,left+106] × [top+16,top+84]
    const sealCx = left + 72;
    const sealCy = top + 50;
    const seal = this.add.graphics();
    seal.fillStyle(theme.accent, isPreselected ? 0.24 : 0.16);
    seal.fillRoundedRect(sealCx - 34, sealCy - 34, 68, 68, 12);
    seal.lineStyle(2, theme.accent, 0.95);
    seal.strokeRoundedRect(sealCx - 34, sealCy - 34, 68, 68, 12);
    seal.lineStyle(1, theme.accent, 0.45);
    seal.strokeRoundedRect(sealCx - 28, sealCy - 28, 56, 56, 8);
    card.add(seal);
    card.add(this.add.text(sealCx, sealCy - 1, theme.seal, {
      fontSize: '38px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: theme.accentText,
      stroke: '#120a06',
      strokeThickness: 2,
    }).setOrigin(0.5));

    // 右上角标签：「上次选择」（金底实心，主层级）或「推荐」（金边描边，次层级）
    // 右缘固定在 left + CARD_W - 24，中心 y = top + 36，实测高约 42（预算 46）
    if (isPreselected) {
      card.add(this.add.text(CARD_W / 2 - 24, top + 36, '上次选择', {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#2a1508',
        backgroundColor: '#d4a843',
        padding: { x: 10, y: 4 },
        stroke: '#d4a843',
        strokeThickness: 1,
      }).setOrigin(1, 0.5));
    } else if (isRecommended) {
      card.add(this.add.text(CARD_W / 2 - 24, top + 36, '推荐', {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
        backgroundColor: '#2a180b',
        padding: { x: 12, y: 4 },
        stroke: '#d4a843',
        strokeThickness: 2,
      }).setOrigin(1, 0.5));
    }

    // 模式名
    card.add(this.add.text(0, top + 76, cfg.name, {
      fontSize: '52px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#1a0800',
      strokeThickness: 3,
    }).setOrigin(0.5));

    // 难度星标 + 标签
    const stars = '★'.repeat(cfg.difficulty) + '☆'.repeat(Math.max(0, 3 - cfg.difficulty));
    card.add(this.add.text(0, top + 130, `难度 ${stars} · ${DIFFICULTY_TAG[cfg.id]}`, {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#e8b858',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5));

    // 副标题
    card.add(this.add.text(0, top + 172, cfg.subtitle, {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      color: '#c8a878',
    }).setOrigin(0.5));

    // 分隔线
    const line = this.add.graphics();
    line.lineStyle(1, theme.accent, 0.5);
    line.lineBetween(-CARD_W / 2 + 46, top + 202, CARD_W / 2 - 46, top + 202);
    card.add(line);

    // 核心信息 4 行（标签左对齐 / 数值右对齐）
    const rows = this.infoRows(cfg);
    rows.forEach(([label, value], i) => {
      const ry = top + 242 + i * 46;
      card.add(this.add.text(left + 52, ry, label, {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        color: '#c8a878',
      }).setOrigin(0, 0.5));
      card.add(this.add.text(CARD_W / 2 - 52, ry, value, {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
        stroke: '#1a0800',
        strokeThickness: 2,
      }).setOrigin(1, 0.5));
    });

    // 描述（强制 useAdvancedWrap 中文按字换行，宽 548、30px、约 2 行）
    card.add(UIFactory.wrappedText(this, 0, top + 430, cfg.description, {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      color: '#d8c8a8',
      align: 'center',
      lineSpacing: 10,
    }, CARD_W - 72).setOrigin(0.5, 0));

    // 整卡 hover 热区（放在按钮之前，避免遮挡按钮点击）
    const hoverZone = this.add.zone(0, 0, CARD_W, CARD_H).setInteractive();
    hoverZone.on('pointerover', () => drawBg(true));
    hoverZone.on('pointerout', () => drawBg(false));
    card.add(hoverZone);

    // 选择按钮（高 76 ≥ 72）
    const selectBtn = UIFactory.button(this, 0, CARD_H / 2 - 62, '▸', '选择此模式', () => {
      this.chooseMode(cfg.id);
    }, {
      w: 440, h: 76,
      textStyle: { fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3 },
      normalBg: isPreselected ? 0x6b3820 : 0x5a3018,
      normalStroke: isPreselected ? 0xf0dca8 : 0xc8a050,
    });
    card.add(selectBtn);

    // 入场：轻微上浮 + 淡入（受动画速度设置控制）
    card.setAlpha(0);
    card.y = cardCy + 22;
    this.tweens.add({
      targets: card,
      alpha: 1,
      y: cardCy,
      duration: 260,
      delay: order * 70,
      ease: 'Sine.easeOut',
    });
  }

  private chooseMode(mode: GameModeId): void {
    GameAudioManager.playSfx(this, 'sfx_button');
    const normalized = getGameMode(mode).id;
    GameAudioManager.stopBgm(this);
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('StartSelectScene', { mode: normalized });
    });
  }

  private goBack(): void {
    GameAudioManager.stopBgm(this);
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('MenuScene');
    });
  }
}
