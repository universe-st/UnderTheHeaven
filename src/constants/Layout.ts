export const FONT_FAMILY = '"LXGWWenKai", "Noto Serif SC", "STKaiti", "KaiTi", "楷体", serif';

export const CARD_W = 180;
export const CARD_H = 252;
export const CARD_OVERLAP_OFFSET = CARD_W * 0.75;
export const SELECTED_OFFSET = -40;
export const HAND_AREA_MARGIN = 60;

export const AVATAR_SOURCE_SIZE = 512;

// 地图节点 / 货币图标（public/nodes/*.png）
export const NODE_ICON_DISPLAY = 60;
export const CURRENCY_ICON_DISPLAY = 34;

// 名人堂图标（public/icons/*.png，显示缩放用 setScale(DISPLAY / img.width)）
export const HALL_OF_FAME_ICON_DISPLAY = 60;
export const HALL_OF_FAME_CLOSE_DISPLAY = 48;

export const SLOT_SIZE = 120;
export const SLOT_GAP = 10;
export const SLOT_STRIDE = SLOT_SIZE + SLOT_GAP;
export const VISIBLE_BAR_WIDTH = 5 * SLOT_STRIDE + SLOT_SIZE / 2;
export const FADE_WIDTH = SLOT_SIZE / 2 + 20;

export const DEPTH_BG = -10;
export const DEPTH_BG_BORDER = -5;
export const DEPTH_UI = 500;
export const DEPTH_ENEMY_HAND = 1;
export const DEPTH_PLAYER_HAND = 30;
export const DEPTH_CENTER_BASE = 100;
export const DEPTH_DAMAGE = 450;
export const DEPTH_OVERLAY = 900;
export const DEPTH_OVERLAY_TEXT = 1000;

export const CANVAS_WIDTH = 2400;
export const CANVAS_HEIGHT = 1080;

export const SETTINGS_GEAR_SIZE = 88;
export const SETTINGS_GEAR_PADDING = 28;
export const SETTINGS_PANEL_W = 340;
export const SETTINGS_PANEL_H = 180;
export const VOLUME_MODAL_W = 520;
export const VOLUME_MODAL_H = 300;
export const HAND_PATTERN_MODAL_W = 750;
export const HAND_PATTERN_MODAL_H = 750;
export const PATTERN_BTN_W = 180;
export const PATTERN_BTN_H = 72;
export const PATTERN_BTN_GAP = 230;

// ── 战斗顶部/底部信息栏（安全区布局，供 InfoBarManager 与 HealthBarManager 共用） ──
export const INFO_BAR_AVATAR_FRAME = 80;
export const INFO_BAR_AVATAR_DISPLAY = 68;
export const INFO_BAR_AVATAR_GAP_AFTER = 32;
export const INFO_BAR_HEIGHT = 36;
export const INFO_BAR_DECK_GAP = 24;
/** 敌方信息栏在画布顶部所占的竖直带（底部不得压住敌方手牌顶 y=94） */
export const INFO_BAR_BAND_TOP = 52;
export const INFO_BAR_BAND_BOTTOM = 88;

export interface BattleInfoBarLayout {
  /** 传入的左安全边距（画布像素） */
  leftInset: number;
  avatarSize: number;
  avatarDisplaySize: number;
  /** 敌方头像中心 */
  avatarX: number;
  avatarY: number;
  /** 头像+金框左边界（= 左安全边距） */
  avatarLeft: number;
  enemyBarX: number;
  enemyBarTop: number;
  barW: number;
  barH: number;
  enemyNameX: number;
  /** 敌方名字中心 y（origin 0, 0.5） */
  enemyNameY: number;
  enemyVitalityTextY: number;
  enemyDeckTextX: number;
  enemyDeckTextY: number;
  playerBarTop: number;
  playerNameX: number;
  /** 玩家名字顶 y（origin 0, 0） */
  playerNameY: number;
  playerVitalityTextY: number;
  playerDeckTextX: number;
  playerDeckTextY: number;
}

/**
 * 计算战斗信息栏的安全区布局（纯函数，可单测）。
 * - 头像+边框左边界严格等于 max(0, leftInset)（基准 64px）；
 * - 血条与敌方名字从“头像右侧 + 32px”开始，玩家信息栏与敌方左对齐；
 * - 血条宽度按画布宽度比例计算（2400 → 420），不假设画布固定 2400。
 * 竖直方向：敌方信息栏带 y ∈ [6, 88]，与敌方手牌顶（y=94）保持 6px 间隙。
 */
export function computeBattleInfoBarLayout(
  width: number,
  height: number,
  leftInset: number = 64,
): BattleInfoBarLayout {
  const safeLeft = Math.max(0, leftInset);
  const avatarSize = INFO_BAR_AVATAR_FRAME;
  const avatarX = safeLeft + avatarSize / 2;
  const avatarY = 46;
  const enemyBarX = avatarX + avatarSize / 2 + INFO_BAR_AVATAR_GAP_AFTER;
  const barW = Math.max(200, Math.round(width * 0.175));
  const barH = INFO_BAR_HEIGHT;
  const enemyBarTop = INFO_BAR_BAND_TOP;
  const playerBarTop = Math.round(height - 374);
  // 牌堆数放在血条内部右侧（origin 1, 0.5 右对齐），避免额外占宽与「提示」按钮重叠
  const deckTextX = enemyBarX + barW - 12;
  return {
    leftInset: safeLeft,
    avatarSize,
    avatarDisplaySize: INFO_BAR_AVATAR_DISPLAY,
    avatarX,
    avatarY,
    avatarLeft: avatarX - avatarSize / 2,
    enemyBarX,
    enemyBarTop,
    barW,
    barH,
    enemyNameX: enemyBarX,
    enemyNameY: enemyBarTop - 26,
    enemyVitalityTextY: enemyBarTop + barH / 2,
    enemyDeckTextX: deckTextX,
    enemyDeckTextY: enemyBarTop + barH / 2,
    playerBarTop,
    playerNameX: enemyBarX,
    playerNameY: playerBarTop - 46,
    playerVitalityTextY: playerBarTop + barH / 2,
    playerDeckTextX: deckTextX,
    playerDeckTextY: playerBarTop + barH / 2,
  };
}

export const PREP_PANEL_X = 60;
export const PREP_PANEL_Y = 180;
export const PREP_PANEL_W = 740;
export const PREP_PANEL_H = 700;
export const PREP_PANEL_GAP = 30;
export const PREP_PANEL_RIGHT = PREP_PANEL_X + PREP_PANEL_W;
export const PREP_ITEM_H = 170;
export const PREP_ITEM_GAP = 14;
