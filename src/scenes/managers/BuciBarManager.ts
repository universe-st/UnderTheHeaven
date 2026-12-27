/**
 * 卜辞栏（六十四卦）跨三场景共享组件。
 * 3 格；点击卦象弹出「卜辞信息窗口」（居中弹窗，不再在栏位下方展开小标签，
 * 避免遮挡下方界面元素）；信息窗口内含卦名、稀有度、卦象图、效果描述、数量，
 * 以及按权限显示的「使用」「出售」按钮。
 * 使用权限（按 usage 字段 + 上下文）：
 *   - shop：主动卦可「使用」（泽火革→替换商品回调；地图行动卦除外）
 *   - battle：主动技阶段可「使用」（地图行动卦除外）
 *   - map：地图行动卦（震为雷/雷泽归妹）经 onMapAction 回调使用；其余仅展示信息
 * 出售权限：仅黄金台。
 * 稀有度：边框/角标按 凡/良/珍/传 区分；传说（纯卦）金框加粗。
 * 交互类主动（山泽损/巽为风/风火家人/坤为地/天风姤）在场景弹选牌/选人 UI。
 * 同卦堆叠在同一格（显示 ×count），触发/出售消耗第一张（count-1，归零移出）。
 */
import type Phaser from 'phaser';
import type { BuCiCard, BuCiRarity } from '../../models/RunState';
import { hexagramImageKey, BUCI_RARITY_META } from '../../models/RunState';
import * as RunManager from '../../models/RunManager';
import { sellBuci } from '../../models/Shop';
import type { Card } from '../../models/Card';
import { PLAYER_CHARACTERS } from '../../models/Character';
import type { PlayerCharacterId } from '../../models/Character';
import {
  useSimpleActive,
  resolveRemoveCharacter,
  resolveRemoveCardHeal,
  resolveRemoveCardsForTongbao,
  resolveCopyCardToPool,
  resolveGrantSealToPool,
} from '../../engine/BuciEffects';
import { UIFactory } from '../../utils/UIFactory';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { getSafeInsets } from '../../utils/SafeArea';
import { FONT_FAMILY, DEPTH_UI, DEPTH_OVERLAY, AVATAR_SOURCE_SIZE } from '../../constants/Layout';

export type BuciBarContext = 'map' | 'shop' | 'battle';

export interface BuciBarOptions {
  x: number;
  y: number;
  context: BuciBarContext;
  /** 战斗中：当前是否处于主动技可发动阶段 */
  battleActivePhase?: boolean;
  /** 地图：地图行动卦（震为雷/雷泽归妹）「使用」回调（成功后在场景内消耗卦象） */
  onMapAction?: (card: BuCiCard) => void;
  /** 黄金台：泽火革「替换一件商品」回调（场景提供商品选择） */
  onReplaceShopItem?: (card: BuCiCard) => void;
  /** 使用/出售/交互结算后由场景刷新自身显示（天命/通宝等） */
  onStateChanged(): void;
}

export const BUCI_SLOT_W = 116;
export const BUCI_SLOT_H = 100;
const SLOT_W = BUCI_SLOT_W;
const SLOT_H = BUCI_SLOT_H;
const SLOT_GAP = 14;
const HEX_DISPLAY = 56;

/** 米白纸底（0xf2e6c8）上使用的稀有度角标加深色，保证浅底可读 */
const MARK_ON_PARCHMENT: Record<BuCiRarity, string> = {
  common: '#6a6a6a',
  fine: '#1e6ab8',
  rare: '#7a3aa8',
  legendary: '#a8761a',
};

/** 地图行动卦（只能在 MapScene 使用，需节点选择等交互） */
function isMapAction(card: BuCiCard): boolean {
  return card.effect.kind === 'pass_any_node' || card.effect.kind === 'advance_floor';
}

/** 牌面字符 */
function cardGlyph(c: Card): string {
  if (!c.suit) return c.rank >= 30 ? '龙' : '虎';
  const suitGlyph: Record<string, string> = { spade: '♠', heart: '♥', club: '♣', diamond: '♦' };
  return `${suitGlyph[c.suit] ?? ''}${c.rankLabel}`;
}

export class BuciBarManager {
  private container: Phaser.GameObjects.Container | null = null;
  private infoModal: Phaser.GameObjects.Container | null = null;

  constructor(private readonly scene: Phaser.Scene, private readonly options: BuciBarOptions) {}

  /** 战斗主动技阶段状态变化时调用，重算「使用」可用性；阶段结束关闭已打开的信息窗口 */
  setBattleActivePhase(v: boolean): void {
    this.options.battleActivePhase = v;
    if (!v) this.closeInfoModal();
    this.refresh();
  }

  refresh(): void {
    this.destroy();
    const run = RunManager.getRun();
    if (!run || run.buciCards.length === 0) return;

    const totalW = run.buciCards.length * SLOT_W + (run.buciCards.length - 1) * SLOT_GAP;
    // 安全区夹紧：整条卜辞栏（含最右槽位）不越过左右 64px / 上下 36px 安全线
    // （MapScene / GameScene 传入的 x 偏右时自动内缩，无需改调用方）
    const { width, height } = this.scene.scale;
    const insets = getSafeInsets();
    const halfW = Math.max(0, totalW) / 2;
    const minX = Math.max(64, insets.left) + halfW;
    const maxX = width - Math.max(64, insets.right) - halfW;
    const minY = Math.max(36, insets.top) + SLOT_H / 2;
    const maxY = height - Math.max(36, insets.bottom) - SLOT_H / 2;
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
    const x = clamp(this.options.x, Math.min(minX, maxX), Math.max(minX, maxX));
    const y = clamp(this.options.y, Math.min(minY, maxY), Math.max(minY, maxY));
    const container = this.scene.add.container(x, y).setDepth(DEPTH_UI);
    this.container = container;

    const startX = -totalW / 2;
    run.buciCards.forEach((card, i) => {
      const cx = startX + i * (SLOT_W + SLOT_GAP) + SLOT_W / 2;
      this.renderSlot(container, card, cx);
    });
  }

  destroy(): void {
    this.container?.destroy();
    this.container = null;
    this.closeInfoModal();
  }

  private renderSlot(container: Phaser.GameObjects.Container, card: BuCiCard, cx: number): void {
    const rarity = BUCI_RARITY_META[card.rarity];
    const isLegendary = card.rarity === 'legendary';

    const bg = this.scene.add.graphics();
    // 米白纸底（不透明）：卦象图为深墨线条，浅底 + 深墨 → 高对比，图清晰可见
    bg.fillStyle(0xf2e6c8, 0.97);
    bg.fillRoundedRect(cx - SLOT_W / 2, -SLOT_H / 2, SLOT_W, SLOT_H, 8);
    bg.lineStyle(isLegendary ? 2 : 1.2, rarity.border, 1);
    bg.strokeRoundedRect(cx - SLOT_W / 2, -SLOT_H / 2, SLOT_W, SLOT_H, 8);
    container.add(bg);

    // 槽位 116×100：卦象图 56px 居中偏上，卦名 26px 位于下方，角标 26px 位于左右上角
    const img = this.scene.add.image(cx, -14, hexagramImageKey(card.upper, card.lower));
    img.setScale(HEX_DISPLAY / img.width);
    container.add(img);

    container.add(this.scene.add.text(cx, 32, card.name, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#5a3018',
      stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0.5));

    if (card.count > 1) {
      container.add(this.scene.add.text(cx + SLOT_W / 2 - 16, -SLOT_H / 2 + 18, `×${card.count}`, {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#8a5a20',
        stroke: '#fff8ec', strokeThickness: 2,
      }).setOrigin(0.5));
    }

    // 稀有度角标（左上；浅底用加深色）
    container.add(this.scene.add.text(cx - SLOT_W / 2 + 16, -SLOT_H / 2 + 18, rarity.label, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: MARK_ON_PARCHMENT[card.rarity],
      stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0.5));

    // 地图行动卦角标「行」（右上）
    if (isMapAction(card)) {
      container.add(this.scene.add.text(cx + SLOT_W / 2 - 16, -SLOT_H / 2 + 18, '行', {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#a86820',
        stroke: '#fff8ec', strokeThickness: 2,
      }).setOrigin(0.5));
    }

    // 所有卜辞均可点击：弹出卜辞信息窗口
    const zone = this.scene.add.zone(cx, 0, SLOT_W, SLOT_H).setInteractive({ cursor: 'pointer' });
    zone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      this.showInfoModal(card);
    });
    container.add(zone);
  }

  /**
   * 卜辞信息窗口（居中弹窗）。
   * 展示：卦名 + 稀有度角标、卦象图、上下卦/主动被动、效果描述、拥有数量/出售价；
   * 按权限显示「使用」（canUseCard）与「出售」（仅黄金台）按钮。
   * 点击遮罩 / ✕ 关闭；按钮点击先关窗再结算，结算后场景刷新卜辞栏。
   * 弹窗为内容自适应高度，且 Clamp 不超出画布（2400×1080 基准）。
   */
  private showInfoModal(card: BuCiCard): void {
    this.closeInfoModal();

    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const rarity = BUCI_RARITY_META[card.rarity];
    const isActive = card.type === 'active';
    const canUse = this.canUseCard(card);
    const canSell = this.options.context === 'shop';
    const sellPrice = Math.floor(card.price / 2);

    const panelW = 620;
    const padX = 44;
    const contentW = panelW - padX * 2;
    const descLines = this.wrapText(card.desc, contentW, '28px');
    const descH = descLines.length * 38;
    const hasActions = canUse || canSell;

    // 高度自适应（内容自顶向下）：
    //   标题 py+56 → 分隔线 py+104 → 卦象图 py+170（高 120 → 底 +230）
    //   → 上下卦/主动被动标签 py+252 → 描述首行中心 py+292（行高 38）
    //   → 数量行 = 末行后 +16 → 按钮中心 = 底部-58（高 72 → 顶 = 底部-94），gap ≥ 22
    //   → hasActions 时 panelH = 448 + descH；无操作按钮时 380 + descH
    let panelH = hasActions ? 448 + descH : 380 + descH;
    panelH = Math.max(460, Math.min(height - 72, panelH));
    const px = cx - panelW / 2;
    const py = (height - panelH) / 2;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.infoModal = container;
    const close = () => this.closeInfoModal();

    container.add(UIFactory.modalOverlay(this.scene, width, height, close));
    container.add(UIFactory.modalPanel(this.scene, px, py, panelW, panelH, 10));
    // panelZone：拦截面板内点击，防止穿透触发遮罩关闭
    container.add(this.scene.add.zone(px, py, panelW, panelH).setInteractive());

    // 关闭按钮（右上，72×72 热区）
    const closeX = px + panelW - 46;
    const closeY = py + 50;
    container.add(this.scene.add.text(closeX, closeY, '✕', {
      fontSize: '36px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: '#7a5a3a', stroke: '#f5f0e2', strokeThickness: 1,
    }).setOrigin(0.5));
    const closeZone = this.scene.add.zone(closeX, closeY, 72, 72).setInteractive({ cursor: 'pointer' });
    closeZone.on('pointerdown', () => {
      GameAudioManager.playSfx(this.scene, 'sfx_button');
      close();
    });
    container.add(closeZone);

    // 卦名 + 稀有度角标
    const titleText = this.scene.add.text(cx, py + 56, `【${card.name}】`, {
      fontSize: '42px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: '#2a1008', stroke: '#f0e8d8', strokeThickness: 3,
    }).setOrigin(0.5);
    container.add(titleText);
    container.add(this.scene.add.text(cx + titleText.width / 2 + 40, py + 56, rarity.label, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: rarity.mark, stroke: '#f0e8d8', strokeThickness: 2,
    }).setOrigin(0.5));

    // 分隔线
    const divider = this.scene.add.graphics();
    divider.lineStyle(1, 0xd0c4a8, 0.6);
    divider.lineBetween(px + padX, py + 104, px + panelW - padX, py + 104);
    container.add(divider);

    // 卦象图（居中，120 显示）
    const img = this.scene.add.image(cx, py + 170, hexagramImageKey(card.upper, card.lower));
    img.setScale(120 / img.width);
    container.add(img);

    // 上下卦 + 主动/被动徽章
    container.add(this.scene.add.text(cx, py + 252, `上${card.upper} 下${card.lower} · ${isActive ? '主动卦' : '被动卦'}`, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: isActive ? '#8a4a10' : '#4a6a4a', stroke: '#f0e8d8', strokeThickness: 2,
    }).setOrigin(0.5));

    // 效果描述（逐行居中）
    let descY = py + 292;
    for (const line of descLines) {
      container.add(this.scene.add.text(cx, descY, line, {
        fontSize: '28px', fontFamily: FONT_FAMILY, color: '#4a3a22',
        stroke: '#f5f0e2', strokeThickness: 1,
      }).setOrigin(0.5));
      descY += 38;
    }

    // 拥有数量 / 出售价信息行
    const infoText = canSell
      ? `拥有 ×${card.count}  ·  出售价 ${sellPrice} 通宝`
      : `拥有 ×${card.count}`;
    container.add(this.scene.add.text(cx, descY + 16, infoText, {
      fontSize: '28px', fontFamily: FONT_FAMILY, color: '#6a4a2a',
      stroke: '#f5f0e2', strokeThickness: 1,
    }).setOrigin(0.5));

    // 底部操作按钮区
    if (hasActions) {
      const btnY = py + panelH - 58;
      const btnStyle: Phaser.Types.GameObjects.Text.TextStyle = {
        fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
        color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3,
      };
      if (canUse && canSell) {
        container.add(UIFactory.button(this.scene, cx - 130, btnY, '▶', '使 用', () => {
          GameAudioManager.playSfx(this.scene, 'sfx_button');
          this.closeInfoModal();
          this.doUse(card);
        }, { w: 200, h: 72, textStyle: btnStyle }));
        container.add(UIFactory.button(this.scene, cx + 130, btnY, '✕', `出售 ${sellPrice}`, () => {
          GameAudioManager.playSfx(this.scene, 'sfx_button');
          this.closeInfoModal();
          this.doSell(card);
        }, {
          w: 200, h: 72,
          textStyle: { ...btnStyle, color: '#ffdf80' },
        }));
      } else if (canUse) {
        container.add(UIFactory.button(this.scene, cx, btnY, '▶', '使 用', () => {
          GameAudioManager.playSfx(this.scene, 'sfx_button');
          this.closeInfoModal();
          this.doUse(card);
        }, { w: 200, h: 72, textStyle: btnStyle }));
      } else if (canSell) {
        container.add(UIFactory.button(this.scene, cx, btnY, '✕', `出售 ${sellPrice}`, () => {
          GameAudioManager.playSfx(this.scene, 'sfx_button');
          this.closeInfoModal();
          this.doSell(card);
        }, {
          w: 200, h: 72,
          textStyle: { ...btnStyle, color: '#ffdf80' },
        }));
      }
    }
  }

  private closeInfoModal(): void {
    this.infoModal?.destroy();
    this.infoModal = null;
  }

  /** 使用权限：地图行动卦仅地图可用；其余按上下文 + usage */
  private canUseCard(card: BuCiCard): boolean {
    if (isMapAction(card)) {
      return this.options.context === 'map' && !!this.options.onMapAction;
    }
    if (this.options.context === 'map') return false;
    if (this.options.context === 'shop') return card.usage.includes('shop');
    // battle
    return !!this.options.battleActivePhase && card.usage.includes('battle');
  }

  private doUse(card: BuCiCard): void {
    const run = RunManager.getRun();
    if (!run) return;
    const effect = card.effect;

    // 地图行动卦：交由场景弹节点选择/推进层数，成功后场景消耗卦象
    if (isMapAction(card)) {
      if (!this.options.onMapAction) {
        this.showToast('当前场景无法使用');
        return;
      }
      this.refresh();
      this.options.onMapAction(card);
      return;
    }
    // 泽火革：替换一件商品，由黄金台场景弹商品选择
    if (effect.kind === 'replace_shop_item') {
      if (this.options.context !== 'shop' || !this.options.onReplaceShopItem) {
        this.showToast('仅可在黄金台使用');
        return;
      }
      this.refresh();
      this.options.onReplaceShopItem(card);
      return;
    }
    // 天风姤：移除角色（已有选人弹窗）
    if (effect.kind === 'remove_character') {
      if (run.roster.length === 0) {
        this.showToast('无角色牌，无法使用');
        return;
      }
      this.showCharacterPicker(card);
      return;
    }
    // 牌库交互类主动：选牌弹窗
    if (effect.kind === 'remove_card_heal') {
      if (run.cardPool.length === 0) {
        this.showToast('牌库无牌，无法使用');
        return;
      }
      this.showCardPicker(card, '选择要移除的牌（山泽损）', 1, run.cardPool, (uids) => {
        const desc = resolveRemoveCardHeal(run, uids[0]!);
        if (desc) this.afterResolve(`【${card.name}】${desc}`);
      });
      return;
    }
    if (effect.kind === 'remove_cards_for_tongbao') {
      if (run.cardPool.length === 0) {
        this.showToast('牌库无牌，无法使用');
        return;
      }
      this.showCardPicker(card, '选择要移除的牌（巽为风，可多选）', 3, run.cardPool, (uids) => {
        const desc = resolveRemoveCardsForTongbao(run, uids);
        if (desc) this.afterResolve(`【${card.name}】${desc}`);
      });
      return;
    }
    if (effect.kind === 'copy_card_to_pool') {
      if (run.cardPool.length === 0) {
        this.showToast('牌库无牌，无法使用');
        return;
      }
      this.showCardPicker(card, '选择要复制的牌（风火家人）', 1, run.cardPool, (uids) => {
        const desc = resolveCopyCardToPool(run, uids[0]!);
        if (desc) this.afterResolve(`【${card.name}】${desc}`);
      });
      return;
    }
    if (effect.kind === 'grant_seal_to_pool') {
      if (run.cardPool.length === 0) {
        this.showToast('牌库无牌，无法使用');
        return;
      }
      // 随机抽 candidates 张候选，玩家从中选 pick 张赐玄武印
      const candidates = [...run.cardPool].sort(() => Math.random() - 0.5).slice(0, effect.candidates);
      this.showCardPicker(card, '选择赐玄武印的牌（坤为地）', effect.pick, candidates, (uids) => {
        const desc = resolveGrantSealToPool(run, uids);
        if (desc) this.afterResolve(`【${card.name}】${desc}`);
      });
      return;
    }
    // 纯数值类主动（乾为天 / 天地否 / 离为火 等）
    const desc = useSimpleActive(run, card.id);
    if (desc === null) {
      this.showToast('当前无法使用');
      return;
    }
    this.afterResolve(`【${card.name}】${desc}`);
  }

  private doSell(card: BuCiCard): void {
    const run = RunManager.getRun();
    if (!run) return;
    const refund = sellBuci(run, card.id);
    if (refund <= 0) return;
    RunManager.save();
    this.refresh();
    this.options.onStateChanged();
    this.showToast(`出售【${card.name}】 +${refund} 通宝`);
  }

  /** 交互/数值类主动结算后的统一收尾 */
  private afterResolve(message: string): void {
    const run = RunManager.getRun();
    if (!run) return;
    RunManager.save();
    this.refresh();
    this.options.onStateChanged();
    this.showToast(message);
  }

  /** 天风姤：列出阵容角色供玩家选择移除（最多 5 列，6-10 人自动换行，面板随行数加高） */
  private showCharacterPicker(card: BuCiCard): void {
    const run = RunManager.getRun();
    if (!run) return;
    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const n = run.roster.length;
    const cols = Math.min(Math.max(1, n), 5);
    const rows = Math.ceil(n / 5);
    // 5 列：4*150 + 两侧各 100 = 800；1-4 人保持 720 宽居中。
    // 一行：标题 py+46 / 头像中心 py+170(±42) / 名字 py+238(±18)，panelH=320（底留 64）。
    // 两行：第二行头像中心 py+360 / 名字底 py+446，panelH=510（底留 64）。
    const panelW = Math.max(720, (cols - 1) * 150 + 200);
    const panelH = rows <= 1 ? 320 : 510;
    const px = (width - panelW) / 2;
    const py = (height - panelH) / 2;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    container.add(UIFactory.modalOverlay(this.scene, width, height, () => {
      container.destroy();
    }));
    container.add(UIFactory.modalPanel(this.scene, px, py, panelW, panelH, 10));
    // 面板拦截点击
    container.add(this.scene.add.zone(px, py, panelW, panelH).setOrigin(0).setInteractive());
    container.add(this.scene.add.text(cx, py + 46, '选择要移除的角色（天风姤）', {
      fontSize: '36px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010',
      stroke: '#f0e8d8', strokeThickness: 3,
    }).setOrigin(0.5));

    const avatarSize = 84;
    const stride = 150;
    const strideY = 190;
    const firstAy = py + 170;
    let chosen = false;
    run.roster.forEach((id, i) => {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const ax = cx + (col - (cols - 1) / 2) * stride;
      const ay = firstAy + row * strideY;
      const bg = this.scene.add.graphics();
      bg.fillStyle(0x2a1508, 1);
      bg.fillRoundedRect(ax - avatarSize / 2, ay - avatarSize / 2, avatarSize, avatarSize, 8);
      container.add(bg);
      const img = this.scene.add.image(ax, ay, `char_${id}`);
      img.setScale(avatarSize / AVATAR_SOURCE_SIZE);
      container.add(img);
      container.add(this.scene.add.text(ax, ay + avatarSize / 2 + 26, PLAYER_CHARACTERS[id].name, {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#2a1008',
        stroke: '#f0e8d8', strokeThickness: 2,
      }).setOrigin(0.5));

      // 触控热区覆盖头像 + 名字（84×132 ≥ 72×72）
      const zone = this.scene.add.zone(ax, ay + 8, avatarSize, avatarSize + 48).setInteractive({ cursor: 'pointer' });
      zone.on('pointerdown', () => {
        if (chosen) return;
        chosen = true;
        zone.disableInteractive();
        GameAudioManager.playSfx(this.scene, 'sfx_button');
        container.destroy();
        const desc = resolveRemoveCharacter(run, id as PlayerCharacterId);
        if (desc) this.afterResolve(`【${card.name}】${desc}`);
      });
      container.add(zone);
    });
  }

  /**
   * 通用牌库选牌弹窗（山泽损/巽为风/风火家人/坤为地）。
   * 每页 2 行 × 5 列（10 张），超过 10 张使用「上一页/下一页」翻页，全部候选均可选；
   * 多选跨页保留；面板尺寸随实际列数/行数/页数计算，最高 638px（有翻页时 722px）。
   */
  private showCardPicker(
    card: BuCiCard,
    title: string,
    max: number,
    candidates: Card[],
    onConfirm: (uids: string[]) => void,
  ): void {
    const { width, height } = this.scene.scale;
    const scene = this.scene;
    const cx = width / 2;
    const perPage = 10;
    if (candidates.length === 0) return;

    const pageCount = Math.max(1, Math.ceil(candidates.length / perPage));
    const firstPageSize = Math.min(perPage, candidates.length);
    const cols = Math.min(firstPageSize, 5);
    const maxRows = Math.min(2, Math.max(1, Math.ceil(firstPageSize / 5)));
    const cellW = 150;
    const cellH = 190;
    const panelW = cols * cellW + 120;
    const gridTopRel = 130;
    const gridBottomRel = gridTopRel + maxRows * cellH;
    const navExtra = pageCount > 1 ? 84 : 0;
    const panelH = gridBottomRel + navExtra + (max > 1 ? 128 : 44);
    const px = (width - panelW) / 2;
    const py = (height - panelH) / 2;

    let page = 0;
    let locked = false;
    const selected = new Set<string>();
    const bgMap = new Map<string, Phaser.GameObjects.Graphics>();

    const container = scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    const close = () => {
      if (!container.active) return;
      container.destroy();
      this.refresh();
    };
    container.add(UIFactory.modalOverlay(scene, width, height, close));
    container.add(UIFactory.modalPanel(scene, px, py, panelW, panelH, 10));
    // panelZone：拦截面板内点击，防止穿透触发遮罩关闭
    container.add(scene.add.zone(px, py, panelW, panelH).setOrigin(0).setInteractive());

    container.add(scene.add.text(cx, py + 50, title, {
      fontSize: '34px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010',
      stroke: '#f0e8d8', strokeThickness: 3,
    }).setOrigin(0.5));
    if (max > 1) {
      container.add(scene.add.text(cx, py + 96, `最多选择 ${max} 张（可跨页选择）`, {
        fontSize: '28px', fontFamily: FONT_FAMILY, color: '#6a4a2a',
        stroke: '#f0e8d8', strokeThickness: 2,
      }).setOrigin(0.5));
    }

    const gridLayer = scene.add.container(0, 0);
    container.add(gridLayer);

    let pageText: Phaser.GameObjects.Text;
    let prevBtn: Phaser.GameObjects.Container;
    let nextBtn: Phaser.GameObjects.Container;
    const renderPage = (): void => {
      const pageStart = page * perPage;
      const shown = candidates.slice(pageStart, pageStart + perPage);
      gridLayer.removeAll(true);
      bgMap.clear();

      shown.forEach((c, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        const ax = px + 60 + col * cellW + cellW / 2;
        const ay = py + gridTopRel + row * cellH + cellH / 2;
        const isSel = () => selected.has(c.uid);
        const draw = () => {
          const g = scene.add.graphics();
          g.fillStyle(0x2a1508, 1);
          g.fillRoundedRect(ax - cellW / 2, ay - cellH / 2, cellW, cellH, 10);
          g.lineStyle(isSel() ? 3 : 1.5, isSel() ? 0xe8b040 : 0x6a4a2a, 1);
          g.strokeRoundedRect(ax - cellW / 2, ay - cellH / 2, cellW, cellH, 10);
          gridLayer.add(g);
          bgMap.set(c.uid, g);
        };
        draw();

        gridLayer.add(scene.add.text(ax, ay - 32, cardGlyph(c), {
          fontSize: '40px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
          color: !c.suit ? '#ffd98a' : (c.suit === 'spade' || c.suit === 'club' ? '#c8c8d8' : '#e06a6a'),
          stroke: '#1a0800', strokeThickness: 3,
        }).setOrigin(0.5));
        gridLayer.add(scene.add.text(ax, ay + 22, `点数 ${c.score}`, {
          fontSize: '28px', fontFamily: FONT_FAMILY, color: '#e8e2d2', stroke: '#1a0800', strokeThickness: 2,
        }).setOrigin(0.5));
        if (c.seal) {
          gridLayer.add(scene.add.text(ax, ay + 58, c.seal === 'xuanwu' ? '玄印' : '四印', {
            fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffb060',
            stroke: '#1a0800', strokeThickness: 2,
          }).setOrigin(0.5));
        }

        const zone = scene.add.zone(ax, ay, cellW, cellH).setInteractive({ cursor: 'pointer' });
        zone.on('pointerdown', () => {
          if (locked) return;
          GameAudioManager.playSfx(scene, 'sfx_button');
          if (max === 1) {
            locked = true;
            zone.disableInteractive();
            container.destroy();
            onConfirm([c.uid]);
            return;
          }
          if (selected.has(c.uid)) {
            selected.delete(c.uid);
          } else if (selected.size < max) {
            selected.add(c.uid);
          }
          bgMap.get(c.uid)?.destroy();
          draw();
        });
        gridLayer.add(zone);
      });

      if (pageText) pageText.setText(`${page + 1} / ${pageCount}`);
      if (prevBtn) prevBtn.setAlpha(page > 0 ? 1 : 0.4);
      if (nextBtn) nextBtn.setAlpha(page < pageCount - 1 ? 1 : 0.4);
    };

    if (pageCount > 1) {
      const navY = py + gridBottomRel + 44;
      prevBtn = UIFactory.button(scene, cx - 170, navY, '◀', '上一页', () => {
        if (page <= 0) return;
        page -= 1;
        renderPage();
      }, {
        w: 190, h: 68,
        textStyle: { fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 2 },
      });
      nextBtn = UIFactory.button(scene, cx + 170, navY, '▶', '下一页', () => {
        if (page >= pageCount - 1) return;
        page += 1;
        renderPage();
      }, {
        w: 190, h: 68,
        textStyle: { fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 2 },
      });
      pageText = scene.add.text(cx, navY, '', {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#4a3018',
      }).setOrigin(0.5);
      container.add([prevBtn, pageText, nextBtn]);
    }

    if (max > 1) {
      const btnY = py + panelH - 60;
      container.add(UIFactory.button(scene, cx - 130, btnY, '✓', '确 定', () => {
        if (selected.size === 0) return;
        GameAudioManager.playSfx(scene, 'sfx_button');
        container.destroy();
        onConfirm([...selected]);
      }, {
        w: 200, h: 72,
        textStyle: { fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0', stroke: '#2a1008', strokeThickness: 3 },
      }));
      container.add(UIFactory.button(scene, cx + 130, btnY, '✕', '取 消', close, {
        w: 200, h: 72,
        textStyle: { fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf80', stroke: '#2a1008', strokeThickness: 3 },
      }));
    }

    renderPage();
  }

  /** 短暂浮动提示 */
  private showToast(message: string): void {
    const { width, height } = this.scene.scale;
    const txt = this.scene.add.text(width / 2, height * 0.30, message, {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffd700',
      stroke: '#1a0800', strokeThickness: 4,
    }).setOrigin(0.5).setAlpha(0).setDepth(DEPTH_OVERLAY);
    this.scene.tweens.add({
      targets: txt,
      alpha: { from: 0, to: 1 },
      duration: 160,
      yoyo: true,
      hold: 900,
      onComplete: () => txt.destroy(),
    });
  }

  /** 按宽度换行（用于效果描述多行居中显示） */
  private wrapText(text: string, maxWidth: number, fontSize: string): string[] {
    const lines: string[] = [];
    let currentLine = '';

    const measureText = this.scene.add.text(0, 0, '', { fontSize, fontFamily: FONT_FAMILY });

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
