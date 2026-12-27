import Phaser from 'phaser';
import type { PlayerCharacterId } from '../models/Character';
import { PLAYER_CHARACTERS } from '../models/Character';
import { randomCheapCharacterChoices, characterPrice } from '../models/Shop';
import * as RunManager from '../models/RunManager';
import type { GameModeId } from '../models/GameModes';
import { getGameMode } from '../models/GameModes';
import { UIFactory } from '../utils/UIFactory';
import { GameAudioManager } from '../utils/GameAudioManager';
import { FONT_FAMILY, AVATAR_SOURCE_SIZE, CURRENCY_ICON_DISPLAY } from '../constants/Layout';
import { applyAnimationSpeed } from '../settings/GameSettings';
import { shouldAutoShowTutorial } from '../tutorial/TutorialProgress';
import { START_SELECT_METRICS, wrapCjkText } from '../utils/onboardingMetrics';

const CHOICE_COUNT = 3;
const CARD_W = START_SELECT_METRICS.cardW;
const CARD_H = START_SELECT_METRICS.cardH;
const CARD_GAP = START_SELECT_METRICS.cardGap;
const DESC_FONT_SIZE = START_SELECT_METRICS.descFontSize;
const DESC_WRAP_WIDTH = START_SELECT_METRICS.descWrapWidth;

/** 卡面状态：普通 / hover / 已选中 */
type CardVisualState = 'normal' | 'hover' | 'selected';

/** 进入开局场景时每张候选卡的交互句柄（选中后统一锁死） */
interface ChoiceCardView {
  id: PlayerCharacterId;
  zone: Phaser.GameObjects.Zone;
  visual: Phaser.GameObjects.Container;
  draw: (state: CardVisualState) => void;
  dim: () => void;
}

/**
 * 开局三选一场景：从最便宜一档随机抽取三位人杰，玩家选择一位作为初始阵容。
 * 选定后创建新局（以所选角色开局）并进入 MapScene；返回则回到主菜单（不创建新局）。
 *
 * 布局（2400×1080）：
 * - 标题 y=0.108h · 模式徽章 y=0.172h · 分割线 y=0.213h
 * - 说明 y=0.24h（高约 32 → 243..275）· 操作提示 y=0.278h（26px，高约 28 → 286..314）
 * - 三张候选卡：cardTop=0.305h=329.4，高 620 → 卡底 949.4；卡间距 80
 * - 返回按钮 y=0.945h=1020.6（高 72 → 984.6..1056.6，与卡底 gap 35.2）
 * - 卡内纵向以卡中心 ccy 为基准：
 *   头像 [-295,-95] → 姓名 [-79,-31] → 朝代 [-19,11] → 技能名 [25,57]
 *   → 描述 [69, 69 + 行数×28]（26px，最坏 6 行 → 底 237）
 *   → 招募价 [252,288]（gap 15；价格底距卡底 22）
 */
export class StartSelectScene extends Phaser.Scene {
  private mode: GameModeId = 'standard';
  private choices: PlayerCharacterId[] = [];
  private cardContainers: Phaser.GameObjects.Container[] = [];
  private cardViews: ChoiceCardView[] = [];
  private selected = false;
  private selectTimer: Phaser.Time.TimerEvent | null = null;

  constructor() {
    super({ key: 'StartSelectScene' });
  }

  init(data?: { mode?: GameModeId }): void {
    this.mode = getGameMode(data?.mode).id;
  }

  private resetSceneState(): void {
    this.selectTimer?.remove(false);
    this.selectTimer = null;
    this.choices = [];
    this.tweens.killAll();
    for (const c of this.cardContainers) c.destroy();
    this.cardContainers = [];
    this.cardViews = [];
    this.selected = false;
  }

  create(): void {
    this.resetSceneState();
    applyAnimationSpeed(this);

    const { width, height } = this.scale;
    const cx = width / 2;

    this.cameras.main.fadeIn(400);

    UIFactory.darkBgWithBorder(this, width, height, 8);

    this.add.text(cx, height * 0.108, '选 择 开 局 人 杰', {
      fontSize: '56px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#3a2010',
      strokeThickness: 4,
    }).setOrigin(0.5);

    // 模式徽章（如「标准局 · 36 层 · 天命 40/80」）
    const badgeStr = this.modeBadgeText();
    const badgeY = height * 0.172;
    const badgeText = this.add.text(cx, badgeY, badgeStr, {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);
    const pillPadX = 28;
    const pillH = 46;
    const pill = this.add.graphics().setDepth(-1);
    pill.fillStyle(0x2a1508, 0.94);
    pill.fillRoundedRect(cx - badgeText.width / 2 - pillPadX, badgeY - pillH / 2, badgeText.width + pillPadX * 2, pillH, pillH / 2);
    pill.lineStyle(1.5, 0xb89040, 0.85);
    pill.strokeRoundedRect(cx - badgeText.width / 2 - pillPadX, badgeY - pillH / 2, badgeText.width + pillPadX * 2, pillH, pillH / 2);

    UIFactory.divider(this, cx, height * 0.213);

    // 说明行（上移 12px，为下方 26px 操作提示腾出 ≥10px 间距）
    this.add.text(cx, height * 0.24, '从随机三位人杰（招募价最低档）中选一位，作为本局初始阵容', {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#e8b858',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);

    // 操作提示：26px，位于说明行与卡片之间（286..314，距卡顶 329.4 有 15.4px）
    this.add.text(cx, height * 0.278, '点击卡面选定人杰 · 选定后立即开局', {
      fontSize: '26px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffd98a',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);

    // 每次进入场景随机抽取三个最便宜一档候选
    this.choices = randomCheapCharacterChoices(CHOICE_COUNT);

    const cardTop = height * START_SELECT_METRICS.cardTopRatio;
    const cardCenterY = cardTop + CARD_H / 2;
    const totalW = this.choices.length * CARD_W + (this.choices.length - 1) * CARD_GAP;
    const startX = (width - totalW) / 2;

    this.choices.forEach((id, i) => {
      const ccx = startX + i * (CARD_W + CARD_GAP) + CARD_W / 2;
      this.createChoiceCard(ccx, cardCenterY, id);
    });

    UIFactory.button(this, cx, height * 0.945, '⌂', '返回主菜单', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.goBack();
    }, { w: 320, h: 72, textStyle: { fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3 } });

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    GameAudioManager.playBgm(this, 'bgm_menu', { loop: true });
  }

  /** 标题下模式徽章文本：`标准局 · 36 层 · 天命 40/80` / `无尽模式 · 每轮 9 层 · 天命 40/80` */
  private modeBadgeText(): string {
    const cfg = getGameMode(this.mode);
    const floors = cfg.endless ? `每轮 ${cfg.chapterFloors} 层` : `${cfg.initialFloors} 层`;
    return `${cfg.name} · ${floors} · 天命 ${cfg.initialDestiny}/${cfg.initialDestinyMax}`;
  }

  /** 卡片 hover / 选中的位移量（改子容器 y，不动外层热区与容器 scale） */
  private static readonly HOVER_LIFT = -6;
  private static readonly SELECT_LIFT = -10;

  /**
   * 绘制一张候选角色卡。卡内纵向排布（相对卡中心 ccy，常量见 START_SELECT_METRICS）：
   * 头像 200px@ccy-195 → 姓名@ccy-55 → 朝代@ccy-4 → 技能名@ccy+41 →
   * 技能描述（UIFactory.wrappedText 中文按字换行，26px，顶部锚定 ccy+69 向下生长）
   * → 招募价@ccy+270。
   * 边界：描述最坏 6 行（实测 169px）→ 底 ccy+238，价格顶 ccy+252（gap 14）；
   * 价格底 ccy+288，卡底 ccy+310（gap 22）。
   */
  private createChoiceCard(ccx: number, ccy: number, id: PlayerCharacterId): void {
    const char = PLAYER_CHARACTERS[id];
    const container = this.add.container(0, 0);
    this.cardContainers.push(container);

    // 视觉子容器：以卡中心为原点，hover / 选中时只移动它（热区留在外层不动）
    const visual = this.add.container(ccx, ccy);
    container.add(visual);

    const left = -CARD_W / 2;
    const top = -CARD_H / 2;

    // 卡面（整卡可点击，hover 提亮金边 + 底光，选中短暂高亮）
    const bg = this.add.graphics();
    const draw = (state: CardVisualState) => {
      bg.clear();
      if (state === 'selected') {
        // 外圈柔光
        bg.lineStyle(10, 0xf0d9a0, 0.16);
        bg.strokeRoundedRect(left - 5, top - 5, CARD_W + 10, CARD_H + 10, 16);
        bg.fillStyle(0x33200f, 0.97);
        bg.fillRoundedRect(left, top, CARD_W, CARD_H, 12);
        bg.fillStyle(0xf0d9a0, 0.16);
        bg.fillRoundedRect(left + 12, top + CARD_H - 78, CARD_W - 24, 64, { tl: 18, tr: 18, bl: 10, br: 10 });
        bg.lineStyle(4, 0xfff0c0, 1);
        bg.strokeRoundedRect(left, top, CARD_W, CARD_H, 12);
        bg.lineStyle(1.5, 0xd4a843, 0.65);
        bg.strokeRoundedRect(left + 7, top + 7, CARD_W - 14, CARD_H - 14, 8);
      } else if (state === 'hover') {
        bg.fillStyle(0x24130a, 0.94);
        bg.fillRoundedRect(left, top, CARD_W, CARD_H, 12);
        // 顶部与底部柔光
        bg.fillStyle(0xd4a843, 0.07);
        bg.fillRoundedRect(left + 2, top + 2, CARD_W - 4, 78, { tl: 10, tr: 10, bl: 0, br: 0 });
        bg.fillStyle(0xd4a843, 0.12);
        bg.fillRoundedRect(left + 14, top + CARD_H - 70, CARD_W - 28, 56, { tl: 16, tr: 16, bl: 10, br: 10 });
        bg.lineStyle(2.5, 0xf0d9a0, 1);
        bg.strokeRoundedRect(left, top, CARD_W, CARD_H, 12);
        bg.lineStyle(1, 0xd4a843, 0.45);
        bg.strokeRoundedRect(left + 6, top + 6, CARD_W - 12, CARD_H - 12, 8);
      } else {
        bg.fillStyle(0x1a0a04, 0.86);
        bg.fillRoundedRect(left, top, CARD_W, CARD_H, 12);
        bg.lineStyle(1.5, 0x5a4030, 0.75);
        bg.strokeRoundedRect(left, top, CARD_W, CARD_H, 12);
      }
    };
    draw('normal');
    visual.add(bg);

    // 头像（512 源图，setScale 缩放）
    const portraitSize = 200;
    const portraitY = -195;
    const avatarBg = this.add.graphics();
    avatarBg.fillStyle(0x2a1508, 1);
    avatarBg.fillRoundedRect(-portraitSize / 2 - 4, portraitY - portraitSize / 2 - 4, portraitSize + 8, portraitSize + 8, 10);
    visual.add(avatarBg);
    const img = this.add.image(0, portraitY, `char_${id}`);
    img.setScale(portraitSize / AVATAR_SOURCE_SIZE);
    visual.add(img);

    // 姓名
    visual.add(this.add.text(0, START_SELECT_METRICS.nameOffset, char.name, {
      fontSize: '42px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#1a0800',
      strokeThickness: 3,
    }).setOrigin(0.5));

    // 朝代
    visual.add(this.add.text(0, START_SELECT_METRICS.dynastyOffset, `【${char.dynasty}】`, {
      fontSize: '26px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#c8a878',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5));

    // 技能名
    const visibleAbilities = char.abilities.filter((a) => !a.hidden);
    const skillNames = visibleAbilities.map((a) => a.name).join(' · ');
    visual.add(this.add.text(0, START_SELECT_METRICS.skillNameOffset, skillNames, {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#e0b878',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5));

    // 技能描述：先由 wrapCjkText 做行首/行末禁则与显式断行（避免「。」孤独成行），
    // 再交给 UIFactory.wrappedText（强制 useAdvancedWrap）。每行宽度预留 6px，Phaser 不会二次折行。
    // 26px、行高约 28px、顶部锚定 ccy+69；最坏 6 行 → 底 ccy+238，距招募价（顶 ccy+252）14px。
    const rawDesc = visibleAbilities.map((a) => a.description).join(' ');
    const descStr = wrapCjkText(rawDesc, DESC_WRAP_WIDTH, DESC_FONT_SIZE);
    visual.add(UIFactory.wrappedText(this, 0, START_SELECT_METRICS.descTopOffset, descStr, {
      fontSize: `${DESC_FONT_SIZE}px`,
      fontFamily: FONT_FAMILY,
      color: '#c8a878',
      stroke: '#1a0800',
      strokeThickness: 1,
      align: 'center',
    }, DESC_WRAP_WIDTH).setOrigin(0.5, 0));

    // 招募价（最便宜一档，铜钱图标 + 数字，与黄金台价格样式一致）
    const priceGroup = this.add.container(0, START_SELECT_METRICS.priceCenterOffset);
    const coin = this.add.image(0, 0, 'node_tongbao').setOrigin(1, 0.5);
    coin.setScale(CURRENCY_ICON_DISPLAY / coin.width);
    const priceTxt = this.add.text(6, 0, `${characterPrice(id)}`, {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf80',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    priceGroup.add([coin, priceTxt]);
    visual.add(priceGroup);

    // 悬停 / 选中的纵向位移：只 tween visual 的 y，热区保持固定，避免边缘抖动/坐标偏移
    const moveVisual = (y: number, duration = 110) => {
      this.tweens.killTweensOf(visual);
      this.tweens.add({ targets: visual, y, duration, ease: 'Sine.easeOut' });
    };

    // 整卡点击热区（固定在外层容器，不随 hover 上移）
    const zone = this.add.zone(ccx, ccy, CARD_W, CARD_H).setInteractive({ cursor: 'pointer' });
    container.add(zone);
    zone.on('pointerover', () => {
      if (this.selected) return;
      draw('hover');
      moveVisual(ccy + StartSelectScene.HOVER_LIFT);
    });
    zone.on('pointerout', () => {
      if (this.selected) return;
      draw('normal');
      moveVisual(ccy);
    });
    zone.on('pointerdown', () => {
      if (this.selected) return;
      this.selectCharacter(id);
    });

    const view: ChoiceCardView = {
      id,
      zone,
      visual,
      draw,
      dim: () => {
        this.tweens.killTweensOf(visual);
        draw('normal');
        this.tweens.add({ targets: visual, alpha: 0.4, y: ccy, duration: 160, ease: 'Sine.easeOut' });
      },
    };
    this.cardViews.push(view);
  }

  private selectCharacter(id: PlayerCharacterId): void {
    if (this.selected) return;
    this.selected = true;
    // 选定即开局：以所选角色 + 当前模式创建新局（覆盖旧存档）
    RunManager.startNewRun(undefined, id, this.mode);
    // 新局立即落盘：覆盖旧档后即使玩家在教程/首个节点前退出也不会丢局或复活旧进度
    RunManager.save();
    GameAudioManager.playSfx(this, 'sfx_button');

    // 选中反馈：禁用全部热区（锁死重复点击），选中卡上浮 + 金色高亮，其余卡淡出
    for (const view of this.cardViews) {
      view.zone.disableInteractive();
      view.zone.removeAllListeners();
      if (view.id === id) {
        this.tweens.killTweensOf(view.visual);
        view.draw('selected');
        this.tweens.add({
          targets: view.visual,
          y: view.visual.y + StartSelectScene.SELECT_LIFT,
          duration: 120,
          ease: 'Sine.easeOut',
        });
      } else {
        view.dim();
      }
    }

    // 短暂停留展示选中高亮后再淡出（动画速度设置仍控制 tween；淡出与原逻辑一致）
    GameAudioManager.stopBgm(this);
    this.selectTimer = this.time.delayedCall(180, () => {
      this.selectTimer = null;
      if (!this.scene.isActive('StartSelectScene')) return;
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        // 首次进入新局自动展示教程；看完后回地图
        if (shouldAutoShowTutorial()) {
          this.scene.start('TutorialScene', { returnTo: 'MapScene', mode: this.mode });
        } else {
          this.scene.start('MapScene');
        }
      });
    });
  }

  private goBack(): void {
    GameAudioManager.stopBgm(this);
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('MenuScene');
    });
  }
}
