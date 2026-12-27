import type Phaser from 'phaser';
import type { BattleState } from '../../models/BattleTypes';
import { GameAudioManager } from '../../utils/GameAudioManager';
import type { CharacterInfoManager } from './CharacterInfoManager';
import {
  FONT_FAMILY,
  AVATAR_SOURCE_SIZE,
  DEPTH_UI,
  computeBattleInfoBarLayout,
} from '../../constants/Layout';
import { getSafeInsets } from '../../utils/SafeArea';
import { FONT_SIZE } from '../../utils/typography';

export interface InfoBarHost {
  readonly scale: Phaser.Scale.ScaleManager;
  readonly add: Phaser.GameObjects.GameObjectFactory;
  battle: BattleState;

  enemyNameText: Phaser.GameObjects.Text;
  enemyAvatarImage: Phaser.GameObjects.Image;
  enemyAvatarBorder: Phaser.GameObjects.Graphics;
  enemyVitalityBar: Phaser.GameObjects.Graphics;
  enemyVitalityText: Phaser.GameObjects.Text;
  enemyDeckText: Phaser.GameObjects.Text;
  playerNameText: Phaser.GameObjects.Text;
  playerVitalityBar: Phaser.GameObjects.Graphics;
  playerVitalityText: Phaser.GameObjects.Text;
  playerDeckText: Phaser.GameObjects.Text;
}

export class InfoBarManager {
  private host: InfoBarHost;
  private scene: Phaser.Scene;
  private characterInfo: CharacterInfoManager;

  constructor(host: InfoBarHost & Phaser.Scene, characterInfo: CharacterInfoManager) {
    this.host = host;
    this.scene = host;
    this.characterInfo = characterInfo;
  }

  /**
   * 信息栏 + 头像布局：统一由 `computeBattleInfoBarLayout(w, h, safeLeft)` 计算。
   * 头像左边界 = max(64, env(safe-area-inset-left) 换算值)，避免手机曲面屏裁切（issue #3）；
   * 血条/名字/牌堆与 HealthBarManager 共用同一份坐标，防止错位。
   */
  createInfoBars(w: number, h: number): void {
    const layout = computeBattleInfoBarLayout(w, h, getSafeInsets().left);
    const {
      enemyBarX, enemyBarTop, barW, barH,
      avatarX, avatarY, avatarSize, avatarDisplaySize,
    } = layout;

    // ── 敌方名字（金色，无背景框；中心 y = 26，底边不压血条） ──
    this.host.enemyNameText = this.host.add.text(layout.enemyNameX, layout.enemyNameY, '山贼头目', {
      fontSize: `${FONT_SIZE.body}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffd98a',
      stroke: '#000000',
      strokeThickness: 4,
    }).setOrigin(0, 0.5).setShadow(0, 2, '#1a0800', 5, true, true).setDepth(DEPTH_UI);

    // ── 敌方头像（80×80 金框，左边严格落在安全边距内；文字 y 带 6..86） ──
    this.host.enemyAvatarBorder = this.host.add.graphics();
    this.host.enemyAvatarBorder.setDepth(DEPTH_UI);
    this.host.enemyAvatarBorder.fillStyle(0x2a1a0f, 0.85);
    this.host.enemyAvatarBorder.fillRoundedRect(avatarX - avatarSize / 2, avatarY - avatarSize / 2, avatarSize, avatarSize, 6);
    this.host.enemyAvatarBorder.lineStyle(2, 0xb89040, 0.7);
    this.host.enemyAvatarBorder.strokeRoundedRect(avatarX - avatarSize / 2, avatarY - avatarSize / 2, avatarSize, avatarSize, 6);
    this.host.enemyAvatarBorder.setVisible(false);

    this.host.enemyAvatarImage = this.host.add.image(avatarX, avatarY, 'char_huangjinjun')
      .setScale(avatarDisplaySize / AVATAR_SOURCE_SIZE)
      .setDepth(DEPTH_UI)
      .setVisible(false);

    // 透明热区 ≥ 72px（实际 92×92），给手指更大的点击容错
    const avatarZone = this.host.add.zone(avatarX, avatarY, avatarSize + 12, avatarSize + 12)
      .setInteractive({ cursor: 'pointer' })
      .setDepth(DEPTH_UI + 1);
    avatarZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.characterInfo.showEnemyInfoWindow();
    });

    // ── 敌方血条底框 ──
    const enemyBg = this.host.add.graphics();
    enemyBg.setDepth(DEPTH_UI);
    enemyBg.fillStyle(0xf0ebe0, 0.85);
    enemyBg.fillRoundedRect(enemyBarX - 2, enemyBarTop - 2, barW + 4, barH + 4, 6);
    enemyBg.lineStyle(1, 0x9a8a6a, 0.6);
    enemyBg.strokeRoundedRect(enemyBarX - 2, enemyBarTop - 2, barW + 4, barH + 4, 6);

    this.host.enemyVitalityBar = this.host.add.graphics();
    this.host.enemyVitalityBar.setDepth(DEPTH_UI);
    this.host.enemyVitalityText = this.host.add.text(enemyBarX + barW / 2, layout.enemyVitalityTextY, '', {
      fontSize: `${FONT_SIZE.caption}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#f0ebe0',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_UI);

    // ── 玩家信息栏（中下方，与敌方信息栏左对齐） ──
    this.host.playerNameText = this.host.add.text(layout.playerNameX, layout.playerNameY, '玩家', {
      fontSize: `${FONT_SIZE.body}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#4a2a10',
      stroke: '#f0ebe0',
      strokeThickness: 3,
    }).setOrigin(0, 0).setDepth(DEPTH_UI);

    const playerBg = this.host.add.graphics();
    playerBg.setDepth(DEPTH_UI);
    playerBg.fillStyle(0xf0ebe0, 0.85);
    playerBg.fillRoundedRect(enemyBarX - 2, layout.playerBarTop - 2, barW + 4, barH + 4, 6);
    playerBg.lineStyle(1, 0x9a8a6a, 0.6);
    playerBg.strokeRoundedRect(enemyBarX - 2, layout.playerBarTop - 2, barW + 4, barH + 4, 6);

    this.host.playerVitalityBar = this.host.add.graphics();
    this.host.playerVitalityBar.setDepth(DEPTH_UI);
    this.host.playerVitalityText = this.host.add.text(enemyBarX + barW / 2, layout.playerVitalityTextY, '', {
      fontSize: `${FONT_SIZE.caption}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#f0ebe0',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_UI);

    this.host.enemyDeckText = this.host.add.text(layout.enemyDeckTextX, layout.enemyDeckTextY, '', {
      fontSize: `${FONT_SIZE.caption}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#3a2a10',
      stroke: '#f0ebe0',
      strokeThickness: 3,
    }).setOrigin(1, 0.5).setDepth(DEPTH_UI);

    this.host.playerDeckText = this.host.add.text(layout.playerDeckTextX, layout.playerDeckTextY, '', {
      fontSize: `${FONT_SIZE.caption}px`,
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#3a2a10',
      stroke: '#f0ebe0',
      strokeThickness: 3,
    }).setOrigin(1, 0.5).setDepth(DEPTH_UI);
  }
}
