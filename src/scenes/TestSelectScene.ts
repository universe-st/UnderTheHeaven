import Phaser from 'phaser';
import type { PlayerCharacterId, EnemyCharacterId} from '../models/Character';
import { PLAYER_CHARACTERS, PLAYER_CHARACTER_LIST, ENEMY_CHARACTER_LIST } from '../models/Character';
import { GameAudioManager } from '../utils/GameAudioManager';
import { UIFactory } from '../utils/UIFactory';
import { FONT_FAMILY, AVATAR_SOURCE_SIZE } from '../constants/Layout';
import { addFilterMaskIfSupported } from '../utils/filterMask';

/** 己方角色卡尺寸（3 列，卡宽 420 让 2 个技能名 26px 单行放得下） */
const PLAYER_CARD_W = 420;
const PLAYER_CARD_H = 110;
const PLAYER_COLS = 3;
const PLAYER_GAP_X = 30;
const PLAYER_ROW_GAP = 16;
/** 敌方角色卡尺寸（2 列，520 宽让技能说明 26px 截断后有足够展示长度） */
const ENEMY_CARD_W = 520;
const ENEMY_CARD_H = 100;
const ENEMY_COLS = 2;
const ENEMY_GAP_X = 40;
const ENEMY_ROW_GAP = 14;

export interface TestBattleConfig {
  selectedPlayerCharacterIds: PlayerCharacterId[];
  enemyCharacterId: EnemyCharacterId;
  playerVitality: number;
  enemyVitality: number;
}

export class TestSelectScene extends Phaser.Scene {
  private selectedPlayerIds: Set<PlayerCharacterId> = new Set();
  private selectedEnemyId: EnemyCharacterId = ENEMY_CHARACTER_LIST[0]!.id;
  private playerVitality: number = 500;
  private enemyVitality: number = 500;
  private playerVitText!: Phaser.GameObjects.Text;
  private enemyVitText!: Phaser.GameObjects.Text;
  private maxPlayerCharacterCount: number = 5;
  private maxCountValueText!: Phaser.GameObjects.Text;
  private playerCountText!: Phaser.GameObjects.Text;
  private playerCardScrollOffset: number = 0;
  private playerCardContainer: Phaser.GameObjects.Container | null = null;
  private playerCardMaskShape: Phaser.GameObjects.Graphics | null = null;
  private playerCardMaskFilter: Phaser.Filters.Mask | null = null;
  private playerScrollUpBtn: Phaser.GameObjects.Container | null = null;
  private playerScrollDownBtn: Phaser.GameObjects.Container | null = null;
  private enemyCardScrollOffset: number = 0;
  private enemyCardContainer: Phaser.GameObjects.Container | null = null;
  private enemyCardMaskShape: Phaser.GameObjects.Graphics | null = null;
  private enemyCardMaskFilter: Phaser.Filters.Mask | null = null;
  private enemyScrollUpBtn: Phaser.GameObjects.Container | null = null;
  private enemyScrollDownBtn: Phaser.GameObjects.Container | null = null;

  constructor() {
    super({ key: 'TestSelectScene' });
  }

  private resetSceneState(): void {
    this.selectedPlayerIds = new Set();
    this.selectedEnemyId = ENEMY_CHARACTER_LIST[0]!.id;
    this.playerVitality = 500;
    this.enemyVitality = 500;
    this.maxPlayerCharacterCount = 5;
    this.playerCardScrollOffset = 0;
    this.playerCardContainer?.destroy();
    this.playerCardContainer = null;
    this.playerCardMaskShape?.destroy();
    this.playerCardMaskShape = null;
    this.playerCardMaskFilter = null;
    this.playerScrollUpBtn?.destroy();
    this.playerScrollUpBtn = null;
    this.playerScrollDownBtn?.destroy();
    this.playerScrollDownBtn = null;
    this.enemyCardScrollOffset = 0;
    this.enemyCardContainer?.destroy();
    this.enemyCardContainer = null;
    this.enemyCardMaskShape?.destroy();
    this.enemyCardMaskShape = null;
    this.enemyCardMaskFilter = null;
    this.enemyScrollUpBtn?.destroy();
    this.enemyScrollUpBtn = null;
    this.enemyScrollDownBtn?.destroy();
    this.enemyScrollDownBtn = null;
    this.tweens.killAll();
  }

  create(): void {
    this.resetSceneState();

    const { width, height } = this.scale;
    const cx = width / 2;

    this.cameras.main.fadeIn(400);

    this.drawBackground(width, height);

    const titleY = 100;
    this.add.text(cx, titleY, '测 试 选 择', {
      fontSize: '54px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#3a2010',
      strokeThickness: 4,
    }).setOrigin(0.5);

    this.drawDivider(cx, titleY + 40);

    this.createPlayerSection(width, height);
    this.createEnemySection(width, height);
    this.createHealthSection(width, height);
    this.createStartButton(width, height);

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
  }

  private initDefaults(): void {
    // 己方角色栏允许空选
  }

  private drawBackground(w: number, h: number): void {
    UIFactory.darkBgWithBorder(this, w, h, 8);
  }

  private drawDivider(cx: number, cy: number): void {
    UIFactory.divider(this, cx, cy);
  }

  private drawPanelBg(px: number, py: number, pw: number, ph: number, title: string): void {
    UIFactory.panel(this, px, py, pw, ph, title);
  }

  private createPlayerSection(w: number, _h: number): void {
    const px = 80;
    const py = 180;
    const pw = w - 160;
    const ph = 200;

    this.drawPanelBg(px, py, pw, ph, '己方角色');

    this.createMaxCharacterCountControl(px, py, pw);

    this.playerCountText = this.add.text(w / 2, py + 24, '', {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf80',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);
    this.updatePlayerCountText();

    const playerIds: PlayerCharacterId[] = PLAYER_CHARACTER_LIST.map(c => c.id);
    const cardW = PLAYER_CARD_W;
    const cardH = PLAYER_CARD_H;
    const gapX = PLAYER_GAP_X;
    const cols = PLAYER_COLS;
    const rowGap = PLAYER_ROW_GAP;
    const rowHeight = cardH + rowGap;
    const totalRows = Math.ceil(playerIds.length / cols);
    const startX = px + (pw - cols * cardW - (cols - 1) * gapX) / 2 + cardW / 2;

    const clipX = px + 4;
    const clipY = py + 42;
    const clipW = pw - 8;
    const clipH = ph - 48;

    const maskShape = this.add.graphics();
    maskShape.fillStyle(0xffffff);
    maskShape.fillRect(clipX, clipY, clipW, clipH);
    maskShape.setDepth(-10000);
    this.playerCardMaskShape = maskShape;

    const container = this.add.container(0, 0);
    container.enableFilters();
    // Canvas 渲染器无 filters 时返回 null，按不裁剪降级（不抛错）
    this.playerCardMaskFilter = addFilterMaskIfSupported(container, maskShape);
    this.playerCardContainer = container;

    const visibleRows = Math.floor(clipH / rowHeight);
    const canScroll = totalRows > visibleRows;
    const maxScroll = Math.max(0, (totalRows - visibleRows) * rowHeight);
    this.playerCardScrollOffset = Math.max(0, Math.min(this.playerCardScrollOffset, maxScroll));

    for (let i = 0; i < playerIds.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = startX + col * (cardW + gapX);
      const cy = clipY + row * rowHeight + cardH / 2 - this.playerCardScrollOffset;
      // 只创建完整落在裁剪区内的行：Canvas 无 mask 时不会溢出面板，WebGL 下视觉一致
      if (cy - cardH / 2 < clipY || cy + cardH / 2 > clipY + clipH) continue;
      this.createPlayerCard(cx, cy, cardW, cardH, playerIds[i]!, container);
    }

    if (canScroll) {
      this.createPlayerScrollButtons(px + pw - 38, py + ph / 2, totalRows, visibleRows, rowHeight, container);
    }
  }

  private createMaxCharacterCountControl(px: number, py: number, pw: number): void {
    const lineY = py - 10;
    const btnSize = 40;
    const gap = 14;
    const valueHalf = 22;
    const rightEdge = px + pw - 24;

    const plusX = rightEdge - btnSize / 2;
    const valueX = plusX - btnSize / 2 - gap - valueHalf;
    const minusX = valueX - valueHalf - gap - btnSize / 2;
    const labelRightX = minusX - btnSize / 2 - gap;

    this.add.text(labelRightX, lineY + 4, '最大角色数', {
      fontSize: '28px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf80',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(1, 0.5);

    const createStepBtn = (x: number, label: string, delta: number): void => {
      const gfx = this.add.graphics();
      const draw = (hover: boolean) => {
        gfx.clear();
        gfx.fillStyle(hover ? 0x6b3820 : 0x5a3018, 1);
        gfx.fillRoundedRect(x - btnSize / 2, lineY - btnSize / 2, btnSize, btnSize, 6);
        gfx.lineStyle(1.5, hover ? 0xe8d5a3 : 0xc8a050, 0.85);
        gfx.strokeRoundedRect(x - btnSize / 2, lineY - btnSize / 2, btnSize, btnSize, 6);
      };
      draw(false);
      this.add.text(x, lineY, label, {
        fontSize: '32px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
      }).setOrigin(0.5);
      // 透明热区 72×72（视觉按钮 40×40，满足触控基线）
      const zone = this.add.zone(x, lineY, 72, 72).setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => draw(true));
      zone.on('pointerout', () => draw(false));
      zone.on('pointerdown', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        this.maxPlayerCharacterCount = Phaser.Math.Clamp(this.maxPlayerCharacterCount + delta, 1, 10);
        while (this.selectedPlayerIds.size > this.maxPlayerCharacterCount) {
          const arr = [...this.selectedPlayerIds];
          this.selectedPlayerIds.delete(arr[arr.length - 1]!);
        }
        this.maxCountValueText.setText(`${this.maxPlayerCharacterCount}`);
        this.updatePlayerCountText();
        if (this.playerCardContainer) this.applyPlayerCardScroll(this.playerCardContainer);
      });
    };

    createStepBtn(minusX, '−', -1);
    createStepBtn(plusX, '+', 1);

    this.maxCountValueText = this.add.text(valueX, lineY, `${this.maxPlayerCharacterCount}`, {
      fontSize: '30px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 2,
    }).setOrigin(0.5);
  }

  private updatePlayerCountText(): void {
    const count = this.selectedPlayerIds.size;
    const max = this.maxPlayerCharacterCount;
    const reached = count >= max;
    this.playerCountText.setText(`已选 ${count} / 最大 ${max}`);
    this.playerCountText.setColor(reached ? '#c84030' : '#c8a050');
  }

  private flashMaxCountReached(): void {
    const origX = this.playerCountText.x;
    this.tweens.killTweensOf(this.playerCountText);
    this.playerCountText.setX(origX);
    this.tweens.add({
      targets: this.playerCountText,
      x: origX + 6,
      duration: 45,
      yoyo: true,
      repeat: 3,
      onComplete: () => this.playerCountText.setX(origX),
    });
  }

  private createPlayerCard(cx: number, cy: number, cardW: number, cardH: number, id: PlayerCharacterId, parent?: Phaser.GameObjects.Container): void {
    const char = PLAYER_CHARACTERS[id];
    const isSelected = this.selectedPlayerIds.has(id);

    const gfx = this.add.graphics();
    const draw = (selected: boolean, hover: boolean) => {
      gfx.clear();
      if (selected) {
        gfx.fillStyle(0x3a2010, 1);
        gfx.lineStyle(2.5, 0xe8d5a3, 1);
      } else if (hover) {
        gfx.fillStyle(0x2a1508, 1);
        gfx.lineStyle(2, 0xc8a050, 0.8);
      } else {
        gfx.fillStyle(0x1a0a04, 0.7);
        gfx.lineStyle(1.5, 0x5a4030, 0.6);
      }
      gfx.fillRoundedRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 8);
      gfx.strokeRoundedRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 8);
    };
    draw(isSelected, false);

    // 角色头像（左侧）
    const portraitSize = 80;
    const portraitX = cx - cardW / 2 + 55;
    const portraitY = cy;
    const portraitGfx = this.add.graphics();
    portraitGfx.fillStyle(0x2a1508, 1);
    portraitGfx.fillRoundedRect(portraitX - portraitSize / 2, portraitY - portraitSize / 2, portraitSize, portraitSize, 6);

    const charImg = this.add.image(portraitX, portraitY, `char_${id}`);
    const imgScale = portraitSize / AVATAR_SOURCE_SIZE;
    charImg.setScale(imgScale);

    const textOffsetX = 55;
    const nameTxt = this.add.text(cx + textOffsetX - 10, cy - 22, char.name, {
      fontSize: '34px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: isSelected ? '#ffe9b0' : '#e0b878',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5).setData('_nameText', true);

    const abilitiesStr = char.abilities.filter(a => !a.hidden).map(a => a.name).join(' · ');
    const abiTxt = this.add.text(cx + textOffsetX - 10, cy + 21, abilitiesStr, {
      fontSize: '26px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#d8a860',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);

    const zone = this.add.zone(cx, cy, cardW, cardH).setInteractive({ cursor: 'pointer' });

    if (parent) {
      parent.add([gfx, portraitGfx, charImg, nameTxt, abiTxt, zone]);
    }

    zone.on('pointerover', () => draw(isSelected, true));
    zone.on('pointerout', () => draw(isSelected, false));
    zone.on('pointerdown', () => {
      if (this.selectedPlayerIds.has(id)) {
        GameAudioManager.playSfx(this, 'sfx_button');
        this.selectedPlayerIds.delete(id);
      } else {
        if (this.selectedPlayerIds.size >= this.maxPlayerCharacterCount) {
          this.flashMaxCountReached();
          return;
        }
        GameAudioManager.playSfx(this, 'sfx_button');
        this.selectedPlayerIds.add(id);
      }
      this.updatePlayerCountText();
      if (this.playerCardContainer) {
        this.applyPlayerCardScroll(this.playerCardContainer);
      }
    });
  }

  private createArrowScrollButtons(
    panelRight: number, centerY: number,
    totalRows: number, visibleRows: number,
    rowHeight: number,
    getScrollOffset: () => number,
    setScrollOffset: (v: number) => void,
    onScroll: () => void,
    onStateUpdate: (rowHeight: number, maxScroll: number) => void,
  ): { upBtn: Phaser.GameObjects.Container; downBtn: Phaser.GameObjects.Container } {
    const btnSize = 56;
    const zoneSize = 72;
    const btnX = panelRight;
    const maxScroll = Math.max(0, (totalRows - visibleRows) * rowHeight);

    const createArrowBtn = (y: number, label: string, direction: 'up' | 'down'): Phaser.GameObjects.Container => {
      const c = this.add.container(btnX, y);

      const bg = this.add.graphics();
      const drawBg = (hover: boolean) => {
        bg.clear();
        bg.fillStyle(hover ? 0x6b3820 : 0x5a3018, 1);
        bg.fillRoundedRect(-btnSize / 2, -btnSize / 2, btnSize, btnSize, 6);
        bg.lineStyle(1.5, hover ? 0xe8d5a3 : 0xc8a050, 0.85);
        bg.strokeRoundedRect(-btnSize / 2, -btnSize / 2, btnSize, btnSize, 6);
      };
      drawBg(false);
      c.add(bg);

      const txt = this.add.text(0, 0, label, {
        fontSize: '32px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
      }).setOrigin(0.5);
      c.add(txt);

      // 透明热区 72×72 作为容器子元素：随容器的 alpha/交互状态一起更新
      const zone = this.add.zone(0, 0, zoneSize, zoneSize).setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => drawBg(true));
      zone.on('pointerout', () => drawBg(false));
      zone.on('pointerdown', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        const scrollAmt = direction === 'up' ? -rowHeight : rowHeight;
        const current = getScrollOffset();
        setScrollOffset(Phaser.Math.Clamp(current + scrollAmt, 0, maxScroll));
        onScroll();
        onStateUpdate(rowHeight, maxScroll);
      });
      c.add(zone);

      return c;
    };

    // 上下按钮中心距 88px → 两个 72px 热区之间留 16px 间隙
    const upBtn = createArrowBtn(centerY - 44, '▲', 'up');
    const downBtn = createArrowBtn(centerY + 44, '▼', 'down');
    onStateUpdate(rowHeight, maxScroll);
    return { upBtn, downBtn };
  }

  private createPlayerScrollButtons(
    panelRight: number, centerY: number,
    totalRows: number, visibleRows: number,
    rowHeight: number, cardContainer: Phaser.GameObjects.Container
  ): void {
    const { upBtn, downBtn } = this.createArrowScrollButtons(
      panelRight, centerY, totalRows, visibleRows, rowHeight,
      () => this.playerCardScrollOffset,
      (v) => { this.playerCardScrollOffset = v; },
      () => this.applyPlayerCardScroll(cardContainer),
      (rh, ms) => this.updateScrollButtonStates(rh, ms),
    );
    this.playerScrollUpBtn = upBtn;
    this.playerScrollDownBtn = downBtn;
  }

  private applyPlayerCardScroll(cardContainer: Phaser.GameObjects.Container): void {
    const { width } = this.scale;
    const px = 80;
    const py = 180;
    const pw = width - 160;
    const cardW = PLAYER_CARD_W;
    const cardH = PLAYER_CARD_H;
    const gapX = PLAYER_GAP_X;
    const cols = PLAYER_COLS;
    const rowGap = PLAYER_ROW_GAP;
    const rowHeight = cardH + rowGap;
    const startX = px + (pw - cols * cardW - (cols - 1) * gapX) / 2 + cardW / 2;
    const clipY = py + 42;
    const clipH = 200 - 48;
    const playerIds: PlayerCharacterId[] = PLAYER_CHARACTER_LIST.map(c => c.id);

    const children = cardContainer.list;
    for (let i = children.length - 1; i >= 0; i--) {
      children[i]!.destroy();
    }

    for (let i = 0; i < playerIds.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = startX + col * (cardW + gapX);
      const cy = clipY + row * rowHeight + cardH / 2 - this.playerCardScrollOffset;
      if (cy - cardH / 2 < clipY || cy + cardH / 2 > clipY + clipH) continue;
      this.createPlayerCard(cx, cy, cardW, cardH, playerIds[i]!, cardContainer);
    }
  }

  private updateScrollButtonStates(rowHeight: number, maxScroll: number): void {
    const atTop = this.playerCardScrollOffset <= 0;
    const atBottom = this.playerCardScrollOffset >= maxScroll;

    if (this.playerScrollUpBtn) {
      this.playerScrollUpBtn.setAlpha(atTop ? 0.3 : 1);
      this.playerScrollUpBtn.list.forEach(child => {
        if (child instanceof Phaser.GameObjects.Zone) {
          child.setInteractive({ cursor: atTop ? 'default' : 'pointer' });
        }
      });
    }
    if (this.playerScrollDownBtn) {
      this.playerScrollDownBtn.setAlpha(atBottom ? 0.3 : 1);
      this.playerScrollDownBtn.list.forEach(child => {
        if (child instanceof Phaser.GameObjects.Zone) {
          child.setInteractive({ cursor: atBottom ? 'default' : 'pointer' });
        }
      });
    }
  }

  private refreshPlayerSection(): void {
    const { width, height } = this.scale;
    this.playerCardScrollOffset = 0;
    this.playerCardMaskShape?.destroy();
    this.playerCardMaskShape = null;
    this.playerCardMaskFilter = null;
    this.playerCardContainer?.destroy();
    this.playerCardContainer = null;
    this.playerScrollUpBtn?.destroy();
    this.playerScrollUpBtn = null;
    this.playerScrollDownBtn?.destroy();
    this.playerScrollDownBtn = null;
    this.clearSection(150, 410);
    this.createPlayerSection(width, height);
  }

  private createEnemyScrollButtons(
    panelRight: number, centerY: number,
    totalRows: number, visibleRows: number,
    rowHeight: number, cardContainer: Phaser.GameObjects.Container
  ): void {
    const { upBtn, downBtn } = this.createArrowScrollButtons(
      panelRight, centerY, totalRows, visibleRows, rowHeight,
      () => this.enemyCardScrollOffset,
      (v) => { this.enemyCardScrollOffset = v; },
      () => this.applyEnemyCardScroll(cardContainer),
      (rh, ms) => this.updateEnemyScrollButtonStates(rh, ms),
    );
    this.enemyScrollUpBtn = upBtn;
    this.enemyScrollDownBtn = downBtn;
  }

  private applyEnemyCardScroll(cardContainer: Phaser.GameObjects.Container): void {
    const { width } = this.scale;
    const px = 80;
    const py = 420;
    const pw = width - 160;
    const cardW = ENEMY_CARD_W;
    const cardH = ENEMY_CARD_H;
    const gapX = ENEMY_GAP_X;
    const cols = ENEMY_COLS;
    const rowGap = ENEMY_ROW_GAP;
    const rowHeight = cardH + rowGap;
    const startX = px + (pw - cols * cardW - (cols - 1) * gapX) / 2 + cardW / 2;
    const clipY = py + 42;
    const clipH = 170 - 48;
    const enemies = ENEMY_CHARACTER_LIST;

    const children = cardContainer.list;
    for (let i = children.length - 1; i >= 0; i--) {
      children[i]!.destroy();
    }

    for (let i = 0; i < enemies.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = startX + col * (cardW + gapX);
      const cy = clipY + row * rowHeight + cardH / 2 - this.enemyCardScrollOffset;
      if (cy - cardH / 2 < clipY || cy + cardH / 2 > clipY + clipH) continue;
      this.createEnemyCard(cx, cy, cardW, cardH, enemies[i]!.id, cardContainer);
    }
  }

  private updateEnemyScrollButtonStates(rowHeight: number, maxScroll: number): void {
    const atTop = this.enemyCardScrollOffset <= 0;
    const atBottom = this.enemyCardScrollOffset >= maxScroll;

    if (this.enemyScrollUpBtn) {
      this.enemyScrollUpBtn.setAlpha(atTop ? 0.3 : 1);
      this.enemyScrollUpBtn.list.forEach(child => {
        if (child instanceof Phaser.GameObjects.Zone) {
          child.setInteractive({ cursor: atTop ? 'default' : 'pointer' });
        }
      });
    }
    if (this.enemyScrollDownBtn) {
      this.enemyScrollDownBtn.setAlpha(atBottom ? 0.3 : 1);
      this.enemyScrollDownBtn.list.forEach(child => {
        if (child instanceof Phaser.GameObjects.Zone) {
          child.setInteractive({ cursor: atBottom ? 'default' : 'pointer' });
        }
      });
    }
  }

  private createEnemySection(w: number, _h: number): void {
    const px = 80;
    const py = 420;
    const pw = w - 160;
    const ph = 170;

    this.drawPanelBg(px, py, pw, ph, '敌方角色');

    const enemies = ENEMY_CHARACTER_LIST;
    const cardW = ENEMY_CARD_W;
    const cardH = ENEMY_CARD_H;
    const gapX = ENEMY_GAP_X;
    const cols = ENEMY_COLS;
    const rowGap = ENEMY_ROW_GAP;
    const rowHeight = cardH + rowGap;
    const totalRows = Math.ceil(enemies.length / cols);
    const startX = px + (pw - cols * cardW - (cols - 1) * gapX) / 2 + cardW / 2;

    const clipX = px + 4;
    const clipY = py + 42;
    const clipW = pw - 8;
    const clipH = ph - 48;

    const maskShape = this.add.graphics();
    maskShape.fillStyle(0xffffff);
    maskShape.fillRect(clipX, clipY, clipW, clipH);
    maskShape.setDepth(-10000);
    this.enemyCardMaskShape = maskShape;

    const container = this.add.container(0, 0);
    container.enableFilters();
    // Canvas 渲染器无 filters 时返回 null，按不裁剪降级（不抛错）
    this.enemyCardMaskFilter = addFilterMaskIfSupported(container, maskShape);
    this.enemyCardContainer = container;

    const visibleRows = Math.floor(clipH / rowHeight);
    const canScroll = totalRows > visibleRows;
    const maxScroll = Math.max(0, (totalRows - visibleRows) * rowHeight);
    this.enemyCardScrollOffset = Math.max(0, Math.min(this.enemyCardScrollOffset, maxScroll));

    for (let i = 0; i < enemies.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = startX + col * (cardW + gapX);
      const cy = clipY + row * rowHeight + cardH / 2 - this.enemyCardScrollOffset;
      // 只创建完整落在裁剪区内的行：Canvas 无 mask 时不会溢出面板，WebGL 下视觉一致
      if (cy - cardH / 2 < clipY || cy + cardH / 2 > clipY + clipH) continue;
      this.createEnemyCard(cx, cy, cardW, cardH, enemies[i]!.id, container);
    }

    if (canScroll) {
      this.createEnemyScrollButtons(px + pw - 38, py + ph / 2, totalRows, visibleRows, rowHeight, container);
    }
  }

  private createEnemyCard(cx: number, cy: number, cardW: number, cardH: number, id: EnemyCharacterId, parent?: Phaser.GameObjects.Container): void {
    const char = ENEMY_CHARACTER_LIST.find(e => e.id === id)!;
    const isSelected = this.selectedEnemyId === id;

    const gfx = this.add.graphics();
    const draw = (selected: boolean, hover: boolean) => {
      gfx.clear();
      if (selected) {
        gfx.fillStyle(0x3a2010, 1);
        gfx.lineStyle(2.5, 0xe8d5a3, 1);
      } else if (hover) {
        gfx.fillStyle(0x2a1508, 1);
        gfx.lineStyle(2, 0xc8a050, 0.8);
      } else {
        gfx.fillStyle(0x1a0a04, 0.7);
        gfx.lineStyle(1.5, 0x5a4030, 0.6);
      }
      gfx.fillRoundedRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 8);
      gfx.strokeRoundedRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 8);
    };
    draw(isSelected, false);

    const nameTxt = this.add.text(cx, cy - 28, char.name, {
      fontSize: '34px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: isSelected ? '#ffe9b0' : '#e0b878',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);

    let abiTxt: Phaser.GameObjects.Text | null = null;

    if (char.abilities.length > 0) {
      // 技能名 + 描述合并为一行 26px，超宽按实际字宽截断并加「…」，不再用 20px 小字
      const first = char.abilities[0]!;
      const fullText = `【${first.name}】${first.description}`;
      const fitStyle: Phaser.Types.GameObjects.Text.TextStyle = {
        fontSize: '26px',
        fontFamily: FONT_FAMILY,
        color: '#d8b888',
        stroke: '#1a0800',
        strokeThickness: 1,
      };
      abiTxt = this.fitSingleLineText(cx, cy + 27, fullText, fitStyle, cardW - 36);
    }

    const zone = this.add.zone(cx, cy, cardW, cardH).setInteractive({ cursor: 'pointer' });

    if (parent) {
      const children = [gfx, nameTxt, zone];
      if (abiTxt) children.push(abiTxt);
      parent.add(children);
    }

    zone.on('pointerover', () => draw(isSelected, true));
    zone.on('pointerout', () => draw(isSelected, false));
    zone.on('pointerdown', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      if (this.selectedEnemyId !== id) {
        this.selectedEnemyId = id;
        if (this.enemyCardContainer) {
          this.time.delayedCall(0, () => {
            this.applyEnemyCardScroll(this.enemyCardContainer!);
          });
        }
      }
    });
  }

  private refreshEnemySection(): void {
    const { width, height } = this.scale;
    this.enemyCardMaskShape?.destroy();
    this.enemyCardMaskShape = null;
    this.enemyCardMaskFilter = null;
    this.enemyCardContainer?.destroy();
    this.enemyCardContainer = null;
    this.enemyScrollUpBtn?.destroy();
    this.enemyScrollUpBtn = null;
    this.enemyScrollDownBtn?.destroy();
    this.enemyScrollDownBtn = null;
    this.clearSection(390, 590);
    this.createEnemySection(width, height);
  }

  private createHealthSection(w: number, _h: number): void {
    const px = 80;
    const py = 630;
    const pw = w - 160;
    const ph = 190;

    this.drawPanelBg(px, py, pw, ph, '血量设置');

    const rowY1 = py + 52;
    const rowY2 = py + 124;

    this.createHealthRow(px, pw, rowY1, '己方血量', this.playerVitality, (v) => {
      this.playerVitality = v;
      this.playerVitText.setText(`${v}`);
    });

    this.createHealthRow(px, pw, rowY2, '敌方血量', this.enemyVitality, (v) => {
      this.enemyVitality = v;
      this.enemyVitText.setText(`${v}`);
    });
  }

  private createHealthRow(
    panelX: number, panelW: number, rowY: number,
    label: string, initialValue: number,
    onChange: (v: number) => void
  ): void {
    const labelX = panelX + 40;
    const centerX = panelX + panelW / 2;
    this.add.text(labelX, rowY, label, {
      fontSize: '32px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);

    const btnSize = 56;
    const valueOffset = 120;

    const minusBtnX = centerX - valueOffset;
    const valueTextX = centerX;
    const plusBtnX = centerX + valueOffset;

    const createBtnBg = (x: number, label: string): { gfx: Phaser.GameObjects.Graphics; zone: Phaser.GameObjects.Zone } => {
      const gfx = this.add.graphics();
      const draw = (hover: boolean) => {
        gfx.clear();
        gfx.fillStyle(hover ? 0x6b3820 : 0x5a3018, 1);
        gfx.fillRoundedRect(x - btnSize / 2, rowY - btnSize / 2, btnSize, btnSize, 8);
        gfx.lineStyle(1.5, hover ? 0xe8d5a3 : 0xc8a050, 0.85);
        gfx.strokeRoundedRect(x - btnSize / 2, rowY - btnSize / 2, btnSize, btnSize, 8);
      };
      draw(false);

      this.add.text(x, rowY, label, {
        fontSize: '36px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffe9b0',
        stroke: '#1a0800',
        strokeThickness: 2,
      }).setOrigin(0.5);

      // 透明热区 72×72（视觉按钮 56×56）
      const zone = this.add.zone(x, rowY, 72, 72).setInteractive({ cursor: 'pointer' });
      zone.on('pointerover', () => draw(true));
      zone.on('pointerout', () => draw(false));

      return { gfx, zone };
    };

    const minus = createBtnBg(minusBtnX, '−');
    const plus = createBtnBg(plusBtnX, '+');

    const valueText = this.add.text(valueTextX, rowY, `${initialValue}`, {
      fontSize: '36px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 2,
    }).setOrigin(0.5);

    if (label === '己方血量') this.playerVitText = valueText;
    else this.enemyVitText = valueText;

    const MAX_HP = 100000;
    const MIN_HP = 100;
    const STEP = 50;
    const INITIAL_DELAY = 400;
    const REPEAT_INTERVAL = 60;

    let holdTimer: Phaser.Time.TimerEvent | null = null;

    const stopHold = () => {
      if (holdTimer) { holdTimer.destroy(); holdTimer = null; }
    };

    this.input.on('pointerup', stopHold);

    const getCurrentValue = (): number =>
      label === '己方血量' ? this.playerVitality : this.enemyVitality;

    const configHoldButton = (zone: Phaser.GameObjects.Zone, delta: number) => {
      zone.on('pointerdown', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        const newVal = Phaser.Math.Clamp(getCurrentValue() + delta, MIN_HP, MAX_HP);
        onChange(newVal);

        stopHold();
        holdTimer = this.time.addEvent({
          delay: INITIAL_DELAY,
          loop: false,
          callback: () => {
            holdTimer = this.time.addEvent({
              delay: REPEAT_INTERVAL,
              loop: true,
              callback: () => {
                const cur = getCurrentValue();
                onChange(Phaser.Math.Clamp(cur + delta, MIN_HP, MAX_HP));
              }
            });
          }
        });
      });
      zone.on('pointerup', stopHold);
      zone.on('pointerout', stopHold);
    };

    configHoldButton(minus.zone, -STEP);
    configHoldButton(plus.zone, STEP);
  }

  private createStartButton(w: number, _h: number): void {
    const btnW = 340;
    const btnH = 80;
    const btnX = w / 2;
    const btnY = 900;

    const gfx = this.add.graphics();
    const drawNormal = () => {
      gfx.clear();
      gfx.fillStyle(0x5a3018, 1);
      gfx.fillRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 6);
      gfx.fillStyle(0x7a4a28, 0.35);
      gfx.fillRoundedRect(btnX - btnW / 2 + 2, btnY - btnH / 2 + 2, btnW - 4, btnH / 2 - 2, { tl: 5, tr: 5, bl: 0, br: 0 });
      gfx.lineStyle(1.5, 0xc8a050, 0.85);
      gfx.strokeRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 6);
    };
    const drawHover = () => {
      gfx.clear();
      gfx.fillStyle(0x6b3820, 1);
      gfx.fillRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 6);
      gfx.fillStyle(0x8a4a28, 0.45);
      gfx.fillRoundedRect(btnX - btnW / 2 + 2, btnY - btnH / 2 + 2, btnW - 4, btnH / 2 - 2, { tl: 5, tr: 5, bl: 0, br: 0 });
      gfx.lineStyle(2, 0xe8d5a3, 1);
      gfx.strokeRoundedRect(btnX - btnW / 2, btnY - btnH / 2, btnW, btnH, 6);
    };
    drawNormal();

    this.add.text(btnX, btnY, '▶  开 始 战 斗', {
      fontSize: '38px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffe9b0',
      stroke: '#2a1008',
      strokeThickness: 3,
    }).setOrigin(0.5);

    const zone = this.add.zone(btnX, btnY, btnW, btnH).setInteractive({ cursor: 'pointer' });
    zone.on('pointerover', () => drawHover());
    zone.on('pointerout', () => drawNormal());
    zone.on('pointerdown', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      this.startTestBattle();
    });
  }

  private startTestBattle(): void {
    const config = {
      selectedPlayerCharacterIds: [...this.selectedPlayerIds],
      enemyCharacterId: this.selectedEnemyId,
      playerVitality: this.playerVitality,
      enemyVitality: this.enemyVitality,
    };

    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('GameScene', config);
    });
  }

  private clearSection(yStart: number, yEnd: number): void {
    const children = this.children.list;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]!;
      const ch = child as Phaser.GameObjects.Components.Transform & Phaser.GameObjects.GameObject;
      if (ch.y !== undefined && ch.y >= yStart && ch.y <= yEnd) {
        child.destroy();
      }
    }
  }

  /**
   * 单行文本自适应：字号保持不变，超过 maxWidth 时按实际测量宽度截断并追加「…」，
   * 避免中文说明在固定宽度卡片里横向溢出（也避免用缩小字号解决溢出）。
   */
  private fitSingleLineText(
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle,
    maxWidth: number,
  ): Phaser.GameObjects.Text {
    const label = this.add.text(x, y, text, style).setOrigin(0.5);
    if (label.width <= maxWidth) return label;
    let cut = text;
    while (cut.length > 1 && label.width > maxWidth) {
      cut = cut.slice(0, -1);
      label.setText(`${cut}…`);
    }
    return label;
  }
}
