import Phaser from 'phaser';
import { PLAYER_CHARACTERS } from '../models/Character';
import type { PlayerCharacterId } from '../models/Character';
import {
  ROSTER_MAX,
  getBuciMods,
  hexagramImageKey,
  BUCI_RARITY_META,
  type BuCiCard,
} from '../models/RunState';
import type { Card } from '../models/Card';
import * as RunManager from '../models/RunManager';
import type { ShopBlockReason, ShopItem } from '../models/Shop';
import {
  generateShopStock,
  purchase,
  effectiveRefreshPrice,
  shopPurchaseBlockReason,
  isPatternBoostBuci,
  isBattleBuffBuci,
} from '../models/Shop';
import { applyShopEnterHooks, consumeActiveBuci } from '../engine/BuciEffects';
import { UIFactory } from '../utils/UIFactory';
import { createPokerCardVisual } from '../utils/CardVisual';
import { GameAudioManager } from '../utils/GameAudioManager';
import { SEAL_LABELS, SEAL_DESCRIPTIONS } from '../models/FourSeal';
import {
  FONT_FAMILY,
  AVATAR_SOURCE_SIZE,
  CARD_H as POKER_CARD_H,
  DEPTH_OVERLAY,
  DEPTH_UI,
} from '../constants/Layout';
import { BuciBarManager } from './managers/BuciBarManager';
import { ShopDetailModal, SHOP_BLOCK_REASON_LABEL } from './managers/ShopDetailModal';
import { applyAnimationSpeed } from '../settings/GameSettings';
import { SAFE_EDGE_X_BASE, getSafeInsets, type SafeInsets } from '../utils/SafeArea';
import {
  SHOP_REBATE_COLOR_ON_DARK,
  punctuationSafeWrapWidth,
  reflowLineStartPunctuation,
  shopCardActionLabel,
  shopPriceView,
} from '../utils/shopPresentation';

// ── 布局常量（画布 2400×1080，坐标区间自检见各段注释） ──
/** 商品卡宽度：4×520 + 3×40 = 2200，居中后两侧各留 100px（≥80 安全边距） */
const CARD_W = 520;
const CARD_GAP = 40;
/** 顶栏：标题 y=48 / 副标题 y=104 / 三枚数据 pill 中心 y=72；底部分隔线 y=142 */
const TOP_DIVIDER_Y = 142;
/** 卜辞栏专区 y ∈ [152, 268]（槽位 100 高，中心 y=210，上下各留 8px 内边距）；底边 268 + gap 14 → 卡片顶 282 */
const BUCI_ZONE_TOP = 152;
const BUCI_ZONE_H = 116;
const BUCI_ZONE_BOTTOM = BUCI_ZONE_TOP + BUCI_ZONE_H;
/** 商品卡顶部 y=282；底部 = 底栏按钮顶 - 12（按钮高 72、中心 y=1004 → 卡片底 956，高 674） */
const CARD_TOP = BUCI_ZONE_BOTTOM + 14;
const ACTION_BTN_H = 72;
const BOTTOM_BAR_MIN_SAFE = 40;
const ACTION_GAP_ABOVE_BAR = 12;
const CARD_PAD_X = 20;
const CARD_RADIUS = 16;
/** 扑克牌商品展示倍率（180×252 基准 ×1.45 → 261×365），留出牌面说明与价格行间距 */
const SHOP_CARD_SCALE = 1.45;
/** 顶栏通宝铜钱图标显示尺寸 */
const HEADER_COIN_DISPLAY = 44;

interface ShopLayout {
  width: number;
  height: number;
  cx: number;
  insets: SafeInsets;
  sideSafe: number;
  cardW: number;
  cardGap: number;
  cardTop: number;
  cardBottom: number;
  cardH: number;
  cardCy: number;
  /** 底栏按钮中心 y（刷新 / 离开 / toast 共用同一水平线；不与卡片重叠） */
  bottomBarY: number;
  /** 卡片内价格行中心 y */
  priceY: number;
  /** 卡片内按钮行中心 y */
  btnY: number;
  btnH: number;
  /** 卜辞栏槽位中心 y */
  buciY: number;
  destinyCx: number;
  rosterCx: number;
}

interface CharacterTierMeta {
  label: string;
  border: number;
  mark: string;
  bg: number;
}

/** 角色价格档位展示（只做展示，不改定价数据）：45「良」蓝 / 75「珍」紫 / 105+「传」金 / 负价「奇」墨绿金 */
function characterTierMeta(price: number): CharacterTierMeta {
  if (price < 0) return { label: '奇', border: 0x6a9a4a, mark: SHOP_REBATE_COLOR_ON_DARK, bg: 0x14280e };
  if (price <= 45) return { label: '良', border: 0x3f8fd6, mark: '#8fd0ff', bg: 0x10283f };
  if (price <= 75) return { label: '珍', border: 0x8a4fd8, mark: '#d2b0ff', bg: 0x2a1445 };
  return { label: '传', border: 0xd4a017, mark: '#ffd98a', bg: 0x3a2808 };
}

type ButtonVariant = 'primary' | 'secondary' | 'disabled';

/**
 * 黄金台商店：4 件商品（角色 / 卜辞 / 扑克牌 / 天命回复），每件限购一次。
 * 状态来源全部为 RunManager；离开时 settleNodeClear 结算节点后回 MapScene。
 *
 * 区域划分（2400×1080 基准，getLayout() 统一计算）：
 * - 顶栏 y ∈ [0, 142]：标题 + 副标题（左）、天命 pill（左中）、通宝（中）、阵容（右）；
 * - 卜辞栏专区 y ∈ [152, 268]：标签 + BuciBarManager（x = cx + 62，槽位 y ∈ [160, 260]）；
 * - 商品卡 y ∈ [282, 956]（高 674）：4 张横排 520 宽、间距 40；
 * - 底部操作栏：按钮 y ∈ [968, 1040]（中心 1004）：刷新（左）、离开（右）、toast（中）。
 */
export class ShopScene extends Phaser.Scene {
  private nodeId = '';
  private stock: ShopItem[] = [];
  private purchased: Set<number> = new Set();
  private refreshCount = 0;

  private stockContainer: Phaser.GameObjects.Container | null = null;
  private refreshButton: Phaser.GameObjects.Container | null = null;
  private leaveButton: Phaser.GameObjects.Container | null = null;
  private destinyText: Phaser.GameObjects.Text | null = null;
  private tongbaoText: Phaser.GameObjects.Text | null = null;
  private tongbaoIcon: Phaser.GameObjects.Image | null = null;
  private tongbaoGroup: Phaser.GameObjects.Container | null = null;
  private rosterText: Phaser.GameObjects.Text | null = null;
  private buciHint: Phaser.GameObjects.Text | null = null;
  private buciBar: BuciBarManager | null = null;
  private replaceModal: Phaser.GameObjects.Container | null = null;
  private detailModal: ShopDetailModal | null = null;
  private toast: Phaser.GameObjects.Container | null = null;
  private toastTween: Phaser.Tweens.Tween | null = null;

  private lastTongbao: number | null = null;
  private lastDestiny: number | null = null;
  private lastRosterLen: number | null = null;
  private justBoughtIndex: number | null = null;

  constructor() {
    super({ key: 'ShopScene' });
  }

  init(data: { nodeId: string }): void {
    this.nodeId = data.nodeId;
  }

  /**
   * 重置全部可变状态（AGENTS.md 状态重置规范：create() 第一行调用）。
   * 新增字段（detailModal / toast / leaveButton / 统计缓存等）都在此销毁并置空。
   */
  private resetSceneState(): void {
    this.stock = [];
    this.purchased = new Set();
    this.refreshCount = 0;

    this.stockContainer?.destroy();
    this.stockContainer = null;
    this.refreshButton?.destroy();
    this.refreshButton = null;
    this.leaveButton?.destroy();
    this.leaveButton = null;

    this.detailModal?.destroy();
    this.detailModal = null;
    this.replaceModal?.destroy();
    this.replaceModal = null;
    this.buciBar?.destroy();
    this.buciBar = null;
    this.toastTween?.stop();
    this.toastTween = null;
    this.toast?.destroy();
    this.toast = null;

    this.destinyText = null;
    this.tongbaoText = null;
    this.tongbaoIcon = null;
    this.tongbaoGroup = null;
    this.rosterText = null;
    this.buciHint = null;

    this.lastTongbao = null;
    this.lastDestiny = null;
    this.lastRosterLen = null;
    this.justBoughtIndex = null;

    this.tweens.killAll();
  }

  create(): void {
    this.resetSceneState();
    applyAnimationSpeed(this);

    if (!RunManager.getRun()) {
      RunManager.startNewRun();
    }
    const run = RunManager.getRun()!;
    // 进店卦象（一次性触发并结算）：水风井/泽雷随/雷风恒/风山渐/水地比
    applyShopEnterHooks(run);
    this.stock = generateShopStock(run, Math.random);
    // generateShopStock 会消耗 nextShopDiscount / sealChanceUp 等一次性修饰；
    // 必须在其后存档，否则购买前刷新页面重进商店可重复白嫖折扣。
    RunManager.save();

    const layout = this.getLayout();
    const { width, height } = layout;

    this.cameras.main.fadeIn(300);
    UIFactory.darkBgWithBorder(this, width, height, 8);

    this.buildHeader(layout);
    this.buildBuciZone(layout);
    this.buildStock();
    this.buildBottomBar(layout);

    GameAudioManager.init(this);
    GameAudioManager.unlock(this);
    GameAudioManager.playBgm(this, 'bgm_menu', { loop: true });
  }

  // ── 布局计算（唯一坐标来源，供卡片 / 底栏 / toast 共用） ──

  private getLayout(): ShopLayout {
    const { width, height } = this.scale;
    const insets = getSafeInsets();
    const sideSafe = Math.max(SAFE_EDGE_X_BASE, insets.left, insets.right);
    const cardGap = CARD_GAP;
    const maxCardW = Math.floor((width - sideSafe * 2 - cardGap * 3) / 4);
    const cardW = Math.max(360, Math.min(CARD_W, maxCardW));

    const bottomSafe = Math.max(BOTTOM_BAR_MIN_SAFE, insets.bottom);
    const bottomBarY = height - bottomSafe - ACTION_BTN_H / 2;
    const cardBottom = bottomBarY - ACTION_BTN_H / 2 - ACTION_GAP_ABOVE_BAR;
    const cardH = Math.max(480, cardBottom - CARD_TOP);

    return {
      width,
      height,
      cx: width / 2,
      insets,
      sideSafe,
      cardW,
      cardGap,
      cardTop: CARD_TOP,
      cardBottom,
      cardH,
      cardCy: CARD_TOP + cardH / 2,
      bottomBarY,
      priceY: CARD_TOP + cardH - 128,
      btnY: CARD_TOP + cardH - 54,
      btnH: ACTION_BTN_H,
      buciY: BUCI_ZONE_TOP + BUCI_ZONE_H / 2,
      destinyCx: Math.max(sideSafe + 590, width / 2 - 600),
      rosterCx: width - sideSafe - 24 - 110,
    };
  }

  // ── 顶栏：标题 / 副标题 / 天命 / 通宝 / 阵容 ──

  private buildHeader(layout: ShopLayout): void {
    const { cx, sideSafe, destinyCx, rosterCx } = layout;

    this.add.text(sideSafe + 26, 48, '黄 金 台', {
      fontSize: '58px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf90',
      stroke: '#3a2010', strokeThickness: 5,
    }).setOrigin(0, 0.5);
    this.add.text(sideSafe + 30, 104, '招贤纳士 · 卜辞问天 · 宝器添筹', {
      fontSize: '26px', fontFamily: FONT_FAMILY, color: '#d8b97c',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0, 0.5);

    // 天命 pill（左中）：x ∈ [destinyCx-140, destinyCx+140]，y ∈ [38, 106]
    this.drawPill(null, destinyCx, 72, 280, 68, 0x1a0d06, 0.78, 0xc8a050, 0.55);
    this.destinyText = this.add.text(destinyCx, 72, '', {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe3b0',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0.5);

    // 通宝 pill（中）：x ∈ [cx-130, cx+130]，y ∈ [34, 110]；铜钱图标 + 数字（42px）
    this.drawPill(null, cx, 72, 260, 76, 0x1a0d06, 0.78, 0xd4a843, 0.75);
    this.tongbaoGroup = this.add.container(cx, 72);
    const coin = this.add.image(0, 0, 'node_tongbao').setOrigin(0, 0.5);
    coin.setScale(HEADER_COIN_DISPLAY / coin.width);
    this.tongbaoIcon = coin;
    this.tongbaoText = this.add.text(0, 0, '', {
      fontSize: '42px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9b0',
      stroke: '#1a0800', strokeThickness: 3,
    }).setOrigin(0, 0.5);
    this.tongbaoGroup.add([coin, this.tongbaoText]);

    // 阵容 pill（右）：x ∈ [width-sideSafe-244, width-sideSafe-24]
    this.drawPill(null, rosterCx, 72, 220, 68, 0x1a0d06, 0.78, 0xc8a050, 0.55);
    this.rosterText = this.add.text(rosterCx, 72, '', {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf80',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0.5);

    UIFactory.divider(this, cx, TOP_DIVIDER_Y, 300);
    this.refreshStatus();
  }

  /** 刷新顶栏数值；数值变化时脉冲高亮（通宝 / 天命 / 阵容） */
  private refreshStatus(): void {
    const run = RunManager.getRun();
    if (!run) return;
    this.destinyText?.setText(`❤ 天命 ${run.destiny}/${run.destinyMax}`);
    this.tongbaoText?.setText(`${run.tongbao}`);
    if (this.tongbaoIcon && this.tongbaoText) {
      const coinW = this.tongbaoIcon.displayWidth;
      const gap = 10;
      const total = coinW + gap + this.tongbaoText.width;
      this.tongbaoIcon.x = -total / 2;
      this.tongbaoText.x = -total / 2 + coinW + gap;
    }
    this.rosterText?.setText(`阵容 ${run.roster.length}/${ROSTER_MAX}`);
    this.buciHint?.setVisible(run.buciCards.length === 0);

    if (this.lastTongbao !== null && this.lastTongbao !== run.tongbao) this.pulse(this.tongbaoGroup);
    if (this.lastDestiny !== null && this.lastDestiny !== run.destiny) this.pulse(this.destinyText);
    if (this.lastRosterLen !== null && this.lastRosterLen !== run.roster.length) this.pulse(this.rosterText);

    this.lastTongbao = run.tongbao;
    this.lastDestiny = run.destiny;
    this.lastRosterLen = run.roster.length;
  }

  private pulse(target: Phaser.GameObjects.Text | Phaser.GameObjects.Container | null): void {
    if (!target) return;
    this.tweens.killTweensOf(target);
    target.setScale(1);
    this.tweens.add({
      targets: target,
      scaleX: 1.22, scaleY: 1.22,
      duration: 150, yoyo: true, ease: 'Sine.easeOut',
      onComplete: () => {
        if (target.active) target.setScale(1);
      },
    });
  }

  // ── 卜辞栏专区（独立于卡片区，不与顶部/卡片重叠） ──

  private buildBuciZone(layout: ShopLayout): void {
    const { cx, buciY } = layout;
    const zoneW = 660;
    const plate = this.add.graphics();
    plate.fillStyle(0x140b05, 0.6);
    plate.fillRoundedRect(cx - zoneW / 2, BUCI_ZONE_TOP, zoneW, BUCI_ZONE_H, 16);
    plate.lineStyle(1.5, 0x5a4030, 0.65);
    plate.strokeRoundedRect(cx - zoneW / 2, BUCI_ZONE_TOP, zoneW, BUCI_ZONE_H, 16);

    // 标签：x ∈ [cx-304, cx-220]
    this.add.text(cx - zoneW / 2 + 26, buciY, '卜辞栏', {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#d8b97c',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0, 0.5);

    // 空栏提示（有卜辞时由 refreshStatus 隐藏；槽位区中心 cx+62，宽 ≤376）
    this.buciHint = this.add.text(cx + 62, buciY, '尚未持有卜辞', {
      fontSize: '26px', fontFamily: FONT_FAMILY, color: '#8a7658',
    }).setOrigin(0.5);

    // 已有槽位：3 格 × 116 + 2 × 14 = 376 → x ∈ [cx-126, cx+250]，y ∈ [154, 254]
    this.buciBar = new BuciBarManager(this, {
      x: cx + 62,
      y: buciY,
      context: 'shop',
      onReplaceShopItem: (card) => this.replaceShopItem(card),
      onStateChanged: () => {
        this.refreshStatus();
        this.buildStock();
        this.buildRefreshButton();
      },
    });
    this.buciBar.refresh();

    const run = RunManager.getRun();
    this.buciHint.setVisible(!run || run.buciCards.length === 0);
  }

  // ── 底栏：刷新（左）/ 离开（右）/ toast（中） ──

  private buildBottomBar(layout: ShopLayout): void {
    const { width, sideSafe, bottomBarY } = layout;
    this.leaveButton = this.createActionButton(
      null,
      width - sideSafe - 24 - 180,
      bottomBarY,
      360,
      ACTION_BTN_H,
      '◂ 离开黄金台',
      'primary',
      () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        this.leave();
      },
      32,
    );
    this.buildRefreshButton();
  }

  /** 刷新按钮：显示「刷新 N 通宝」（免费时显示「刷新（免费）」）；通宝不足灰显但点击给出提示 */
  private buildRefreshButton(): void {
    this.refreshButton?.destroy();
    this.refreshButton = null;
    const run = RunManager.getRun();
    if (!run) return;
    const layout = this.getLayout();
    const price = effectiveRefreshPrice(run, this.refreshCount);
    const affordable = run.tongbao >= price;
    const label = price <= 0 ? '⟳ 刷新（免费）' : `⟳ 刷新 ${price} 通宝`;
    this.refreshButton = this.createActionButton(
      null,
      layout.sideSafe + 24 + 170,
      layout.bottomBarY,
      340,
      ACTION_BTN_H,
      label,
      affordable ? 'secondary' : 'disabled',
      () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        this.refreshStock();
      },
      30,
    );
  }

  /** 花通宝重新生成 4 件商品；刷新价随次数递增（雷风恒固定 / 水山蹇免费次数优先抵扣） */
  private refreshStock(): void {
    const run = RunManager.getRun();
    if (!run) return;
    const price = effectiveRefreshPrice(run, this.refreshCount);
    if (run.tongbao < price) {
      this.showToast('通宝不足，无法刷新');
      return;
    }
    run.tongbao -= price;
    const mods = getBuciMods(run);
    if (mods.freeRefreshCount > 0) {
      // 免费次数抵扣一次（本次刷新免费）
      run.buciMods = { ...mods, freeRefreshCount: mods.freeRefreshCount - 1 };
    }
    if (mods.refreshFixed !== null) {
      // 雷风恒：刷新价固定只作用于一次刷新，刷新后清除
      run.buciMods = { ...getBuciMods(run), refreshFixed: null };
    }
    this.refreshCount += 1;
    this.stock = generateShopStock(run, Math.random);
    this.purchased.clear();
    RunManager.save();
    this.closeDetailModal();
    this.buildStock();
    this.buciBar?.refresh();
    this.refreshStatus();
    this.buildRefreshButton();
    this.showToast(price > 0 ? `已刷新黄金台商品（-${price} 通宝）` : '已刷新黄金台商品（免费）');
  }

  // ── 商品区 ──

  private buildStock(): void {
    // 重建前停止卡片上仍在进行的 hover / 印章 tween，避免残留 tween 操作已销毁对象
    if (this.stockContainer) this.tweens.killTweensOf(this.stockContainer.list);
    this.stockContainer?.destroy();
    this.stockContainer = null;
    if (this.stock.length === 0) return;

    const layout = this.getLayout();
    const n = this.stock.length;
    const totalW = n * layout.cardW + (n - 1) * layout.cardGap;
    const startX = (layout.width - totalW) / 2;
    const container = this.add.container(0, 0);
    this.stockContainer = container;

    const animateIndex = this.justBoughtIndex;
    this.justBoughtIndex = null;
    this.stock.forEach((item, i) => {
      const cx = startX + i * (layout.cardW + layout.cardGap) + layout.cardW / 2;
      this.createItemCard(container, item, i, cx, layout, i === animateIndex);
    });
  }

  private createItemCard(
    container: Phaser.GameObjects.Container,
    item: ShopItem,
    index: number,
    cx: number,
    layout: ShopLayout,
    animateStamp: boolean,
  ): void {
    const run = RunManager.getRun();
    if (!run) return;
    const { cardW, cardH, cardTop, cardCy, priceY, btnY, btnH } = layout;
    const top = cardTop;
    const bought = this.purchased.has(index);
    const blockReason = bought ? null : shopPurchaseBlockReason(run, item);

    // 卡框：角色按价格档位 / 卜辞按稀有度 / 带印扑克牌金框 / 回复暗红框
    let borderColor = 0x7a5a38;
    if (item.kind === 'character') borderColor = characterTierMeta(item.price).border;
    else if (item.kind === 'buci') borderColor = BUCI_RARITY_META[item.buci.rarity].border;
    else if (item.kind === 'card' && item.card.seal) borderColor = 0xd4a017;
    else if (item.kind === 'heal') borderColor = 0xb05a48;
    this.drawCardFrame(container, cx, cardCy, cardW, cardH, borderColor);

    // 点按卡面打开详情（覆盖卡面内容区 [top, btnTop-4]，不进入按钮行，避免与按钮抢点击）
    const btnTop = btnY - btnH / 2;
    const zoneH = btnTop - 4 - top;
    const cardZone = this.add.zone(cx, top + zoneH / 2, cardW, zoneH).setInteractive({ cursor: 'pointer' });
    cardZone.on('pointerdown', () => {
      if (this.replaceModal || this.detailModal) return;
      GameAudioManager.playSfx(this, 'sfx_button');
      this.openDetail(index);
    });
    container.add(cardZone);

    this.drawCardTopRow(container, item, cx, top, cardW);

    switch (item.kind) {
      case 'character':
        this.drawCharacterContent(container, item.characterId, cx, layout);
        break;
      case 'buci':
        this.drawBuciContent(container, item.buci, cx, layout);
        break;
      case 'card':
        this.drawPokerContent(container, item.card, cx, layout);
        break;
      case 'heal':
        this.drawHealContent(container, item.amount, run, cx, layout);
        break;
    }

    this.drawPriceRow(container, item.price, cx, priceY);

    // 底部双按钮：「详情 / 技能详情」+「购买 / 不可购原因」，高 72、间距 16
    const rowW = cardW - CARD_PAD_X * 2;
    const detailW = 180;
    const buyW = rowW - detailW - 16;
    const detailCx = cx - rowW / 2 + detailW / 2;
    const buyCx = cx + rowW / 2 - buyW / 2;
    this.createActionButton(
      container,
      detailCx,
      btnY,
      detailW,
      btnH,
      item.kind === 'character' ? '技能详情' : '详 情',
      'secondary',
      () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        this.openDetail(index);
      },
      item.kind === 'character' ? 28 : 30,
    );

    const buyState = this.buyButtonState(item, bought, blockReason);
    this.createActionButton(
      container,
      buyCx,
      btnY,
      buyW,
      btnH,
      buyState.label,
      buyState.enabled ? 'primary' : 'disabled',
      buyState.enabled
        ? () => {
          GameAudioManager.playSfx(this, 'sfx_button');
          this.buy(item, index);
        }
        : undefined,
      30,
    );

    // 卡面 hover 反馈（仅未购卡）：金色描边提亮 + 外发光 + 卡片下方底光。
    // 只做 Graphics 透明度过渡，不缩放 / 移动 Container（热区区域与按钮优先级不变）；
    // hover 图形不 setInteractive，卡面点按区 cardZone 仍先于按钮添加、按钮在其上层可点。
    if (!bought) {
      const hover = this.add.graphics();
      this.drawCardHover(hover, cx, cardCy, cardW, cardH);
      hover.setAlpha(0);
      hover.setVisible(false);
      container.add(hover);
      let hoverTween: Phaser.Tweens.Tween | null = null;
      const setHover = (on: boolean): void => {
        if (hoverTween) {
          hoverTween.stop();
          hoverTween = null;
        }
        if (on) {
          hover.setVisible(true);
          hoverTween = this.tweens.add({
            targets: hover, alpha: 1, duration: 110, ease: 'Sine.easeOut',
          });
        } else {
          hoverTween = this.tweens.add({
            targets: hover, alpha: 0, duration: 140, ease: 'Sine.easeInOut',
            onComplete: () => {
              hover.setVisible(false);
              hoverTween = null;
            },
          });
        }
      };
      cardZone.on('pointerover', () => setHover(true));
      cardZone.on('pointerout', () => setHover(false));
    }

    // 已购：整卡压暗 + 金色「已购」印章（新购时印章盖章动画，尊重动画速度设置）
    if (bought) {
      const dim = this.add.graphics();
      dim.fillStyle(0x080402, 0.58);
      dim.fillRoundedRect(cx - cardW / 2 + 2, top + 2, cardW - 4, cardH - 4, CARD_RADIUS - 1);
      container.add(dim);
      this.drawPurchasedStamp(container, cx, top + 296, animateStamp);
    }
  }

  private buyButtonState(
    item: ShopItem,
    bought: boolean,
    blockReason: ShopBlockReason | null,
  ): { label: string; enabled: boolean } {
    return {
      label: shopCardActionLabel(item, bought, blockReason),
      enabled: !bought && blockReason === null,
    };
  }

  // ── 卡片绘制私有工具 ──

  /** 圆角商品卡框：深檀底 + 档位/稀有度描边 + 内细线（取代原多处重复的 Graphics 绘制） */
  private drawCardFrame(
    container: Phaser.GameObjects.Container,
    cx: number,
    cy: number,
    w: number,
    h: number,
    borderColor: number,
  ): void {
    const g = this.add.graphics();
    const left = cx - w / 2;
    const top = cy - h / 2;
    g.fillStyle(0x1c0e06, 0.95);
    g.fillRoundedRect(left, top, w, h, CARD_RADIUS);
    g.fillStyle(0xffffff, 0.04);
    g.fillRoundedRect(left + 3, top + 3, w - 6, 72, { tl: 13, tr: 13, bl: 0, br: 0 });
    g.lineStyle(2.5, borderColor, 0.95);
    g.strokeRoundedRect(left, top, w, h, CARD_RADIUS);
    g.lineStyle(1, borderColor, 0.28);
    g.strokeRoundedRect(left + 6, top + 6, w - 12, h - 12, 11);
    container.add(g);
  }

  /**
   * 卡面 hover 高亮层（纯绘制，不交互）：
   * - 外发光两层向外扩 5px：卡片上方距卜辞栏 14px、下方距底栏按钮 12px、左右卡片间距 40px，
   *   均不接触相邻热区；
   * - 卡片底部外侧 10px 底光（top+h-2 ~ top+h+8），距底栏按钮顶（top+h+12）仍有 4px；
   * - 金色描边提亮覆盖原档位 / 稀有度描边，不改变内部文字与价格行位置。
   */
  private drawCardHover(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    w: number,
    h: number,
  ): void {
    const left = cx - w / 2;
    const top = cy - h / 2;
    g.fillStyle(0xf0c860, 0.16);
    g.fillRoundedRect(left + 26, top + h - 2, w - 52, 10, 5);
    g.lineStyle(10, 0xf0c860, 0.08);
    g.strokeRoundedRect(left - 5, top - 5, w + 10, h + 10, CARD_RADIUS + 5);
    g.lineStyle(5, 0xf0c860, 0.20);
    g.strokeRoundedRect(left - 2, top - 2, w + 4, h + 4, CARD_RADIUS + 2);
    g.lineStyle(3, 0xffe6a8, 0.95);
    g.strokeRoundedRect(left, top, w, h, CARD_RADIUS);
  }

  /** 胶囊形底（parent 为 null 时直接画到场景上） */
  private drawPill(
    parent: Phaser.GameObjects.Container | null,
    cx: number,
    cy: number,
    w: number,
    h: number,
    fill: number,
    fillAlpha: number,
    border: number,
    borderAlpha = 0.9,
  ): Phaser.GameObjects.Graphics {
    const g = this.add.graphics();
    g.fillStyle(fill, fillAlpha);
    g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, h / 2);
    g.lineStyle(1.6, border, borderAlpha);
    g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, h / 2);
    if (parent) parent.add(g);
    return g;
  }

  /** 通用动作按钮：height ≥ 68-72、字号 ≥ 28-32；variant 控制主/次/禁用样式（禁用时 onClick 可保留用于提示） */
  private createActionButton(
    parent: Phaser.GameObjects.Container | null,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    variant: ButtonVariant,
    onClick?: () => void,
    fontSize = 30,
  ): Phaser.GameObjects.Container {
    const btn = this.add.container(0, 0);
    const gfx = this.add.graphics();
    const palette = {
      primary: { bg: 0x6f3a1a, hoverBg: 0x84481f, stroke: 0xd8a94e, hoverStroke: 0xffe6a8, text: '#fff2cc' },
      secondary: { bg: 0x2a1a0e, hoverBg: 0x3d2814, stroke: 0x9a7a48, hoverStroke: 0xe6c684, text: '#f0d9a8' },
      disabled: { bg: 0x1f150d, hoverBg: 0x1f150d, stroke: 0x453424, hoverStroke: 0x453424, text: '#7d6f5b' },
    }[variant];
    const draw = (hover: boolean): void => {
      gfx.clear();
      gfx.fillStyle(hover ? palette.hoverBg : palette.bg, 1);
      gfx.fillRoundedRect(x - w / 2, y - h / 2, w, h, 12);
      gfx.fillStyle(0xffffff, hover ? 0.08 : 0.05);
      gfx.fillRoundedRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, h / 2 - 2, { tl: 10, tr: 10, bl: 0, br: 0 });
      gfx.lineStyle(hover ? 2.5 : 1.8, hover ? palette.hoverStroke : palette.stroke, 0.95);
      gfx.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 12);
    };
    draw(false);
    btn.add(gfx);
    const text = this.add.text(x, y, label, {
      fontSize: `${fontSize}px`, fontFamily: FONT_FAMILY, fontStyle: 'bold', color: palette.text,
      stroke: variant === 'disabled' ? undefined : '#2a1008',
      strokeThickness: variant === 'disabled' ? 0 : 2,
    }).setOrigin(0.5);
    btn.add(text);

    if (onClick) {
      const zone = this.add.zone(x, y, w, h).setInteractive({ cursor: 'pointer' });
      if (variant !== 'disabled') {
        zone.on('pointerover', () => draw(true));
        zone.on('pointerout', () => draw(false));
      }
      let fired = false;
      zone.on('pointerdown', () => {
        // 快速双击只允许一次：按钮按下动画结束（回调执行）后才重新接受点击
        if (fired) return;
        fired = true;
        this.tweens.add({
          targets: text,
          scaleX: 0.95, scaleY: 0.95, duration: 50, yoyo: true, ease: 'Sine.easeInOut',
          onComplete: () => { fired = false; onClick(); },
        });
      });
      btn.add(zone);
    }
    if (parent) parent.add(btn);
    return btn;
  }

  /** 截断 wrappedText 到最多 maxLines 行（末行加「…」）；完整内容在详情弹窗查看 */
  private clampWrappedToLines(text: Phaser.GameObjects.Text, maxLines: number): void {
    if (maxLines <= 0) return;
    const lines = text.getWrappedText();
    if (lines.length <= maxLines) return;
    const kept = lines.slice(0, maxLines);
    const lastIdx = maxLines - 1;
    const last = kept[lastIdx] ?? '';
    kept[lastIdx] = `${last.slice(0, Math.max(0, last.length - 1))}…`;
    text.setText(kept.join('\n'));
  }

  /**
   * 卡面中文折行 + 行首标点禁则：折行宽度预留约 1.2 字（punctuationSafeWrapWidth），
   * 再把 Phaser 实测行里的行首标点回并到上一行；有回并时改为显式换行（关闭自动折行），
   * 回并后的最长行不超过原 wrapWidth，卡面左右仍各留 ≥24px。
   */
  private wrappedTextSafe(
    x: number,
    y: number,
    content: string,
    style: Phaser.Types.GameObjects.Text.TextStyle,
    wrapWidth: number,
  ): Phaser.GameObjects.Text {
    const rawSize = style.fontSize;
    const fontSize = typeof rawSize === 'number' ? rawSize : parseFloat(String(rawSize ?? '26'));
    const text = UIFactory.wrappedText(this, x, y, content, style, punctuationSafeWrapWidth(wrapWidth, fontSize));
    const lines = text.getWrappedText();
    const fixed = reflowLineStartPunctuation(lines);
    if (fixed.length !== lines.length || fixed.some((line, i) => line !== lines[i])) {
      text.setWordWrapWidth(null);
      text.setText(fixed.join('\n'));
    }
    return text;
  }

  // ── 卡片顶部标签行 ──

  private drawCardTopRow(
    container: Phaser.GameObjects.Container,
    item: ShopItem,
    cx: number,
    top: number,
    cardW: number,
  ): void {
    const rowY = top + 34;
    const leftX = cx - cardW / 2 + CARD_PAD_X;
    let pillLabel: string;
    let textColor = '#e8c98f';
    let border = 0x8a6a3a;
    let bg = 0x2a1a0c;
    if (item.kind === 'character') {
      const tier = characterTierMeta(item.price);
      pillLabel = `【${tier.label}】人杰`;
      textColor = tier.mark;
      border = tier.border;
      bg = tier.bg;
    } else if (item.kind === 'buci') {
      const rarity = BUCI_RARITY_META[item.buci.rarity];
      pillLabel = `【${rarity.label}】卜辞`;
      textColor = rarity.mark;
      border = rarity.border;
      bg = 0x24140a;
    } else if (item.kind === 'card') {
      pillLabel = '扑克牌';
      if (item.card.seal) {
        textColor = '#ffd98a';
        border = 0xd4a017;
        bg = 0x3a2808;
      }
    } else {
      pillLabel = '天命回复';
      textColor = '#ffb0a0';
      border = 0xb05a48;
      bg = 0x3a1812;
    }
    const probe = this.add.text(0, 0, pillLabel, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
    }).setOrigin(0.5);
    const pillW = Math.ceil(probe.width) + 34;
    probe.destroy();
    this.drawPill(container, leftX + pillW / 2, rowY, pillW, 40, bg, 0.95, border, 0.95);
    container.add(this.add.text(leftX + pillW / 2, rowY, pillLabel, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: textColor,
    }).setOrigin(0.5));

    // 右侧：牌型加成 / 战斗增益（卜辞）、带印（扑克牌）或类型提示
    let rightLabel = '';
    let rightPill: { bg: number; border: number; color: string } | null = null;
    const rightColor = '#b89a6a';
    if (item.kind === 'buci') {
      if (isPatternBoostBuci(item.buci)) {
        rightLabel = '牌型加成';
        rightPill = { bg: 0xb53c1c, border: 0xffd98a, color: '#fff2cc' };
      } else if (isBattleBuffBuci(item.buci)) {
        rightLabel = '战斗增益';
        rightPill = { bg: 0x6a3a10, border: 0xd8a050, color: '#ffe3b0' };
      }
    } else if (item.kind === 'card') {
      if (item.card.seal) {
        rightLabel = `带印 · ${SEAL_LABELS[item.card.seal]}`;
        rightPill = { bg: 0x3a2808, border: 0xd4a017, color: '#ffd98a' };
      } else {
        rightLabel = '普通牌';
      }
    } else if (item.kind === 'character') {
      rightLabel = '可招募';
    } else {
      rightLabel = '回复';
    }
    if (!rightLabel) return;
    const rightEdge = cx + cardW / 2 - CARD_PAD_X;
    if (rightPill) {
      const probeR = this.add.text(0, 0, rightLabel, {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      }).setOrigin(0.5);
      const rw = Math.ceil(probeR.width) + 32;
      probeR.destroy();
      this.drawPill(container, rightEdge - rw / 2, rowY, rw, 40, rightPill.bg, 1, rightPill.border, 0.95);
      container.add(this.add.text(rightEdge - rw / 2, rowY, rightLabel, {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: rightPill.color,
      }).setOrigin(0.5));
    } else {
      container.add(this.add.text(rightEdge, rowY, rightLabel, {
        fontSize: '26px', fontFamily: FONT_FAMILY, color: rightColor,
      }).setOrigin(1, 0.5));
    }
  }

  // ── 角色卡：档位标签 + 头像 168 + 姓名/朝代 + 全部技能名 + 摘要（3 行内） ──

  private drawCharacterContent(
    container: Phaser.GameObjects.Container,
    characterId: PlayerCharacterId,
    cx: number,
    layout: ShopLayout,
  ): void {
    const char = PLAYER_CHARACTERS[characterId];
    const { cardTop, cardW, priceY } = layout;
    const contentMaxY = priceY - 42;

    const frameSize = 178;
    const avatarDisplay = 168;
    const frameTop = cardTop + 68; // y ∈ [338, 516]
    const frame = this.add.graphics();
    frame.fillStyle(0x2a1508, 1);
    frame.fillRoundedRect(cx - frameSize / 2, frameTop, frameSize, frameSize, 14);
    frame.lineStyle(2, 0xc8a050, 0.75);
    frame.strokeRoundedRect(cx - frameSize / 2, frameTop, frameSize, frameSize, 14);
    container.add(frame);
    const img = this.add.image(cx, frameTop + frameSize / 2, `char_${characterId}`);
    img.setScale(avatarDisplay / AVATAR_SOURCE_SIZE);
    container.add(img);

    let y = frameTop + frameSize + 10;
    const nameText = this.add.text(cx, y, char.name, {
      fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf90',
      stroke: '#1a0800', strokeThickness: 3,
    }).setOrigin(0.5, 0);
    container.add(nameText);
    y += nameText.height + 2;

    const dynastyText = this.add.text(cx, y, char.dynasty, {
      fontSize: '26px', fontFamily: FONT_FAMILY, color: '#c8a878',
    }).setOrigin(0.5, 0);
    container.add(dynastyText);
    y += dynastyText.height + 6;

    const visible = char.abilities.filter((a) => !a.hidden);
    const names = visible.map((a) => a.name).join(' · ');
    if (names) {
      const skillsTitle = this.add.text(cx, y, `【${names}】`, {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffd98a',
        stroke: '#1a0800', strokeThickness: 2,
      }).setOrigin(0.5, 0);
      container.add(skillsTitle);
      y += skillsTitle.height + 2;
    }
    const descText = visible.map((a) => a.description).filter((d) => d.length > 0).join(' ');
    if (descText) {
      const summary = this.wrappedTextSafe(cx, y, descText, {
        fontSize: '26px', fontFamily: FONT_FAMILY, color: '#e6d2ac', align: 'center', lineSpacing: 4,
      }, cardW - 48).setOrigin(0.5, 0);
      const maxLines = Math.max(1, Math.min(3, Math.floor((contentMaxY - y) / 34)));
      this.clampWrappedToLines(summary, maxLines);
      container.add(summary);
    }
  }

  // ── 卜辞卡：米白卦象板（上X下X + 卦图）+ 卦名 + 类型 + 效果（3 行内） ──

  private drawBuciContent(
    container: Phaser.GameObjects.Container,
    card: BuCiCard,
    cx: number,
    layout: ShopLayout,
  ): void {
    const { cardTop, cardW, priceY } = layout;
    const contentMaxY = priceY - 42;
    const panelW = 220;
    const panelH = 204;
    const panelTop = cardTop + 64; // y ∈ [334, 538]
    const rarity = BUCI_RARITY_META[card.rarity];
    const panel = this.add.graphics();
    panel.fillStyle(0xf2e6c8, 0.97);
    panel.fillRoundedRect(cx - panelW / 2, panelTop, panelW, panelH, 12);
    panel.lineStyle(card.rarity === 'legendary' ? 2.5 : 1.5, rarity.border, 0.95);
    panel.strokeRoundedRect(cx - panelW / 2, panelTop, panelW, panelH, 12);
    container.add(panel);
    container.add(this.add.text(cx, panelTop + 25, `上${card.upper}下${card.lower}`, {
      fontSize: '24px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#5a3018',
      stroke: '#fff8ec', strokeThickness: 2,
    }).setOrigin(0.5));
    const hexImg = this.add.image(cx, panelTop + 134, hexagramImageKey(card.upper, card.lower));
    hexImg.setScale(126 / hexImg.width);
    container.add(hexImg);

    let y = panelTop + panelH + 8;
    const nameText = this.add.text(cx, y, card.name, {
      fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf90',
      stroke: '#1a0800', strokeThickness: 3,
    }).setOrigin(0.5, 0);
    container.add(nameText);
    y += nameText.height + 2;
    const typeText = this.add.text(
      cx, y, card.type === 'active' ? '主动 · 使用消耗' : '被动 · 触发消耗',
      {
        fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
        color: card.type === 'active' ? '#ffd98a' : '#b9d8b0',
      },
    ).setOrigin(0.5, 0);
    container.add(typeText);
    y += typeText.height + 6;

    const maxLines = Math.max(1, Math.min(3, Math.floor((contentMaxY - y) / 34)));
    const desc = this.wrappedTextSafe(cx, y, card.desc, {
      fontSize: '26px', fontFamily: FONT_FAMILY, color: '#e6d2ac', align: 'center', lineSpacing: 4,
    }, cardW - 48).setOrigin(0.5, 0);
    this.clampWrappedToLines(desc, maxLines);
    container.add(desc);
  }

  // ── 扑克牌卡：真实卡面（1.5×）+ 牌面/点数 + 四象印说明 ──

  private drawPokerContent(
    container: Phaser.GameObjects.Container,
    card: Card,
    cx: number,
    layout: ShopLayout,
  ): void {
    const { cardTop, cardW } = layout;
    const visualScale = SHOP_CARD_SCALE;
    const visualH = POKER_CARD_H * visualScale; // 365.4
    const visualTop = cardTop + 60; // 342 → 卡面 y ∈ [342, 707.4]
    const visualCy = visualTop + visualH / 2;
    const visual = createPokerCardVisual(this, card, cx, visualCy);
    visual.setScale(visualScale);
    container.add(visual);

    let y = visualTop + visualH + 8; // 715.4
    const isRed = card.suit === 'heart' || card.suit === 'diamond';
    const glyph = this.cardGlyphLabel(card);
    const faceLabel = `${glyph} · 点数 ${card.rank}${card.seal ? ` · ${SEAL_LABELS[card.seal]}印` : ''}`;
    container.add(this.add.text(cx, y, faceLabel, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: card.suit && isRed ? '#ff9a8a' : '#e8d2a8',
      stroke: '#1a0800', strokeThickness: 2,
    }).setOrigin(0.5, 0));
    y += 38;

    if (card.seal) {
      const sealDesc = this.wrappedTextSafe(cx, y, SEAL_DESCRIPTIONS[card.seal], {
        fontSize: '26px', fontFamily: FONT_FAMILY, color: '#e6d2ac', align: 'center', lineSpacing: 4,
      }, cardW - 48).setOrigin(0.5, 0);
      this.clampWrappedToLines(sealDesc, 1);
      container.add(sealDesc);
    } else {
      container.add(this.add.text(cx, y, '未带四象印', {
        fontSize: '26px', fontFamily: FONT_FAMILY, color: '#b89a6a',
      }).setOrigin(0.5, 0));
    }
  }

  // ── 天命回复卡：回复量 + 当前天命 + 缺口；满天命由按钮状态提示「天命已满」 ──

  private drawHealContent(
    container: Phaser.GameObjects.Container,
    amount: number,
    run: { destiny: number; destinyMax: number },
    cx: number,
    layout: ShopLayout,
  ): void {
    const { cardTop } = layout;
    const missing = Math.max(0, run.destinyMax - run.destiny);
    const full = missing <= 0;
    container.add(this.add.text(cx, cardTop + 140, '❤', {
      fontSize: '110px', fontFamily: FONT_FAMILY, color: '#e06050',
    }).setOrigin(0.5));
    container.add(this.add.text(cx, cardTop + 244, '天命回复', {
      fontSize: '38px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffdf90',
      stroke: '#1a0800', strokeThickness: 3,
    }).setOrigin(0.5, 0));
    container.add(this.add.text(cx, cardTop + 304, `回复 ${amount} 点天命`, {
      fontSize: '32px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe3b0',
    }).setOrigin(0.5, 0));
    container.add(this.add.text(cx, cardTop + 360, `当前天命 ${run.destiny}/${run.destinyMax}`, {
      fontSize: '28px', fontFamily: FONT_FAMILY, color: '#e6d2ac',
    }).setOrigin(0.5, 0));
    container.add(this.add.text(cx, cardTop + 408, full ? '天命已满，无需回复' : `还缺 ${missing} 点回满`, {
      fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: full ? '#ff9a86' : '#a8e0a8',
    }).setOrigin(0.5, 0));
  }

  // ── 价格行（正价「售价 🪙 N 通宝」；负价「招募即返 🪙 +N 通宝」） ──

  private drawPriceRow(container: Phaser.GameObjects.Container, price: number, cx: number, y: number): void {
    const view = shopPriceView(price);
    const labelColor = view.isRebate ? SHOP_REBATE_COLOR_ON_DARK : '#c8a878';
    const valueColor = view.isRebate ? SHOP_REBATE_COLOR_ON_DARK : '#ffe9b0';
    const labelText = this.add.text(0, 0, view.label, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: labelColor,
    }).setOrigin(0, 0.5);
    const coinDisplay = 36;
    const coin = this.add.image(0, 0, 'node_tongbao').setOrigin(0, 0.5);
    coin.setScale(coinDisplay / coin.width);
    const value = this.add.text(0, 0, view.value, {
      fontSize: '40px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
      color: valueColor,
      stroke: '#1a0800', strokeThickness: 3,
    }).setOrigin(0, 0.5);
    const unit = this.add.text(0, 0, view.unit, {
      fontSize: '26px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: labelColor,
    }).setOrigin(0, 0.5);
    // 行宽估算：负价「招募即返 🪙 +120 通宝」≈ 104+10+36+10+92+6+52 = 310px < 卡内可用 480px
    const gap = 10;
    const unitGap = 6;
    const total = labelText.width + gap + coinDisplay + gap + value.width + unitGap + unit.width;
    let x = cx - total / 2;
    const group = this.add.container(0, 0);
    labelText.setPosition(x, y);
    x += labelText.width + gap;
    coin.setPosition(x, y);
    x += coinDisplay + gap;
    value.setPosition(x, y);
    x += value.width + unitGap;
    unit.setPosition(x, y);
    group.add([labelText, coin, value, unit]);
    container.add(group);
  }

  // ── 已购印章 ──

  private drawPurchasedStamp(
    container: Phaser.GameObjects.Container,
    cx: number,
    cy: number,
    animate: boolean,
  ): void {
    const stamp = this.add.container(cx, cy);
    const g = this.add.graphics();
    g.fillStyle(0x1a0d06, 0.85);
    g.fillRoundedRect(-130, -60, 260, 120, 16);
    g.lineStyle(5, 0xf0c860, 0.95);
    g.strokeRoundedRect(-130, -60, 260, 120, 16);
    g.lineStyle(2, 0xf0c860, 0.6);
    g.strokeRoundedRect(-118, -48, 236, 96, 10);
    stamp.add(g);
    stamp.add(this.add.text(0, 0, '已 购', {
      fontSize: '66px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffd66e',
      stroke: '#3a1a08', strokeThickness: 5,
    }).setOrigin(0.5));
    stamp.setRotation(-0.2);
    container.add(stamp);
    if (animate) {
      stamp.setScale(1.8);
      stamp.setAlpha(0);
      stamp.setRotation(-0.45);
      this.tweens.add({
        targets: stamp,
        scaleX: 1, scaleY: 1, alpha: 1, rotation: -0.2,
        duration: 260, ease: 'Back.easeOut',
      });
    }
  }

  // ── 详情弹窗 ──

  private openDetail(index: number): void {
    if (this.replaceModal || this.detailModal) return;
    const run = RunManager.getRun();
    const item = this.stock[index];
    if (!run || !item) return;
    this.detailModal = new ShopDetailModal(this, {
      item,
      bought: this.purchased.has(index),
      run,
      onBuy: () => {
        this.buy(item, index);
      },
      onClose: () => {
        this.detailModal = null;
      },
    });
  }

  private closeDetailModal(): void {
    if (!this.detailModal) return;
    this.detailModal.destroy();
    this.detailModal = null;
  }

  // ── 购买 ──

  private buy(item: ShopItem, index: number): void {
    const run = RunManager.getRun();
    if (!run || this.purchased.has(index)) return;
    const blockReason = shopPurchaseBlockReason(run, item);
    if (blockReason !== null) {
      this.closeDetailModal();
      this.showToast(SHOP_BLOCK_REASON_LABEL[blockReason]);
      this.buildStock();
      this.refreshStatus();
      this.buildRefreshButton();
      return;
    }
    const beforeDestiny = run.destiny;
    if (!purchase(run, item)) {
      this.closeDetailModal();
      this.buildStock();
      this.refreshStatus();
      this.buildRefreshButton();
      return;
    }
    this.purchased.add(index);
    RunManager.save();
    this.closeDetailModal();
    this.justBoughtIndex = index;

    this.buildStock();
    this.buciBar?.refresh();
    this.refreshStatus();
    this.buildRefreshButton();

    if (item.kind === 'heal') {
      this.showToast(`天命 +${run.destiny - beforeDestiny}`);
    } else {
      this.showToast(this.purchaseMessage(item));
    }
  }

  private purchaseMessage(item: ShopItem): string {
    switch (item.kind) {
      case 'character': {
        const rebate = item.price < 0 ? ` · 通宝 +${-item.price}` : '';
        return `已招募 ${PLAYER_CHARACTERS[item.characterId].name}${rebate}`;
      }
      case 'buci':
        return `已请卦 ${item.buci.name}`;
      case 'card':
        return '已购牌，已入牌库';
      case 'heal':
        return `天命 +${item.amount}`;
    }
  }

  /** 底部提示（刷新/购买/不足）；位置在底栏中间，不遮挡卜辞栏或顶栏 */
  private showToast(message: string): void {
    this.toastTween?.stop();
    this.toastTween = null;
    this.toast?.destroy();
    this.toast = null;

    const { cx, bottomBarY } = this.getLayout();
    const toast = this.add.container(0, 0).setDepth(DEPTH_UI + 20);
    this.toast = toast;
    const text = this.add.text(cx, bottomBarY, message, {
      fontSize: '30px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#ffe9a0',
      stroke: '#1a0800', strokeThickness: 3,
    }).setOrigin(0.5);
    const w = Math.min(760, Math.ceil(text.width) + 64);
    const h = 62;
    const bg = this.add.graphics();
    bg.fillStyle(0x140904, 0.95);
    bg.fillRoundedRect(cx - w / 2, bottomBarY - h / 2, w, h, h / 2);
    bg.lineStyle(2, 0xd4a843, 0.9);
    bg.strokeRoundedRect(cx - w / 2, bottomBarY - h / 2, w, h, h / 2);
    toast.add(bg);
    toast.add(text);
    toast.setAlpha(0);
    this.toastTween = this.tweens.add({
      targets: toast,
      alpha: { from: 0, to: 1 },
      duration: 140,
      yoyo: true,
      hold: 1400,
      ease: 'Sine.easeInOut',
      onComplete: () => {
        if (this.toast === toast) {
          this.toast = null;
          this.toastTween = null;
        }
        toast.destroy();
      },
    });
  }

  // ── 泽火革：替换商品 ──

  /** 泽火革：选择一件商品替换为随机新商品，替换成功即消耗泽火革 */
  private replaceShopItem(card: BuCiCard): void {
    const run = RunManager.getRun();
    if (!run || this.replaceModal || this.stock.length === 0) return;
    this.closeDetailModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const panelW = 780;
    const rowH = 66;
    const rowGap = 12;
    const rowsTop = 118;
    const panelH = rowsTop + this.stock.length * (rowH + rowGap) + 100;
    const px = (width - panelW) / 2;
    const py = (height - panelH) / 2;

    const container = this.add.container(0, 0).setDepth(DEPTH_OVERLAY + 5);
    this.replaceModal = container;
    const close = (): void => {
      container.destroy();
      if (this.replaceModal === container) this.replaceModal = null;
    };
    container.add(UIFactory.modalOverlay(this, width, height, close));
    container.add(UIFactory.modalPanel(this, px, py, panelW, panelH, 12));
    container.add(this.add.zone(px + panelW / 2, py + panelH / 2, panelW, panelH).setInteractive());
    container.add(this.add.text(cx, py + 48, '选择要替换的商品（泽火革）', {
      fontSize: '34px', fontFamily: FONT_FAMILY, fontStyle: 'bold', color: '#3a2010',
      stroke: '#f0e8d8', strokeThickness: 3,
    }).setOrigin(0.5));

    this.stock.forEach((item, i) => {
      const ry = py + rowsTop + i * (rowH + rowGap) + rowH / 2;
      const rowW = panelW - 100;
      const rowX = cx - rowW / 2;
      const bought = this.purchased.has(i);
      const rowBg = this.add.graphics();
      rowBg.fillStyle(bought ? 0x4a3a2a : 0x2a1508, bought ? 0.55 : 1);
      rowBg.fillRoundedRect(rowX, ry - rowH / 2, rowW, rowH, 10);
      rowBg.lineStyle(1.5, 0x8a6830, 0.8);
      rowBg.strokeRoundedRect(rowX, ry - rowH / 2, rowW, rowH, 10);
      container.add(rowBg);
      container.add(this.add.text(rowX + 28, ry, this.itemLabel(item), {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
        color: bought ? '#a89878' : '#ffe9b0',
        stroke: '#1a0800', strokeThickness: 2,
      }).setOrigin(0, 0.5));
      const rowPrice = shopPriceView(item.price);
      container.add(this.add.text(rowX + rowW - 28, ry, rowPrice.text, {
        fontSize: '28px', fontFamily: FONT_FAMILY, fontStyle: 'bold',
        color: rowPrice.isRebate ? SHOP_REBATE_COLOR_ON_DARK : '#ffd98a',
        stroke: '#1a0800', strokeThickness: 2,
      }).setOrigin(1, 0.5));
      const zone = this.add.zone(cx, ry, rowW, rowH).setInteractive({ cursor: 'pointer' });
      zone.on('pointerdown', () => {
        GameAudioManager.playSfx(this, 'sfx_button');
        // 生成一件随机新商品替换之
        const fresh = generateShopStock(run, Math.random)[0];
        if (!fresh) return;
        this.stock[i] = fresh;
        this.purchased.delete(i);
        consumeActiveBuci(run, card.id);
        RunManager.save();
        close();
        this.buildStock();
        this.buciBar?.refresh();
        this.refreshStatus();
        this.buildRefreshButton();
        this.showToast('已替换一件商品');
      });
      container.add(zone);
    });

    // 取消按钮（触控高度 68）
    this.createActionButton(container, cx, py + panelH - 54, 240, 68, '取 消', 'secondary', () => {
      GameAudioManager.playSfx(this, 'sfx_button');
      close();
    }, 30);
  }

  private itemLabel(item: ShopItem): string {
    switch (item.kind) {
      case 'character':
        return `招募 · ${PLAYER_CHARACTERS[item.characterId].name}`;
      case 'buci':
        return `卜辞 · ${item.buci.name}`;
      case 'card':
        return `扑克牌 · ${this.cardGlyphLabel(item.card)}${item.card.seal ? '（带印）' : ''}`;
      case 'heal':
        return '天命回复';
    }
  }

  /** 扑克牌牌面字符（♠A / 虎 / 龙） */
  private cardGlyphLabel(c: Card): string {
    if (!c.suit) return c.rank >= 30 ? '龙' : '虎';
    const glyph: Record<string, string> = { spade: '♠', heart: '♥', club: '♣', diamond: '♦' };
    return `${glyph[c.suit] ?? ''}${c.rankLabel}`;
  }

  // ── 离开 ──

  private leave(): void {
    const run = RunManager.getRun();
    if (run) {
      const node = run.layers.flat().find((n) => n.id === this.nodeId);
      if (node && !node.cleared) {
        // 统一走节点通过结算：推进层数 + 奖励 + 利息（含动画提示数据）
        RunManager.settleNodeClear(node);
      }
      RunManager.save();
    }
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('MapScene');
    });
  }
}
