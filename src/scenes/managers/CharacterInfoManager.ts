import Phaser from 'phaser';
import type { BattleState } from '../../models/BattleTypes';
import type { PlayerCharacterId, CharacterAbility } from '../../models/Character';
import { PLAYER_CHARACTERS, ENEMY_CHARACTERS } from '../../models/Character';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { FONT_FAMILY, DEPTH_OVERLAY, DEPTH_OVERLAY_TEXT } from '../../constants/Layout';
import { getSafeInsets } from '../../utils/SafeArea';

/** 技能列表名称/描述颜色常量 */
const SKILL_COLOR_NORMAL: { name: string; desc: string } = { name: '#7a4e1a', desc: '#4a3a22' };
const SKILL_COLOR_SPECIAL_LOCKED: { name: string; desc: string } = { name: '#b8860b', desc: '#7a5a2a' };
const SKILL_COLOR_LOST: { name: string; desc: string } = { name: '#8a8a8a', desc: '#9a9a9a' };

/** 角色说明浮窗外框与字号（正文 28px，技能名 30px，姓名 36px） */
const TOOLTIP_W = 480;
const TOOLTIP_PAD_X = 26;
const TOOLTIP_TITLE_H = 64;
const SKILL_NAME_LINE_H = 42;
const DESC_FONT_SIZE = '28px';
const DESC_LINE_H = 38;

/**
 * CharacterBarManager 的辅助管理器：负责角色槽点击后的角色信息 tooltip
 * 以及敌方头像点击后的敌方信息窗口。
 *
 * 这两部分与角色条主职责（槽位渲染/拖拽/光效）相对独立，
 * 共享一个 wrapText 工具，但状态（容器引用）由本类自持。
 */
export interface CharacterInfoHost {
  readonly scale: Phaser.Scale.ScaleManager;
  readonly add: Phaser.GameObjects.GameObjectFactory;
  readonly tweens: Phaser.Tweens.TweenManager;
  battle: BattleState;
  playerCharacterIds: PlayerCharacterId[];
  characterSlotContainers: Phaser.GameObjects.Container[];
  characterBarContainer: Phaser.GameObjects.Container | null;
  enemyAvatarImage: Phaser.GameObjects.Image;
}

export class CharacterInfoManager {
  private host: CharacterInfoHost & Phaser.Scene;

  characterTooltip: Phaser.GameObjects.Container | null = null;
  enemyInfoWindow: Phaser.GameObjects.Container | null = null;

  constructor(host: CharacterInfoHost & Phaser.Scene) {
    this.host = host;
  }

  destroy(): void {
    this.characterTooltip?.destroy();
    this.characterTooltip = null;
    this.enemyInfoWindow?.destroy();
    this.enemyInfoWindow = null;
  }

  /** 计算技能列表的换行与浮窗高度（绘制与定位共用，保证内容不溢出面板） */
  private layoutAbilities(abilities: CharacterAbility[]): { descLinesList: string[][]; tooltipH: number } {
    const descLinesList: string[][] = [];
    let contentH = 0;
    for (const ability of abilities) {
      const lines = this.wrapText(ability.description, TOOLTIP_W - TOOLTIP_PAD_X * 2, DESC_FONT_SIZE);
      descLinesList.push(lines);
      contentH += SKILL_NAME_LINE_H + lines.length * DESC_LINE_H + 14;
    }
    return { descLinesList, tooltipH: TOOLTIP_TITLE_H + contentH + 12 };
  }

  /** 绘制浮窗骨架（遮罩 + 面板 + 标题 + 关闭按钮），返回面板左上角坐标与内容起始 y */
  private createTooltipShell(
    container: Phaser.GameObjects.Container,
    title: string,
    tooltipX: number,
    tooltipY: number,
    tooltipH: number,
    onClose: () => void,
  ): { left: number; top: number; contentTop: number } {
    const h = this.host;
    const { width: sw, height: sh } = h.scale;
    const left = tooltipX - TOOLTIP_W / 2;
    const top = tooltipY;

    const overlay = h.add.graphics();
    overlay.fillStyle(0x000000, 0.35);
    overlay.fillRect(0, 0, sw, sh);
    overlay.setInteractive(new Phaser.Geom.Rectangle(0, 0, sw, sh), Phaser.Geom.Rectangle.Contains);
    overlay.on('pointerdown', onClose);
    container.add(overlay);

    const panel = h.add.graphics();
    panel.fillStyle(0xf5f0e5, 0.97);
    panel.fillRoundedRect(left, top, TOOLTIP_W, tooltipH, 10);
    panel.lineStyle(2, 0x8a6830, 0.8);
    panel.strokeRoundedRect(left, top, TOOLTIP_W, tooltipH, 10);
    panel.setInteractive(new Phaser.Geom.Rectangle(left, top, TOOLTIP_W, tooltipH), Phaser.Geom.Rectangle.Contains);
    container.add(panel);

    const nameText = h.add.text(tooltipX, top + 32, title, {
      fontSize: '36px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#2a1008',
      stroke: '#f0e8d8',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    container.add(nameText);

    const divider = h.add.graphics();
    divider.lineStyle(1, 0xd0c4a8, 0.5);
    divider.lineBetween(left + 20, top + 58, left + TOOLTIP_W - 84, top + 58);
    container.add(divider);

    // 关闭按钮：72×72 热区，✕ 34px，位于面板右上角内缩 44px
    const closeX = left + TOOLTIP_W - 44;
    const closeY = top + 40;
    const closeText = h.add.text(closeX, closeY, '✕', {
      fontSize: '34px',
      fontFamily: FONT_FAMILY,
      color: '#7a5a3a',
    }).setOrigin(0.5).setDepth(DEPTH_OVERLAY_TEXT);
    const closeZone = h.add.zone(closeX, closeY, 72, 72)
      .setInteractive({ cursor: 'pointer' }).setDepth(DEPTH_OVERLAY_TEXT);
    closeZone.on('pointerover', () => closeText.setColor('#2a1008'));
    closeZone.on('pointerout', () => closeText.setColor('#7a5a3a'));
    closeZone.on('pointerdown', () => {
      GameAudioManager.playSfx(h, 'sfx_button');
      onClose();
    });
    container.add([closeText, closeZone]);

    return { left, top, contentTop: top + TOOLTIP_TITLE_H + 4 };
  }

  private drawAbilities(
    container: Phaser.GameObjects.Container,
    visibleAbilities: CharacterAbility[],
    descLinesList: string[][],
    contentTop: number,
    left: number,
    colorsFor: (ability: CharacterAbility) => { name: string; desc: string },
  ): void {
    const h = this.host;
    let abilityY = contentTop;
    let lineIdx = 0;
    for (const ability of visibleAbilities) {
      const colors = colorsFor(ability);
      const skillName = h.add.text(left + TOOLTIP_PAD_X, abilityY, `【${ability.name}】`, {
        fontSize: '30px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: colors.name,
        stroke: '#f5f0e2',
        strokeThickness: 1,
      }).setDepth(DEPTH_OVERLAY_TEXT);
      container.add(skillName);

      const descLines = descLinesList[lineIdx]!;
      for (const line of descLines) {
        abilityY += DESC_LINE_H;
        const descText = h.add.text(left + TOOLTIP_PAD_X + 6, abilityY, line, {
          fontSize: DESC_FONT_SIZE,
          fontFamily: FONT_FAMILY,
          color: colors.desc,
          stroke: '#f5f0e2',
          strokeThickness: 1,
        }).setDepth(DEPTH_OVERLAY_TEXT);
        container.add(descText);
      }
      abilityY += 14 + (SKILL_NAME_LINE_H - DESC_LINE_H);
      lineIdx++;
    }
  }

  showCharacterTooltip(index: number): void {
    this.closeCharacterTooltip();

    const h = this.host;
    const charId = h.playerCharacterIds[index];
    if (!charId) return;

    const char = PLAYER_CHARACTERS[charId];
    const slotContainer = h.characterSlotContainers[index]!;
    const barX = h.characterBarContainer ? h.characterBarContainer.x : 0;
    const barY = h.characterBarContainer ? h.characterBarContainer.y : 0;
    const sx = slotContainer.x + barX;
    const slotY = slotContainer.y + barY;
    const slotSize = 120;

    const visibleAbilities = char.abilities.filter(a => !a.hidden);
    const { descLinesList, tooltipH } = this.layoutAbilities(visibleAbilities);

    const { width: sw, height: sh } = h.scale;
    const insets = getSafeInsets();
    const minX = Math.max(64, insets.left);
    const maxX = sw - Math.max(64, insets.right);
    const minY = Math.max(36, insets.top);
    const maxY = sh - Math.max(36, insets.bottom);

    // 优先放在槽位上方；上方放不下则翻到下方；最后夹紧在安全区内（不溢出画布）
    let tooltipX = sx;
    let tooltipY = slotY - slotSize / 2 - tooltipH - 16;
    if (tooltipY < minY) tooltipY = slotY + slotSize / 2 + 16;
    tooltipY = Phaser.Math.Clamp(tooltipY, minY, Math.max(minY, maxY - tooltipH));
    tooltipX = Phaser.Math.Clamp(tooltipX, minX + TOOLTIP_W / 2, Math.max(minX + TOOLTIP_W / 2, maxX - TOOLTIP_W / 2));

    const container = h.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.characterTooltip = container;

    const { left, contentTop } = this.createTooltipShell(
      container, char.name, tooltipX, tooltipY, tooltipH, () => this.closeCharacterTooltip(),
    );
    this.drawAbilities(container, visibleAbilities, descLinesList, contentTop, left, ability => this.skillDisplayColors(ability));

    container.setAlpha(0);
    h.tweens.add({
      targets: container,
      alpha: 1,
      duration: 150,
      ease: 'Sine.easeOut',
    });
  }

  closeCharacterTooltip(): void {
    const h = this.host;
    if (!this.characterTooltip) return;
    h.tweens.add({
      targets: this.characterTooltip,
      alpha: 0,
      duration: 100,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.characterTooltip?.destroy();
        this.characterTooltip = null;
      },
    });
  }

  showEnemyInfoWindow(): void {
    this.closeEnemyInfoWindow();

    const h = this.host;
    const enemyCharId = h.battle.enemyCharacterId;
    if (!enemyCharId) return;

    const enemy = ENEMY_CHARACTERS[enemyCharId];
    if (!enemy) return;

    const visibleAbilities = enemy.abilities.filter(a => !a.hidden);
    const { descLinesList, tooltipH } = this.layoutAbilities(visibleAbilities);

    const avatarY = h.enemyAvatarImage.y;
    const avatarX = h.enemyAvatarImage.x;
    const avatarSize = 80;
    const { width: sw, height: sh } = h.scale;
    const insets = getSafeInsets();
    const minX = Math.max(64, insets.left);
    const maxX = sw - Math.max(64, insets.right);
    const minY = Math.max(36, insets.top);
    const maxY = sh - Math.max(36, insets.bottom);

    let tooltipX = avatarX;
    let tooltipY = avatarY + avatarSize / 2 + 14;
    if (tooltipY + tooltipH > maxY) tooltipY = avatarY - avatarSize / 2 - tooltipH - 14;
    tooltipY = Phaser.Math.Clamp(tooltipY, minY, Math.max(minY, maxY - tooltipH));
    tooltipX = Phaser.Math.Clamp(tooltipX, minX + TOOLTIP_W / 2, Math.max(minX + TOOLTIP_W / 2, maxX - TOOLTIP_W / 2));

    const container = h.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.enemyInfoWindow = container;

    const { left, contentTop } = this.createTooltipShell(
      container, enemy.name, tooltipX, tooltipY, tooltipH, () => this.closeEnemyInfoWindow(),
    );
    this.drawAbilities(container, visibleAbilities, descLinesList, contentTop, left, () => SKILL_COLOR_NORMAL);

    container.setAlpha(0);
    h.tweens.add({
      targets: container,
      alpha: 1,
      duration: 150,
      ease: 'Sine.easeOut',
    });
  }

  closeEnemyInfoWindow(): void {
    const h = this.host;
    if (!this.enemyInfoWindow) return;
    h.tweens.add({
      targets: this.enemyInfoWindow,
      alpha: 0,
      duration: 100,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.enemyInfoWindow?.destroy();
        this.enemyInfoWindow = null;
      },
    });
  }

  /**
   * 技能条目显示颜色：
   * - 普通技能 → 棕色（正常）
   * - 特殊技能未获得（如周处未获得「励心」）→ 特殊色（金色）
   * - 失去的技能（如周处失去「除害」）→ 灰色
   */
  private skillDisplayColors(ability: CharacterAbility): { name: string; desc: string } {
    const flags = this.host.battle.player.skillFlags ?? {};
    if (ability.skillId === 'zhouchu_chuhai') {
      // 周处已转换（获得励心）即失去除害
      return flags.zhouchu_has_lixin ? SKILL_COLOR_LOST : SKILL_COLOR_NORMAL;
    }
    if (ability.skillId === 'zhouchu_lixin') {
      // 特殊技能：获得后变正常色，未获得显示特殊色
      return flags.zhouchu_has_lixin ? SKILL_COLOR_NORMAL : SKILL_COLOR_SPECIAL_LOCKED;
    }
    return SKILL_COLOR_NORMAL;
  }

  private wrapText(text: string, maxWidth: number, fontSize: string): string[] {
    const h = this.host;
    const lines: string[] = [];
    let currentLine = '';

    const measureText = h.add.text(0, 0, '', { fontSize, fontFamily: FONT_FAMILY });

    for (const ch of text) {
      const testLine = currentLine + ch;
      measureText.setText(testLine);
      if (measureText.width > maxWidth && currentLine.length > 0) {
        lines.push(currentLine);
        currentLine = ch;
      } else {
        currentLine = testLine;
      }
    }

    measureText.destroy();
    if (currentLine.length > 0) lines.push(currentLine);
    return lines;
  }
}
