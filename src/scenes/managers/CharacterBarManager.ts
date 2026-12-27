import Phaser from 'phaser';
import type { BattleState } from '../../models/BattleTypes';
import type { PlayerCharacterId } from '../../models/Character';
import { PLAYER_CHARACTERS } from '../../models/Character';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { waitForTween } from '../../utils/AnimationUtils';
import { addFilterMaskIfSupported } from '../../utils/filterMask';
import { getSafeInsets } from '../../utils/SafeArea';
import type { CharacterSlotManager } from '../../skills';
import type { CharacterInfoManager } from './CharacterInfoManager';
import {
  FONT_FAMILY, AVATAR_SOURCE_SIZE,
  SLOT_SIZE, SLOT_GAP, SLOT_STRIDE,
  VISIBLE_BAR_WIDTH, FADE_WIDTH,
  DEPTH_UI, DEPTH_DAMAGE,
} from '../../constants/Layout';
import {
  computeBubbleGeometry,
  wrapDialogText,
  DIALOG_BUBBLE_DEFAULTS,
} from '../../utils/bubbleLayout';

export interface CharacterBarHost {
  readonly scale: Phaser.Scale.ScaleManager;
  readonly add: Phaser.GameObjects.GameObjectFactory;
  readonly tweens: Phaser.Tweens.TweenManager;
  readonly time: Phaser.Time.Clock;
  readonly input: Phaser.Input.InputPlugin;

  battle: BattleState;
  playerCharacterIds: PlayerCharacterId[];

  characterSlotContainers: Phaser.GameObjects.Container[];
  characterSlotTexts: Phaser.GameObjects.Text[];
  /** 槽位左上角标记区（圆形 + 数字），无标记技能的角色为 null */
  characterMarkerCircles: (Phaser.GameObjects.Graphics | null)[];
  characterMarkerTexts: (Phaser.GameObjects.Text | null)[];

  characterBarContainer: Phaser.GameObjects.Container | null;
  characterBarMaskShape: Phaser.GameObjects.Graphics | null;
  characterBarScrollX: number;
  characterBarMaxScroll: number;
  characterBarDragging: boolean;
  barDragStartPointerX: number;
  barDragStartScrollX: number;
  barDragPending: boolean;
  barDragMoved: boolean;

  skillTriggeredCharacters: Set<PlayerCharacterId>;
  characterSlotGlows: {
    innerGlow: Phaser.GameObjects.Graphics;
    midGlow: Phaser.GameObjects.Graphics;
    outerGlow: Phaser.GameObjects.Graphics;
    sweepGfx: Phaser.GameObjects.Graphics;
  }[];
  characterSlotGlowTweens: Map<number, Phaser.Tweens.Tween[]>;

  enemyAvatarImage: Phaser.GameObjects.Image;
}

export class CharacterBarManager implements CharacterSlotManager {
  private host: CharacterBarHost & Phaser.Scene;
  private characterInfo: CharacterInfoManager;

  constructor(host: CharacterBarHost & Phaser.Scene, characterInfo: CharacterInfoManager) {
    this.host = host;
    this.characterInfo = characterInfo;
  }

  createCharacterSlots(_w: number, _h: number): void {
    const slotCount = Math.max(1, this.host.playerCharacterIds.length);
    const origin = this.getCharacterBarOrigin();

    const maskShape = this.host.add.graphics();
    maskShape.fillGradientStyle(0xffffff, 0xffffff, 0xffffff, 0xffffff, 0, 1, 0, 1);
    maskShape.fillRect(origin.x, origin.y - SLOT_SIZE, FADE_WIDTH, SLOT_SIZE * 3);
    maskShape.fillStyle(0xffffff, 1);
    maskShape.fillRect(origin.x + FADE_WIDTH, origin.y - SLOT_SIZE, VISIBLE_BAR_WIDTH - 2 * FADE_WIDTH, SLOT_SIZE * 3);
    maskShape.fillGradientStyle(0xffffff, 0xffffff, 0xffffff, 0xffffff, 1, 0, 1, 0);
    maskShape.fillRect(origin.x + VISIBLE_BAR_WIDTH - FADE_WIDTH, origin.y - SLOT_SIZE, FADE_WIDTH, SLOT_SIZE * 3);
    maskShape.setDepth(-10000);
    this.host.characterBarMaskShape = maskShape;

    const barContainer = this.host.add.container(origin.x, origin.y).setDepth(DEPTH_UI);
    barContainer.enableFilters();
    // 安全降级：Canvas 渲染器没有 filters/internal.addMask 时不加遮罩（不抛错），场景继续创建
    addFilterMaskIfSupported(barContainer, maskShape);
    this.host.characterBarContainer = barContainer;

    for (let i = 0; i < slotCount; i++) {
      const pos = this.getSlotPosition(i);
      const container = this.host.add.container(pos.x, pos.y);
      this.host.characterSlotContainers.push(container);

      const glowContainer = this.host.add.container(0, 0).setAlpha(0);
      container.addAt(glowContainer, 0);

      const innerGlow = this.host.add.graphics();
      innerGlow.fillStyle(0xffd700, 0.5);
      innerGlow.fillRoundedRect(-SLOT_SIZE / 2 + 2, -SLOT_SIZE / 2 + 2, SLOT_SIZE - 4, SLOT_SIZE - 4, 7);
      glowContainer.add(innerGlow);

      const midGlow = this.host.add.graphics();
      midGlow.fillStyle(0xffaa00, 0.3);
      midGlow.fillRoundedRect(-SLOT_SIZE / 2 - 4, -SLOT_SIZE / 2 - 4, SLOT_SIZE + 8, SLOT_SIZE + 8, 9);
      glowContainer.add(midGlow);

      const outerGlow = this.host.add.graphics();
      outerGlow.fillStyle(0xffd700, 0.12);
      outerGlow.fillRoundedRect(-SLOT_SIZE / 2 - 10, -SLOT_SIZE / 2 - 10, SLOT_SIZE + 20, SLOT_SIZE + 20, 11);
      glowContainer.add(outerGlow);

      const sweepGfx = this.host.add.graphics();
      sweepGfx.fillGradientStyle(0xffd700, 0xffd700, 0xffd700, 0xffd700, 0.35, 0.35, 0, 0);
      sweepGfx.fillRoundedRect(-SLOT_SIZE / 2 - 6, -SLOT_SIZE / 2 - 6, SLOT_SIZE + 12, 8, 4);
      glowContainer.add(sweepGfx);

      this.host.characterSlotGlows.push({ innerGlow, midGlow, outerGlow, sweepGfx });

      const gfx = this.host.add.graphics();
      gfx.fillStyle(0x2a1a0f, 0.7);
      gfx.fillRoundedRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 8);
      gfx.lineStyle(2, 0xb89040, 0.6);
      gfx.strokeRoundedRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 8);
      gfx.lineStyle(1, 0x5a4030, 0.3);
      gfx.strokeRoundedRect(-SLOT_SIZE / 2 + 4, -SLOT_SIZE / 2 + 4, SLOT_SIZE - 8, SLOT_SIZE - 8, 6);
      container.add(gfx);

      const charId = this.host.playerCharacterIds[i] ?? null;
      const char = charId ? PLAYER_CHARACTERS[charId] : null;

      if (charId) {
        const avatar = this.host.add.image(0, 0, `char_${charId}`);
        avatar.setScale((SLOT_SIZE - 8) / AVATAR_SOURCE_SIZE);
        container.add(avatar);
      }

      const slotText = this.host.add.text(0, SLOT_SIZE / 2 + 18, char ? char.name : '?', {
        fontSize: char ? '30px' : '42px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: char ? '#ffd98a' : '#6a4a2a',
        stroke: '#000000',
        strokeThickness: 4,
      }).setOrigin(0.5).setShadow(0, 2, '#1a0800', 5, true, true);
      container.add(slotText);
      this.host.characterSlotTexts.push(slotText);

      // 标记区：仅带标记技能（markerLabel）的角色在槽位左上角显示圆形标记区
      const markerLabel = char?.abilities.find(a => a.markerLabel)?.markerLabel;
      let markerCircle: Phaser.GameObjects.Graphics | null = null;
      let markerText: Phaser.GameObjects.Text | null = null;
      if (markerLabel) {
        const markerSize = 40;
        const mx = -SLOT_SIZE / 2 + markerSize / 2 + 4;
        const my = -SLOT_SIZE / 2 + markerSize / 2 + 4;

        markerCircle = this.host.add.graphics();
        markerCircle.fillStyle(0x2a1a0f, 0.95);
        markerCircle.fillCircle(mx, my, markerSize / 2);
        markerCircle.lineStyle(2, 0xe8d5a3, 0.9);
        markerCircle.strokeCircle(mx, my, markerSize / 2);
        container.add(markerCircle);

        markerText = this.host.add.text(mx, my, `${this.host.battle.player.aoMarkers ?? 0}`, {
          fontSize: '26px',
          fontFamily: FONT_FAMILY,
          fontStyle: 'bold',
          color: '#ffdf80',
          stroke: '#1a0800',
          strokeThickness: 2,
        }).setOrigin(0.5);
        container.add(markerText);
      }
      this.host.characterMarkerCircles.push(markerCircle);
      this.host.characterMarkerTexts.push(markerText);

      const zone = this.host.add.zone(0, 0, SLOT_SIZE + 8, SLOT_SIZE + 8)
        .setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => {
        gfx.clear();
        gfx.fillStyle(0x3a2510, 0.8);
        gfx.fillRoundedRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 8);
        gfx.lineStyle(2, 0xe8d5a3, 0.8);
        gfx.strokeRoundedRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 8);
        gfx.lineStyle(1, 0x5a4030, 0.3);
        gfx.strokeRoundedRect(-SLOT_SIZE / 2 + 4, -SLOT_SIZE / 2 + 4, SLOT_SIZE - 8, SLOT_SIZE - 8, 6);
      });
      zone.on('pointerout', () => {
        gfx.clear();
        gfx.fillStyle(0x2a1a0f, 0.7);
        gfx.fillRoundedRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 8);
        gfx.lineStyle(2, 0xb89040, 0.6);
        gfx.strokeRoundedRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 8);
        gfx.lineStyle(1, 0x5a4030, 0.3);
        gfx.strokeRoundedRect(-SLOT_SIZE / 2 + 4, -SLOT_SIZE / 2 + 4, SLOT_SIZE - 8, SLOT_SIZE - 8, 6);
      });
      this.attachSlotDragAndClick(zone, charId as PlayerCharacterId | null);
      container.add(zone);

      const cornerGfx = this.host.add.graphics();
      const cornerLen = 12;
      const cornerGap = 6;
      cornerGfx.lineStyle(1.5, 0xb89040, 0.4);
      cornerGfx.lineBetween(-SLOT_SIZE / 2 + cornerGap, -SLOT_SIZE / 2 + cornerGap, -SLOT_SIZE / 2 + cornerGap, -SLOT_SIZE / 2 + cornerGap + cornerLen);
      cornerGfx.lineBetween(-SLOT_SIZE / 2 + cornerGap, -SLOT_SIZE / 2 + cornerGap, -SLOT_SIZE / 2 + cornerGap + cornerLen, -SLOT_SIZE / 2 + cornerGap);
      cornerGfx.lineBetween(SLOT_SIZE / 2 - cornerGap, -SLOT_SIZE / 2 + cornerGap, SLOT_SIZE / 2 - cornerGap, -SLOT_SIZE / 2 + cornerGap + cornerLen);
      cornerGfx.lineBetween(SLOT_SIZE / 2 - cornerGap, -SLOT_SIZE / 2 + cornerGap, SLOT_SIZE / 2 - cornerGap - cornerLen, -SLOT_SIZE / 2 + cornerGap);
      cornerGfx.lineBetween(-SLOT_SIZE / 2 + cornerGap, SLOT_SIZE / 2 - cornerGap, -SLOT_SIZE / 2 + cornerGap, SLOT_SIZE / 2 - cornerGap - cornerLen);
      cornerGfx.lineBetween(-SLOT_SIZE / 2 + cornerGap, SLOT_SIZE / 2 - cornerGap, -SLOT_SIZE / 2 + cornerGap + cornerLen, SLOT_SIZE / 2 - cornerGap);
      cornerGfx.lineBetween(SLOT_SIZE / 2 - cornerGap, SLOT_SIZE / 2 - cornerGap, SLOT_SIZE / 2 - cornerGap, SLOT_SIZE / 2 - cornerGap - cornerLen);
      cornerGfx.lineBetween(SLOT_SIZE / 2 - cornerGap, SLOT_SIZE / 2 - cornerGap, SLOT_SIZE / 2 - cornerGap - cornerLen, SLOT_SIZE / 2 - cornerGap);
      container.add(cornerGfx);

      barContainer.add(container);
    }

    const totalSlotsWidth = slotCount * SLOT_STRIDE - SLOT_GAP;
    this.host.characterBarMaxScroll = Math.min(0, VISIBLE_BAR_WIDTH - 2 * FADE_WIDTH - totalSlotsWidth);

    this.setCharacterBarScroll(0);
  }

  private attachSlotDragAndClick(zone: Phaser.GameObjects.Zone, zoneCharId: PlayerCharacterId | null): void {
    this.host.input.setDraggable(zone);
    zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.host.characterBarDragging) return;
      this.host.barDragPending = true;
      this.host.barDragMoved = false;
      this.host.barDragStartPointerX = pointer.x;
      this.host.barDragStartScrollX = this.host.characterBarScrollX;
    });
    zone.on('drag', (pointer: Phaser.Input.Pointer) => {
      if (!this.host.barDragPending || this.host.characterBarDragging) return;
      const dx = pointer.x - this.host.barDragStartPointerX;
      if (!this.host.barDragMoved && Math.abs(dx) > 5) this.host.barDragMoved = true;
      if (this.host.barDragMoved) {
        this.setCharacterBarScroll(this.host.barDragStartScrollX + dx);
      }
    });
    zone.on('pointerup', () => {
      const wasMoved = this.host.barDragMoved;
      this.host.barDragPending = false;
      this.host.barDragMoved = false;
      if (wasMoved) return;
      if (!zoneCharId) return;
      const idx = this.host.playerCharacterIds.indexOf(zoneCharId);
      if (idx < 0 || !this.isSlotVisible(idx)) return;
      GameAudioManager.playSfx(this.host, 'sfx_button');
      this.characterInfo.showCharacterTooltip(idx);
    });
  }

  private setCharacterBarScroll(x: number): void {
    if (!this.host.characterBarContainer) return;
    if (this.host.characterBarMaxScroll >= 0) {
      this.host.characterBarScrollX = 0;
    } else {
      this.host.characterBarScrollX = Phaser.Math.Clamp(x, this.host.characterBarMaxScroll, 0);
    }
    const origin = this.getCharacterBarOrigin();
    this.host.characterBarContainer.x = origin.x + this.host.characterBarScrollX;
  }

  private isSlotVisible(slotIndex: number): boolean {
    if (!this.host.characterBarContainer) return false;
    const origin = this.getCharacterBarOrigin();
    const container = this.host.characterSlotContainers[slotIndex];
    if (!container) return false;
    const worldCenterX = this.host.characterBarContainer.x + container.x;
    const slotHalf = SLOT_SIZE / 2;
    return worldCenterX + slotHalf > origin.x && worldCenterX - slotHalf < origin.x + VISIBLE_BAR_WIDTH;
  }

  private async resetCharacterBarScroll(): Promise<void> {
    if (this.host.characterBarScrollX === 0 || !this.host.characterBarContainer) {
      this.setCharacterBarScroll(0);
      return;
    }
    this.host.characterBarDragging = true;
    await waitForTween(this.host, {
      targets: this.host,
      characterBarScrollX: 0,
      duration: 200,
      ease: 'Sine.easeOut',
      onUpdate: () => this.setCharacterBarScroll(this.host.characterBarScrollX),
    });
    this.host.characterBarDragging = false;
  }

  isPlayerCharacter(characterId: string): boolean {
    return this.host.playerCharacterIds.includes(characterId as PlayerCharacterId);
  }

  getCharacterOrder(characterId: string): number {
    const idx = this.host.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx >= 0) return idx;
    if (characterId === this.host.battle?.enemyCharacterId) return 999;
    return 999;
  }

  showDialog(characterId: string, text: string): void {
    if (!text) return;

    const h = this.host;
    // 均衡分行：默认 18 字/行，无行首标点、无 ≤2 字孤行（纯函数，可单测）
    const lines = wrapDialogText(text, DIALOG_BUBBLE_DEFAULTS.maxChars);
    const fontSize = 28;
    const lineSpacing = 8;

    let anchorX: number;
    let anchorY: number;
    const tailDir: 'up' | 'down' = h.playerCharacterIds.includes(characterId as PlayerCharacterId) ? 'down' : 'up';

    if (tailDir === 'down') {
      const idx = h.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
      if (idx < 0 || idx >= h.characterSlotContainers.length) return;
      const slot = h.characterSlotContainers[idx]!;
      const barX = h.characterBarContainer ? h.characterBarContainer.x : 0;
      const barY = h.characterBarContainer ? h.characterBarContainer.y : 0;
      anchorX = slot.x + barX;
      // 三角尖端位于角色槽顶（barY + slot.y - SLOT_SIZE/2）上方 8px：
      // 2400×1080 下即 y=592，气泡整体底边（含尾部）≤592，不遮挡头像/名字（槽顶 y=600）。
      anchorY = barY + slot.y - SLOT_SIZE / 2 - 8;
    } else {
      // 敌方：三角朝上，尖端在头像下方（y=160），气泡向下生长；敌方头像/血条带 y≤88。
      anchorX = h.enemyAvatarImage ? h.enemyAvatarImage.x : 104;
      anchorY = 160;
    }

    const textObj = h.add.text(0, 0, lines.join('\n'), {
      fontSize: `${fontSize}px`,
      fontFamily: FONT_FAMILY,
      color: '#2a1008',
      align: 'center',
      lineSpacing,
    }).setOrigin(0.5, 0);

    // 实测文字宽高（含行距）；几何函数在四周另留 24/18px padding，底部天然 ≥12px 安全余量。
    const textW = textObj.width;
    const textH = textObj.height;

    const { width: screenW, height: screenH } = h.scale;
    const insets = getSafeInsets();
    // 气泡整体不越出安全区（左右至少 64px，上下至少 36px）
    const geo = computeBubbleGeometry({
      anchorX,
      anchorY,
      textWidth: textW,
      textHeight: textH,
      screenWidth: screenW,
      screenHeight: screenH,
      tailDir,
      marginX: Math.max(DIALOG_BUBBLE_DEFAULTS.marginX, insets.left, insets.right),
      minY: Math.max(DIALOG_BUBBLE_DEFAULTS.safeTop, insets.top),
      maxY: Math.min(screenH, screenH - Math.max(DIALOG_BUBBLE_DEFAULTS.safeBottom, insets.bottom)),
    });

    const container = h.add.container(geo.centerX, geo.totalTop)
      .setDepth(DEPTH_DAMAGE - 5)
      .setAlpha(0);

    const boxLocalTop = geo.boxTop - geo.totalTop;
    const boxLocalBottom = geo.boxBottom - geo.totalTop;
    // 尾部三角只画在盒子外侧的 tailSize 空白带内（down：盒底下方；up：盒顶上方），不压文字。
    const tailBaseY = tailDir === 'down' ? boxLocalBottom : boxLocalTop;
    const tailTipY = tailDir === 'down' ? geo.totalH : 0;
    const tailLeft = geo.tailX - geo.tailSize;
    const tailRight = geo.tailX + geo.tailSize;

    const gfx = h.add.graphics();
    gfx.fillStyle(0xfffdf5, 0.96);
    gfx.fillRoundedRect(-geo.boxW / 2, boxLocalTop, geo.boxW, geo.boxH, 12);
    gfx.fillTriangle(tailLeft, tailBaseY, tailRight, tailBaseY, geo.tailX, tailTipY);
    gfx.lineStyle(2, 0x6a4a2a, 0.75);
    gfx.strokeRoundedRect(-geo.boxW / 2, boxLocalTop, geo.boxW, geo.boxH, 12);
    gfx.lineBetween(tailLeft, tailBaseY, geo.tailX, tailTipY);
    gfx.lineBetween(tailRight, tailBaseY, geo.tailX, tailTipY);
    container.add(gfx);

    // 文字在盒内顶部锚定，上下各 padY（18px）留白
    textObj.setPosition(0, geo.textY - geo.totalTop);
    container.add(textObj);

    h.tweens.add({
      targets: container,
      alpha: 1,
      duration: 200,
      ease: 'Sine.easeOut',
      onComplete: () => {
        h.time.delayedCall(2200, () => {
          h.tweens.add({
            targets: container,
            alpha: 0,
            duration: 400,
            ease: 'Sine.easeIn',
            onComplete: () => container.destroy(),
          });
        });
      },
    });
  }

  async glowOn(characterId: string): Promise<void> {
    const h = this.host;
    const idx = h.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx === -1) return;
    await this.resetCharacterBarScroll();
    h.skillTriggeredCharacters.add(characterId as PlayerCharacterId);

    const container = h.characterSlotContainers[idx];
    if (!container) return;
    const glowContainer = container.getAt(0);
    if (!(glowContainer instanceof Phaser.GameObjects.Container)) return;

    h.tweens.killTweensOf(glowContainer);
    glowContainer.setAlpha(0);
    glowContainer.setScale(1);

    const glowEls = h.characterSlotGlows[idx];
    if (glowEls) {
      h.tweens.killTweensOf(glowEls.sweepGfx);
      glowEls.sweepGfx.setY(0);
    }

    await waitForTween(h, {
      targets: glowContainer,
      alpha: { from: 0, to: 1 },
      duration: 200,
      ease: 'Sine.easeOut',
    });

    const tweens: Phaser.Tweens.Tween[] = [];
    tweens.push(h.tweens.add({
      targets: glowContainer,
      alpha: { from: 0.7, to: 1 },
      duration: 600,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    }));
    tweens.push(h.tweens.add({
      targets: glowContainer,
      scaleX: { from: 1, to: 1.06 },
      scaleY: { from: 1, to: 1.06 },
      duration: 1800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    }));
    if (glowEls) {
      const halfSlot = 64;
      tweens.push(h.tweens.add({
        targets: glowEls.sweepGfx,
        y: { from: -halfSlot, to: halfSlot },
        duration: 1500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      }));
    }
    h.characterSlotGlowTweens.set(idx, tweens);
  }

  async shakeAndPulse(characterId: string): Promise<void> {
    const h = this.host;
    const idx = h.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx === -1) return;
    const container = h.characterSlotContainers[idx];
    if (!container) return;

    const origX = container.x;
    const shakeOffsets = [-8, 8, -8, 8, 0];
    const stepMs = 30;
    const scaleTo = 1.15;

    const shakePromise = (async () => {
      for (const offset of shakeOffsets) {
        await waitForTween(h, {
          targets: container,
          x: origX + offset,
          duration: stepMs,
          ease: 'Linear',
        });
      }
    })();

    const scaleUpPromise = waitForTween(h, {
      targets: container,
      scaleX: scaleTo,
      scaleY: scaleTo,
      duration: shakeOffsets.length * stepMs,
      ease: 'Sine.easeOut',
    });

    await Promise.all([shakePromise, scaleUpPromise]);

    await waitForTween(h, {
      targets: container,
      scaleX: 1.0,
      scaleY: 1.0,
      x: origX,
      duration: 150,
      ease: 'Sine.easeIn',
    });
  }

  async glowOff(characterId: string): Promise<void> {
    const h = this.host;
    const idx = h.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx === -1) return;
    h.skillTriggeredCharacters.delete(characterId as PlayerCharacterId);

    const container = h.characterSlotContainers[idx];
    if (!container) return;
    const glowContainer = container.getAt(0);
    if (!(glowContainer instanceof Phaser.GameObjects.Container)) return;

    const existingTweens = h.characterSlotGlowTweens.get(idx);
    if (existingTweens) {
      for (const t of existingTweens) t.stop();
      h.characterSlotGlowTweens.delete(idx);
    }

    await waitForTween(h, {
      targets: glowContainer,
      alpha: 0,
      duration: 300,
      ease: 'Sine.easeOut',
    });
  }

  async moveToFront(characterId: string): Promise<void> {
    const h = this.host;
    const idx = h.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx <= 0) return;

    const triggeredChars = new Set(h.skillTriggeredCharacters);
    for (const [, tweens] of h.characterSlotGlowTweens) {
      for (const t of tweens) t.stop();
    }
    h.characterSlotGlowTweens.clear();
    // 清理上一技能的位移 tween；已失去的角色（lostCharacters）保留其淡出动画不被中断
    const lostChars = new Set<PlayerCharacterId>(h.battle.player.lostCharacters ?? []);
    for (let i = 0; i < h.characterSlotContainers.length; i++) {
      const cid = h.playerCharacterIds[i];
      if (cid && lostChars.has(cid)) continue;
      h.tweens.killTweensOf(h.characterSlotContainers[i]!);
    }

    h.playerCharacterIds.splice(idx, 1);
    h.playerCharacterIds.unshift(characterId as PlayerCharacterId);

    const movedContainer = h.characterSlotContainers.splice(idx, 1)[0]!;
    h.characterSlotContainers.unshift(movedContainer);

    const movedGlowEls = h.characterSlotGlows.splice(idx, 1)[0]!;
    h.characterSlotGlows.unshift(movedGlowEls);

    const movedText = h.characterSlotTexts.splice(idx, 1)[0]!;
    h.characterSlotTexts.unshift(movedText);

    const movedMarkerCircle = h.characterMarkerCircles.splice(idx, 1)[0] ?? null;
    h.characterMarkerCircles.unshift(movedMarkerCircle);
    const movedMarkerText = h.characterMarkerTexts.splice(idx, 1)[0] ?? null;
    h.characterMarkerTexts.unshift(movedMarkerText);

    const slotTweens: Promise<void>[] = [];
    for (let i = 0; i <= idx; i++) {
      const targetPos = this.getSlotPosition(i);
      slotTweens.push(waitForTween(h, {
        targets: h.characterSlotContainers[i]!,
        x: targetPos.x,
        duration: 300,
        ease: 'Sine.easeOut',
      }));
    }
    await Promise.all(slotTweens);

    for (const cid of triggeredChars) {
      const newIdx = h.playerCharacterIds.indexOf(cid);
      if (newIdx >= 0) {
        const glowEls = h.characterSlotGlows[newIdx];
        if (!glowEls) continue;
        const gc = h.characterSlotContainers[newIdx]?.getAt(0);
        if (!(gc instanceof Phaser.GameObjects.Container)) continue;
        await this.glowOn(cid);
      }
    }
  }

  async restoreSlot(_characterId: string): Promise<void> {
  }

  /**
   * 更新角色框左上角标记区的数字（仅带标记技能的角色有此区域）。
   */
  setMarkerCount(characterId: string, count: number): void {
    const idx = this.host.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx < 0) return;
    const text = this.host.characterMarkerTexts[idx];
    if (text) {
      text.setText(`${count}`);
    }
  }

  /**
   * 标记角色失去角色牌：角色框淡出、从角色区消失（槽位保留占位避免重排），
   * 点击失效，技能不再触发（由技能 filter 判定）。
   */
  markCharacterLost(characterId: string): void {
    const idx = this.host.playerCharacterIds.indexOf(characterId as PlayerCharacterId);
    if (idx < 0) return;
    const container = this.host.characterSlotContainers[idx];
    if (!container) return;

    // 点击区失效（槽位内查找 Zone，不可见后不可再交互；注意 cornerGfx 在 zone 之后添加）
    const zone = container.list.find((o) => o instanceof Phaser.GameObjects.Zone);
    if (zone) {
      zone.disableInteractive();
    }

    // 角色框整体淡出消失（光晕/底框/头像/名字/标记区一并不可见；保留占位，index 映射不变）
    this.host.tweens.add({
      targets: container,
      alpha: 0,
      duration: 400,
      ease: 'Sine.easeOut',
    });
  }

  private getSlotPosition(index: number): { x: number; y: number } {
    return { x: SLOT_SIZE / 2 + FADE_WIDTH + index * SLOT_STRIDE, y: 0 };
  }

  private getCharacterBarOrigin(): { x: number; y: number } {
    return { x: this.host.scale.width - 180 - VISIBLE_BAR_WIDTH, y: this.host.scale.height - 420 };
  }
}
