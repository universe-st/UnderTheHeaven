/**
 * 黄金台商店的纯展示逻辑（无 Phaser / DOM 依赖，可单测）：
 * - 负价商品（招募即返通宝）的统一文案与色调；
 * - 按商品类型（角色 / 卜辞 / 扑克牌 / 天命回复）区分动作按钮文案；
 * - 详情页页脚的状态行（余额 / 不足 / 已购 / 阵容已满 / 卜辞栏已满 / 天命已满）；
 * - 中文折行后的行首标点禁则（把行首标点回并到上一行）。
 *
 * 只负责「怎么显示」，不参与经济数值与购买判定（判定仍由 models/Shop.ts 提供）。
 */
import type { ShopBlockReason, ShopItem } from '../models/Shop';

/** 不可购原因 → 按钮 / 提示文案（ShopScene 的 toast 与详情按钮复用） */
export const SHOP_BLOCK_REASON_LABEL: Record<ShopBlockReason, string> = {
  insufficient: '通宝不足',
  roster_full: '阵容已满',
  owned: '已拥有',
  buci_bar_full: '卜辞栏已满',
  destiny_full: '天命已满',
};

export type ShopItemKind = ShopItem['kind'];
/** 只依赖 kind / price 的展示输入（ShopItem 任一分支均可传入） */
export type ShopItemPricing = Pick<ShopItem, 'kind' | 'price'>;

/** 详情页米白纸底上的「返宝」正收益色（墨绿，保证对比度） */
export const SHOP_REBATE_COLOR_ON_PAPER = '#1e6a3a';
/** 商店暗底卡面上的「返宝」正收益色（金绿 / 浅墨绿） */
export const SHOP_REBATE_COLOR_ON_DARK = '#c8e6a0';

export type ShopStatusTone = 'normal' | 'warn' | 'muted' | 'success';

/** 详情页页脚状态行在米白纸底上的文字色 */
export const SHOP_STATUS_COLOR_ON_PAPER: Record<ShopStatusTone, string> = {
  normal: '#6a5a44',
  warn: '#b03020',
  muted: '#8a5a1a',
  success: SHOP_REBATE_COLOR_ON_PAPER,
};

export interface ShopActionVerb {
  /** 卡面按钮紧凑动词（2 字） */
  compact: string;
  /** 详情页主按钮完整动词 */
  detail: string;
  /** 详情页已购态按钮 */
  boughtDetail: string;
  /** 状态行里作动名词使用（招募 / 请卦 / 购牌 / 回复） */
  noun: string;
}

const ACTION_VERBS: Record<ShopItemKind, ShopActionVerb> = {
  character: { compact: '招募', detail: '立即招募', boughtDetail: '已招募', noun: '招募' },
  buci: { compact: '请卦', detail: '立即请卦', boughtDetail: '已请卦', noun: '请卦' },
  card: { compact: '购牌', detail: '立即购牌', boughtDetail: '已购牌', noun: '购牌' },
  heal: { compact: '回复', detail: '立即回复', boughtDetail: '已回复', noun: '回复' },
};

/** 商品类型 → 动作动词（角色=招募，卜辞=请卦，扑克牌=购牌，天命回复=回复） */
export function shopActionVerb(kind: ShopItemKind): ShopActionVerb {
  return ACTION_VERBS[kind];
}

export interface ShopPriceView {
  /** 是否负价（招募即返通宝） */
  isRebate: boolean;
  /** 价格行标签：'售价' | '招募即返' */
  label: string;
  /** 价格数值：'120' | '+120' */
  value: string;
  /** 单位：'通宝' */
  unit: string;
  /** 完整表达：'售价 120 通宝' / '招募即返 +120 通宝' */
  text: string;
}

/**
 * 价格展示：正价「售价 120 通宝」；负价（仅负价角色）「招募即返 +120 通宝」。
 * 经济数值不变：购买时通宝仍按 `run.tongbao -= item.price` 结算（负价即增加通宝）。
 */
export function shopPriceView(price: number): ShopPriceView {
  const unit = '通宝';
  if (price < 0) {
    const gain = -price;
    return {
      isRebate: true,
      label: '招募即返',
      value: `+${gain}`,
      unit,
      text: `招募即返 +${gain} ${unit}`,
    };
  }
  return {
    isRebate: false,
    label: '售价',
    value: `${price}`,
    unit,
    text: `售价 ${price} ${unit}`,
  };
}

/** 详情页主按钮文案：可购时按类型用准确动词；已购 / 不可购仍显示已购或原因 */
export function shopDetailActionLabel(
  item: ShopItemPricing,
  bought: boolean,
  blockReason: ShopBlockReason | null,
): string {
  if (bought) return shopActionVerb(item.kind).boughtDetail;
  if (blockReason !== null) return SHOP_BLOCK_REASON_LABEL[blockReason];
  return shopActionVerb(item.kind).detail;
}

/** 卡面按钮文案：可购时用紧凑动词（招募 / 请卦 / 购牌 / 回复）；已购保持「已 购」 */
export function shopCardActionLabel(
  item: ShopItemPricing,
  bought: boolean,
  blockReason: ShopBlockReason | null,
): string {
  if (bought) return '已 购';
  if (blockReason !== null) return SHOP_BLOCK_REASON_LABEL[blockReason];
  return shopActionVerb(item.kind).compact;
}

export interface ShopFooterStatus {
  text: string;
  tone: ShopStatusTone;
}

/**
 * 详情页页脚第二行（余额 / 状态）：
 * - 负价可购：`招募后通宝 +120 · 当前余额 100`（明确是获得通宝，余额仍保留）；
 * - 负价已购：`已招募，通宝已 +120`；
 * - 余额不足：`余额 20 通宝 · 还差 25`；
 * - 其他不可购：`阵容已满，暂不可招募` / `卜辞栏已满，暂不可请卦` / `天命已满，暂不可回复`；
 * - 已购：`已招募，不可重复购买` 等；
 * - 普通可购：`余额 100 通宝`。
 */
export function shopFooterStatus(
  item: ShopItemPricing,
  run: { tongbao: number },
  bought: boolean,
  blockReason: ShopBlockReason | null,
): ShopFooterStatus {
  const verb = shopActionVerb(item.kind);
  const price = shopPriceView(item.price);
  if (bought) {
    if (price.isRebate) {
      return { text: `已${verb.noun}，通宝已 +${-item.price}`, tone: 'muted' };
    }
    return { text: `已${verb.noun}，不可重复购买`, tone: 'muted' };
  }
  if (blockReason === 'insufficient') {
    return {
      text: `余额 ${run.tongbao} 通宝 · 还差 ${item.price - run.tongbao}`,
      tone: 'warn',
    };
  }
  if (blockReason !== null) {
    return { text: `${SHOP_BLOCK_REASON_LABEL[blockReason]}，暂不可${verb.noun}`, tone: 'warn' };
  }
  if (price.isRebate) {
    return {
      text: `招募后通宝 +${-item.price} · 当前余额 ${run.tongbao}`,
      tone: 'success',
    };
  }
  return { text: `余额 ${run.tongbao} 通宝`, tone: 'normal' };
}

/** 禁则标点：不得出现在行首（句读、闭括号 / 引号、省略号、连接号等） */
export const LINE_START_FORBIDDEN_PUNCTUATION = '，。、；：！？）》」』】〕〉”’…—·．,.!?;:)]}';

const FORBIDDEN_SET = new Set(LINE_START_FORBIDDEN_PUNCTUATION.split(''));

/**
 * 行首标点禁则（纯文本重排，不改变字序与总量）：
 * - 对每一行，若行首是禁则标点，则把这些标点整体并入上一行行尾；
 * - 若合并后本行被搬空（整行只有标点），丢弃该空行；
 * - 空行视为段落分隔，不跨空行合并；首行无从并入时原样保留。
 */
export function reflowLineStartPunctuation(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    if (raw.length === 0) {
      out.push('');
      continue;
    }
    let line = raw;
    const prev = out.length > 0 ? out[out.length - 1]! : null;
    if (prev !== null && prev !== '') {
      let i = 0;
      while (i < line.length && FORBIDDEN_SET.has(line[i]!)) i += 1;
      if (i > 0) {
        out[out.length - 1] = `${prev}${line.slice(0, i)}`;
        line = line.slice(i);
      }
    }
    if (line.length > 0) out.push(line);
  }
  return out;
}

/**
 * 折行宽度预留：回并一个行首标点会让上一行最多多出约 1 个字的宽度，
 * 因此实际折行宽度先缩进约 1.2 个字宽，确保回并后不超出原容器宽度。
 */
export function punctuationSafeWrapWidth(wrapWidth: number, fontSizePx: number): number {
  const margin = Math.ceil(fontSizePx * 1.2);
  return Math.max(fontSizePx, wrapWidth - margin);
}
