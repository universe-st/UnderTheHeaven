import Phaser from 'phaser';
import { loadAudioSettings, saveAudioSettings } from '../AudioSettings';
import { GameAudioManager } from '../utils/GameAudioManager';
import { VoiceManager } from '../utils/VoiceManager';
import { UIFactory } from '../utils/UIFactory';
import { FONT_FAMILY, DEPTH_OVERLAY, DEPTH_OVERLAY_TEXT, HALL_OF_FAME_ICON_DISPLAY } from '../constants/Layout';
import * as RunManager from '../models/RunManager';
import {
  ANIMATION_SPEED_OPTIONS,
  applyAnimationSpeed,
  getAnimationSpeed,
  setAnimationSpeed,
  type AnimationSpeed,
} from '../settings/GameSettings';
import { getSafeInsets } from '../utils/SafeArea';
import { FONT_SIZE, formatAnimationSpeed } from '../utils/typography';

const SHOW_TEST_BUTTON = true;

/** 主菜单主按钮尺寸（触控目标 ≥ 72px） */
const PRIMARY_BTN_W = 420;
const PRIMARY_BTN_H = 86;
/** 设置面板尺寸（3 个音量滑块 + 4 档动画速度 + 自动保存提示） */
const SETTINGS_PANEL_W = 840;
const SETTINGS_PANEL_H = 580;

export class MenuScene extends Phaser.Scene {
  private particles: Phaser.GameObjects.Graphics[] = [];
  private bgImage!: Phaser.GameObjects.Image;
  private muteIndicator: Phaser.GameObjects.Text | null = null;

  private settingsOpen = false;
  private settingsContainer: Phaser.GameObjects.Container | null = null;
  private newRunConfirmContainer: Phaser.GameObjects.Container | null = null;
  private bgmVolume = 0.3;
  private sfxVolume = 0.5;
  private voiceVolume = 0.7;

  constructor() {
    super({ key: 'MenuScene' });
  }

  private resetSceneState(): void {
    this.particles = [];
    this.muteIndicator?.destroy();
    this.muteIndicator = null;
    this.settingsOpen = false;
    this.settingsContainer?.destroy();
    this.settingsContainer = null;
    this.newRunConfirmContainer?.destroy();
    this.newRunConfirmContainer = null;
    const settings = loadAudioSettings();
    this.bgmVolume = settings.bgmVolume;
    this.sfxVolume = settings.sfxVolume;
    this.voiceVolume = settings.voiceVolume;
    this.tweens.killAll();
    // killAll 会把 timeScale 重置为 1：场景每次重建/重启后都重新应用玩家选择的动画速度
    applyAnimationSpeed(this);
  }

  create(): void {
    this.resetSceneState();
    // 进入主菜单先校验一次存档：损坏存档在此就地清除，继续按钮恢复置灰，而不是等到点击后黑屏
    if (RunManager.hasSave()) RunManager.load();

    const { width, height } = this.scale;
    const cx = width / 2;
    const insets = getSafeInsets();

    this.bgImage = UIFactory.imageBg(this, width, height, 'game_background');

    // ── 标题区 ──
    // 2400×1080 下的纵向边界（titleY = 259.2）：
    //   上分隔线 y=157.2；标题框 580×180 → [169.2, 349.2]
    //   主标题(100px, 实测文本高 112) 中心 231.2 → [175.2, 287.2]
    //   副标题(38px, 实测文本高 44)  中心 313.2 → [291.2, 335.2]（与主标题文本框 gap 4，墨迹不接触）
    //   下分隔线 y=363.2；首个主按钮顶 437.6 → 与标题区 gap 74.4
    const titleY = height * 0.24;
    UIFactory.divider(this, cx, titleY - 102);
    UIFactory.titleFrame(this, cx, titleY, 580, 180);

    this.add.text(cx, titleY - 28, '天 下 牌', {
      fontSize: '100px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#3a2010',
      strokeThickness: 5,
    }).setOrigin(0.5);

    this.add.text(cx, titleY + 54, '一 局 定 天 下', {
      fontSize: '38px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#e8b858',
      stroke: '#1a0800',
      strokeThickness: 3,
    }).setOrigin(0.5);

    UIFactory.divider(this, cx, titleY + 104);

    this.createHallOfFameButton(width, insets.right, insets.top);

    // ── 主按钮列：4 个主按钮（固定槽位）+ 1 个次级按钮（测试游戏）+ 版本号，间距已做区间校核 ──
    // 2400×1080 下的纵向区间：
    //   主按钮 i=0..3: 中心 480.6/578.9/677.2/775.5，高 86 → 相邻 gap 12；底 818.5
    //   测试游戏:      中心 870.5，高 72 → [834.5, 906.5]，与上方 gap 16
    //   版本号:        底 1040，顶约 1004 → 与测试按钮 gap ≈ 97
    // 无存档时「继续游戏」仍占第 2 槽位（同中心/同高，仅换禁用皮肤并把“暂无存档”内嵌在按钮内），
    // 不改变行高，因此上下按钮位置不会跳动。
    const primaryStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontSize: `${FONT_SIZE.button}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 3,
    };
    const primaryY = (index: number) => height * (0.445 + index * 0.091);

    // 主 CTA「开始游戏」：沿用深檀色板，仅提亮为暖金底 + 更亮金边 + 四角角饰，与次按钮拉开层级
    const primaryCtaConfig = {
      w: PRIMARY_BTN_W,
      h: PRIMARY_BTN_H,
      textStyle: primaryStyle,
      normalBg: 0x6b3820,
      normalStroke: 0xe6c778,
      hoverBg: 0x7d4526,
      hoverStroke: 0xffe9b0,
      pressedBg: 0x3a2010,
      pressedStroke: 0xa08040,
      corners: true,
    };

    UIFactory.button(this, cx, primaryY(0), '▸', '开始游戏', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      if (RunManager.hasSave()) {
        this.showNewRunConfirm();
        return;
      }
      this.gotoModeSelect();
    }, primaryCtaConfig);

    // 「继续游戏」：有存档时可用；无存档时用统一的深檀禁用态（暗金边 + 可读次要文字），
    // 内嵌「暂无存档」说明，一眼可见不可用原因；不创建交互热区，点击无响应。
    if (RunManager.hasSave()) {
      UIFactory.button(this, cx, primaryY(1), '✦', '继续游戏', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        if (RunManager.load()) {
          GameAudioManager.stopBgm(this);
          this.cameras.main.fadeOut(400, 0, 0, 0);
          this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            this.scene.start('MapScene');
          });
        } else {
          // 存档损坏：清除并重建菜单（回到置灰态）
          RunManager.clear();
          this.scene.restart();
        }
      }, { w: PRIMARY_BTN_W, h: PRIMARY_BTN_H, textStyle: primaryStyle });
    } else {
      UIFactory.disabledButton(this, cx, primaryY(1), PRIMARY_BTN_W, PRIMARY_BTN_H, '继续游戏', {
        icon: '✦',
        hint: '暂无存档',
        radius: 6,
        fontSize: `${FONT_SIZE.button}px`,
        hintFontSize: `${FONT_SIZE.caption}px`,
      });
    }

    UIFactory.button(this, cx, primaryY(2), '⚙', '设  置', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.showSettings();
    }, { w: PRIMARY_BTN_W, h: PRIMARY_BTN_H, textStyle: primaryStyle });

    UIFactory.button(this, cx, primaryY(3), '❖', '玩法说明', () => {
      this.startTutorial();
    }, { w: PRIMARY_BTN_W, h: PRIMARY_BTN_H, textStyle: primaryStyle });

    if (SHOW_TEST_BUTTON) {
      UIFactory.button(this, cx, height * 0.806, '▶', '测试游戏', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        GameAudioManager.stopBgm(this);
        this.cameras.main.fadeOut(400, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
          this.scene.start('TestSelectScene');
        });
      }, {
        w: 300, h: 72,
        textStyle: {
          fontSize: '32px',
          fontFamily: FONT_FAMILY,
          fontStyle: 'bold',
          color: '#e8d5a3',
          stroke: '#2a1008',
          strokeThickness: 3,
        },
      });
    }

    // 版本号：贴底但不进入底部安全区，且与测试按钮保持 ≥ 90px 间距
    this.add.text(cx, height - insets.bottom - 4, 'v0.1.0  ·  天下牌 Under The Heaven', {
      fontSize: `${FONT_SIZE.caption}px`,
      fontFamily: FONT_FAMILY,
      color: '#a88a5a',
      stroke: '#1a0a00',
      strokeThickness: 2,
    }).setOrigin(0.5, 1);

    this.createParticles(width, height);

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    this.playMenuBgm();

    this.input.keyboard!.on('keydown-M', () => this.toggleMute());
  }

  /** 当前场景是否已注册（TutorialScene / ModeSelectScene 由其他模块注册） */
  private hasScene(key: string): boolean {
    const keys = (this.scene.manager as unknown as { keys?: Record<string, unknown> }).keys;
    return Boolean(keys?.[key]);
  }

  /** 右上角「名人堂」按钮（古风图标 + 文字，点击淡出进入名人堂；位置避开圆角安全区） */
  private createHallOfFameButton(w: number, safeRight: number, safeTop: number): void {
    const bw = 230;
    const bh = 84;
    const x = w - safeRight - bw / 2 - 6;
    const y = safeTop + 60;

    const gfx = this.add.graphics();
    const draw = (hover: boolean) => {
      gfx.clear();
      gfx.fillStyle(hover ? 0x6b3820 : 0x5a3018, 0.95);
      gfx.fillRoundedRect(x - bw / 2, y - bh / 2, bw, bh, 8);
      gfx.fillStyle(hover ? 0x8a4a28 : 0x7a4a28, 0.35);
      gfx.fillRoundedRect(x - bw / 2 + 2, y - bh / 2 + 2, bw - 4, bh / 2 - 2, { tl: 7, tr: 7, bl: 0, br: 0 });
      gfx.lineStyle(hover ? 2 : 1.5, hover ? 0xe8d5a3 : 0xc8a050, 0.9);
      gfx.strokeRoundedRect(x - bw / 2, y - bh / 2, bw, bh, 8);
    };
    draw(false);

    // 图标浅色衬底（米色圆 + 金描边）：与深檀按钮底拉开对比，普通态与 hover 态均清晰可辨
    const iconHalo = this.add.graphics();
    const iconCX = x - 50;
    const drawIconHalo = (hover: boolean) => {
      iconHalo.clear();
      iconHalo.fillStyle(hover ? 0xf0d9a0 : 0xc8a050, hover ? 0.38 : 0.3);
      iconHalo.fillCircle(iconCX, y, 37);
      iconHalo.lineStyle(hover ? 2.5 : 1.5, hover ? 0xf0e0b0 : 0xe0c060, hover ? 0.95 : 0.85);
      iconHalo.strokeCircle(iconCX, y, 37);
    };
    drawIconHalo(false);

    const icon = this.add.image(iconCX, y, 'icon_hall_of_fame');
    icon.setScale(HALL_OF_FAME_ICON_DISPLAY / icon.width);

    this.add.text(x + 42, y, '名人堂', {
      fontSize: '36px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 3,
    }).setOrigin(0.5);

    const zone = this.add.zone(x, y, bw, bh).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => { draw(true); drawIconHalo(true); });
    zone.on('pointerout', () => { draw(false); drawIconHalo(false); });
    zone.on('pointerdown', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      GameAudioManager.stopBgm(this);
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.scene.start('HallOfFameScene');
      });
    });
  }

  /**
   * 开始新游戏：进入模式选择场景（ModeSelectScene）。
   * 该场景尚未注册时回退到旧的 StartSelectScene，避免开发期菜单卡死。
   */
  private gotoModeSelect(): void {
    GameAudioManager.stopBgm(this);
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start(this.hasScene('ModeSelectScene') ? 'ModeSelectScene' : 'StartSelectScene');
    });
  }

  /** 玩法说明入口：进入新手教程场景（尚未注册时不做跳转，等待集成） */
  private startTutorial(): void {
    GameAudioManager.playSfx(this, 'sfx_button');
    if (!this.hasScene('TutorialScene')) return;
    GameAudioManager.stopBgm(this);
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('TutorialScene', { returnTo: 'MenuScene' });
    });
  }

  /** 已有存档时开始新游戏前的覆盖确认弹窗 */
  private showNewRunConfirm(): void {
    if (this.newRunConfirmContainer) return;

    const { width: sw, height: sh } = this.scale;
    const panelW = 680;
    const panelH = 340;
    const px = (sw - panelW) / 2;
    const py = (sh - panelH) / 2;

    const container = this.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.newRunConfirmContainer = container;

    const overlay = UIFactory.modalOverlay(this, sw, sh, () => this.hideNewRunConfirm());
    container.add(overlay);

    const panel = UIFactory.modalPanel(this, px, py, panelW, panelH, 10);
    container.add(panel);

    container.add(this.add.text(sw / 2, py + 74, '开启新的征程？', {
      fontSize: `${FONT_SIZE.modalTitle}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#3a2010',
      stroke: '#f0e8d8',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT));

    container.add(UIFactory.wrappedText(this, sw / 2, py + 148, '已有进行中的征程，开始新游戏将覆盖存档', {
      fontSize: `${FONT_SIZE.label}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#8a4020',
      stroke: '#f5f0e2',
      strokeThickness: 2,
      align: 'center',
    }, panelW - 80).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT));

    const btnTextStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontSize: '34px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 3,
    };
    container.add(UIFactory.button(this, sw / 2 - 150, py + 258, '✓', '确认', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.hideNewRunConfirm();
      this.gotoModeSelect();
    }, { w: 240, h: 76, textStyle: btnTextStyle }).setDepth(DEPTH_OVERLAY_TEXT));
    container.add(UIFactory.button(this, sw / 2 + 150, py + 258, '✕', '取消', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.hideNewRunConfirm();
    }, { w: 240, h: 76, textStyle: btnTextStyle }).setDepth(DEPTH_OVERLAY_TEXT));
  }

  private hideNewRunConfirm(): void {
    this.newRunConfirmContainer?.destroy();
    this.newRunConfirmContainer = null;
  }

  private createParticles(w: number, h: number): void {
    const colors = [0xd4a843, 0xe8c870, 0xf0d878, 0xc8a040, 0xb89030];
    const count = 16;

    for (let i = 0; i < count; i++) {
      const dot = this.add.graphics();
      dot.setDepth(-1);

      const color = colors[Math.floor(Math.random() * colors.length)] ?? 0xd4a843;
      const size = 2 + Math.random() * 4;
      dot.fillStyle(color, 0.5 + Math.random() * 0.5);
      dot.fillCircle(0, 0, size);

      dot.x = Math.random() * w;
      dot.y = 40 + Math.random() * (h - 80);
      dot.setAlpha(0);

      this.particles.push(dot);

      this.time.delayedCall(i * 400, () => {
        this.floatParticle(dot, w, h);
      });
    }
  }

  private floatParticle(dot: Phaser.GameObjects.Graphics, w: number, h: number): void {
    const riseDuration = 4000 + Math.random() * 6000;
    const driftX = dot.x + (Math.random() - 0.5) * 120;
    const driftY = dot.y - 80 - Math.random() * 200;

    this.tweens.add({
      targets: dot,
      x: driftX,
      y: driftY,
      alpha: { from: 0, to: 0.6 },
      duration: riseDuration * 0.35,
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: dot,
          alpha: { from: 0.6, to: 0 },
          duration: riseDuration * 0.65,
          ease: 'Sine.easeIn',
          onComplete: () => {
            dot.x = Math.random() * w;
            dot.y = Math.random() * h;
            dot.setAlpha(0);
            this.floatParticle(dot, w, h);
          },
        });
      },
    });
  }

  private playMenuBgm(): void {
    const settings = loadAudioSettings();
    this.bgmVolume = settings.bgmVolume;
    this.sfxVolume = settings.sfxVolume;
    this.voiceVolume = settings.voiceVolume;
    GameAudioManager.playBgm(this, 'bgm_menu', { loop: true });
  }

  private toggleMute(): void {
    this.sound.mute = !this.sound.mute;
    this.showMuteIndicator();
  }

  private showMuteIndicator(): void {
    const { width } = this.scale;
    const insets = getSafeInsets();
    if (!this.muteIndicator) {
      this.muteIndicator = this.add.text(width - insets.right, insets.top, '', {
        fontSize: '36px',
      }).setOrigin(1, 0).setAlpha(0).setDepth(100);
    }
    this.muteIndicator.setPosition(width - insets.right, insets.top);
    this.muteIndicator.setText(this.sound.mute ? '🔇' : '🔊');
    this.tweens.killTweensOf(this.muteIndicator);
    this.muteIndicator.setAlpha(0);
    this.tweens.add({
      targets: this.muteIndicator,
      alpha: 1,
      duration: 300,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.tweens.add({
          targets: this.muteIndicator,
          alpha: 0,
          delay: 2000,
          duration: 500,
          ease: 'Sine.easeOut',
        });
      },
    });
  }

  /**
   * 主菜单设置面板：音量（背景音乐 / 游戏音效 / 配音）+ 动画速度 4 档（1× / 1.5× / 2× / 3×）。
   * 动画速度与战斗内 ModalManager 读写同一份 GameSettings（localStorage uth_game_settings）。
   */
  private showSettings(): void {
    if (this.settingsOpen) return;
    this.settingsOpen = true;

    const { width: sw, height: sh } = this.scale;
    const panelW = SETTINGS_PANEL_W;
    const panelH = SETTINGS_PANEL_H;
    const px = (sw - panelW) / 2;
    const py = Math.max(36, (sh - panelH) / 2);

    const container = this.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.settingsContainer = container;

    const overlay = UIFactory.modalOverlay(this, sw, sh, () => this.hideSettings());
    container.add(overlay);

    // 面板底色（深檀）+ 双线金边；面板本身拦截点击，避免穿透关闭
    const panel = this.add.graphics();
    panel.fillStyle(0x1a0f05, 0.97);
    panel.fillRoundedRect(px, py, panelW, panelH, 12);
    panel.lineStyle(2, 0xb89040, 0.85);
    panel.strokeRoundedRect(px, py, panelW, panelH, 12);
    panel.lineStyle(1, 0x5a4030, 0.35);
    panel.strokeRoundedRect(px + 5, py + 5, panelW - 10, panelH - 10, 8);
    panel.setInteractive(new Phaser.Geom.Rectangle(px, py, panelW, panelH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    // 标题（中心 y = py+48，约占 18..78）
    const title = this.add.text(px + panelW / 2, py + 48, '设  置', {
      fontSize: `${FONT_SIZE.modalTitle}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#3a2010',
      strokeThickness: 3,
    }).setOrigin(0.5);
    container.add(title);

    const dividerT = this.add.graphics();
    dividerT.lineStyle(1, 0xb89040, 0.5);
    dividerT.lineBetween(px + panelW / 2 - 120, py + 84, px + panelW / 2 + 120, py + 84);
    container.add(dividerT);

    // 关闭按钮：72×72 透明热区 + 38px ✕
    const closeX = px + panelW - 52;
    const closeY = py + 50;
    const closeBtn = this.add.text(closeX, closeY, '✕', {
      fontSize: '38px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#b89a60',
    }).setOrigin(0.5);
    const closeZone = this.add.zone(closeX, closeY, 72, 72).setInteractive({ cursor: 'pointer' });
    closeBtn.setInteractive({ cursor: 'pointer' });
    const closeSettings = () => this.hideSettings();
    closeZone.on('pointerdown', closeSettings);
    closeBtn.on('pointerdown', closeSettings);
    closeBtn.on('pointerover', () => closeBtn.setColor('#e8d5a3'));
    closeBtn.on('pointerout', () => closeBtn.setColor('#b89a60'));
    container.add([closeBtn, closeZone]);

    // ── 音量滑块（3 行，行距 78；70px 轨道 + 64px 拖拽热区，区间互不重叠） ──
    const trackW = panelW - 160;
    const sliderX = px + 80;
    this.createSlider(container, sliderX, py + 132, trackW, '背景音乐', this.bgmVolume, (v) => {
      this.bgmVolume = v;
      GameAudioManager.setBgmVolume(v);
    });
    this.createSlider(container, sliderX, py + 212, trackW, '游戏音效', this.sfxVolume, (v) => {
      this.sfxVolume = v;
      GameAudioManager.setSfxVolume(v);
    });
    this.createSlider(container, sliderX, py + 292, trackW, '配音音量', this.voiceVolume, (v) => {
      this.voiceVolume = v;
      GameAudioManager.setVoiceVolume(v);
      VoiceManager.reloadSettings();
    });

    const dividerM = this.add.graphics();
    dividerM.lineStyle(1, 0xb89040, 0.4);
    dividerM.lineBetween(px + 60, py + 352, px + panelW - 60, py + 352);
    container.add(dividerM);

    // ── 动画速度：4 档单选按钮（当前档位金色高亮） ──
    const speedLabel = this.add.text(sliderX, py + 392, '动画速度', {
      fontSize: `${FONT_SIZE.body}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    container.add(speedLabel);

    this.createAnimationSpeedOptions(container, sliderX, py + 462, trackW);

    const hint = this.add.text(px + panelW / 2, py + 542, '设置自动保存', {
      fontSize: `${FONT_SIZE.bodySmall}px`,
      fontFamily: FONT_FAMILY,
      color: '#b89a60',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);
    container.add(hint);

    container.setAlpha(0);
    this.tweens.add({
      targets: container,
      alpha: 1,
      duration: 200,
      ease: 'Sine.easeOut',
    });
  }

  /** 动画速度 4 档选择器：读写共享 GameSettings，点击后立即应用到当前场景 */
  private createAnimationSpeedOptions(
    container: Phaser.GameObjects.Container,
    startX: number,
    centerY: number,
    totalW: number,
  ): void {
    const gap = 16;
    const btnW = (totalW - gap * (ANIMATION_SPEED_OPTIONS.length - 1)) / ANIMATION_SPEED_OPTIONS.length;
    const btnH = 72;

    const buttons: Array<{ speed: AnimationSpeed; redraw: () => void }> = [];

    ANIMATION_SPEED_OPTIONS.forEach((speed, i) => {
      const x = startX + btnW / 2 + i * (btnW + gap);
      const y = centerY;

      const bg = this.add.graphics();
      const text = this.add.text(x, y, formatAnimationSpeed(speed), {
        fontSize: '32px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
        stroke: '#2a1008',
        strokeThickness: 3,
      }).setOrigin(0.5);

      let hovered = false;
      const redraw = () => {
        const selected = getAnimationSpeed() === speed;
        bg.clear();
        if (selected) {
          bg.fillStyle(0xc8a050, 1);
          bg.fillRoundedRect(x - btnW / 2, y - btnH / 2, btnW, btnH, 10);
          bg.lineStyle(3, 0xffe9b0, 1);
          bg.strokeRoundedRect(x - btnW / 2, y - btnH / 2, btnW, btnH, 10);
          text.setColor('#2a1008');
          text.setStroke('#f5ead0', 2);
        } else {
          bg.fillStyle(hovered ? 0x3a2410 : 0x2a1a0f, 0.96);
          bg.fillRoundedRect(x - btnW / 2, y - btnH / 2, btnW, btnH, 10);
          bg.lineStyle(hovered ? 2.5 : 2, hovered ? 0xe8d5a3 : 0xc8a050, 0.9);
          bg.strokeRoundedRect(x - btnW / 2, y - btnH / 2, btnW, btnH, 10);
          text.setColor('#ffe9b0');
          text.setStroke('#2a1008', 3);
        }
      };
      redraw();

      const zone = this.add.zone(x, y, btnW, btnH).setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => { hovered = true; redraw(); });
      zone.on('pointerout', () => { hovered = false; redraw(); });
      zone.on('pointerdown', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        setAnimationSpeed(speed);
        applyAnimationSpeed(this);
        buttons.forEach(b => b.redraw());
      });

      buttons.push({ speed, redraw });
      container.add([bg, text, zone]);
    });
  }

  private hideSettings(): void {
    if (!this.settingsOpen || !this.settingsContainer) return;

    saveAudioSettings({ bgmVolume: this.bgmVolume, sfxVolume: this.sfxVolume, voiceVolume: this.voiceVolume });
    VoiceManager.reloadSettings();

    const container = this.settingsContainer;
    this.tweens.add({
      targets: container,
      alpha: 0,
      duration: 150,
      ease: 'Sine.easeIn',
      onComplete: () => {
        container.destroy();
        this.settingsContainer = null;
        this.settingsOpen = false;
      },
    });
  }

  private createSlider(
    container: Phaser.GameObjects.Container,
    lx: number, ty: number, trackW: number,
    label: string, initialValue: number,
    onChange: (value: number) => void,
  ): void {
    const labelText = this.add.text(lx, ty - 18, label, {
      fontSize: `${FONT_SIZE.label}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    container.add(labelText);

    const valueText = this.add.text(lx + trackW, ty - 18, `${Math.round(initialValue * 100)}%`, {
      fontSize: `${FONT_SIZE.bodySmall}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
    }).setOrigin(1, 0.5);
    container.add(valueText);

    const track = this.add.graphics();
    track.fillStyle(0x1a0a00, 0.7);
    track.fillRoundedRect(lx, ty + 6, trackW, 12, 6);
    track.lineStyle(1, 0x5a4030, 0.5);
    track.strokeRoundedRect(lx, ty + 6, trackW, 12, 6);
    container.add(track);

    const fill = this.add.graphics();
    container.add(fill);

    const handleR = 13;
    const handle = this.add.graphics();
    container.add(handle);

    // 拖拽热区高 64px（≥ 66px 触控基线），相邻行中心距 78px → 热区不重叠
    const handleZone = this.add.zone(lx + trackW / 2, ty + 12, trackW + handleR * 4, 64)
      .setInteractive({ cursor: 'pointer' });
    container.add(handleZone);

    const updateSlider = (v: number) => {
      const clamped = Phaser.Math.Clamp(v, 0, 1);
      const hx = lx + trackW * clamped;

      fill.clear();
      const fw = trackW * clamped;
      if (fw > 2) {
        fill.fillStyle(0xc8a050, 0.6);
        fill.fillRoundedRect(lx + 1, ty + 7, fw - 2, 10, 4);
      }

      handle.clear();
      handle.fillStyle(0xe8d5a3, 1);
      handle.fillCircle(hx, ty + 12, handleR);
      handle.lineStyle(2, 0x3a2010, 0.5);
      handle.strokeCircle(hx, ty + 12, handleR);

      valueText.setText(`${Math.round(clamped * 100)}%`);
      onChange(clamped);
    };

    updateSlider(initialValue);

    let dragging = false;
    const endDrag = () => {
      dragging = false;
      this.input.off('pointerup', endDrag);
    };

    handleZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      dragging = true;
      // 仅在拖拽期间监听全局 pointerup，结束后立即解绑，避免反复打开设置累积监听器
      this.input.off('pointerup', endDrag);
      this.input.on('pointerup', endDrag);
      const v = (pointer.x - lx) / trackW;
      updateSlider(v);
    });

    handleZone.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!dragging) return;
      const v = (pointer.x - lx) / trackW;
      updateSlider(v);
    });

    handleZone.on('pointerup', () => {
      endDrag();
    });
  }
}
