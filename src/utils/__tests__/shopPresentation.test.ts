import { describe, expect, it } from 'vitest';
import {
  LINE_START_FORBIDDEN_PUNCTUATION,
  SHOP_BLOCK_REASON_LABEL,
  SHOP_REBATE_COLOR_ON_DARK,
  SHOP_REBATE_COLOR_ON_PAPER,
  SHOP_STATUS_COLOR_ON_PAPER,
  reflowLineStartPunctuation,
  punctuationSafeWrapWidth,
  shopActionVerb,
  shopCardActionLabel,
  shopDetailActionLabel,
  shopFooterStatus,
  shopPriceView,
} from '../shopPresentation';
import type { ShopItemPricing } from '../shopPresentation';

const character = (price: number): ShopItemPricing => ({ kind: 'character', price });
const buci = (price: number): ShopItemPricing => ({ kind: 'buci', price });
const card = (price: number): ShopItemPricing => ({ kind: 'card', price });
const heal = (price: number): ShopItemPricing => ({ kind: 'heal', price });

describe('shopPriceView 价格展示', () => {
  it('普通正价：售价 N 通宝', () => {
    const view = shopPriceView(120);
    expect(view.isRebate).toBe(false);
    expect(view.label).toBe('售价');
    expect(view.value).toBe('120');
    expect(view.unit).toBe('通宝');
    expect(view.text).toBe('售价 120 通宝');
  });

  it('负价：招募即返 +N 通宝（明确是获得通宝）', () => {
    const view = shopPriceView(-120);
    expect(view.isRebate).toBe(true);
    expect(view.label).toBe('招募即返');
    expect(view.value).toBe('+120');
    expect(view.unit).toBe('通宝');
    expect(view.text).toBe('招募即返 +120 通宝');
    expect(view.text).not.toContain('倒贴');
  });

  it('负价 30 / 45 / 120 与 0 价边界', () => {
    expect(shopPriceView(-30).text).toBe('招募即返 +30 通宝');
    expect(shopPriceView(-45).text).toBe('招募即返 +45 通宝');
    expect(shopPriceView(0).text).toBe('售价 0 通宝');
    expect(shopPriceView(0).isRebate).toBe(false);
  });

  it('正收益色：纸底墨绿、暗底金绿', () => {
    expect(SHOP_REBATE_COLOR_ON_PAPER).toBe('#1e6a3a');
    expect(SHOP_REBATE_COLOR_ON_DARK).toBe('#c8e6a0');
    expect(SHOP_STATUS_COLOR_ON_PAPER.success).toBe(SHOP_REBATE_COLOR_ON_PAPER);
  });
});

describe('商品类型动作动词', () => {
  it('角色 / 卜辞 / 扑克牌 / 天命回复各自成词', () => {
    expect(shopActionVerb('character')).toMatchObject({ compact: '招募', detail: '立即招募', boughtDetail: '已招募' });
    expect(shopActionVerb('buci')).toMatchObject({ compact: '请卦', detail: '立即请卦', boughtDetail: '已请卦' });
    expect(shopActionVerb('card')).toMatchObject({ compact: '购牌', detail: '立即购牌', boughtDetail: '已购牌' });
    expect(shopActionVerb('heal')).toMatchObject({ compact: '回复', detail: '立即回复', boughtDetail: '已回复' });
  });

  it('详情页主按钮：可购时按类型显示准确动词', () => {
    expect(shopDetailActionLabel(character(45), false, null)).toBe('立即招募');
    expect(shopDetailActionLabel(buci(30), false, null)).toBe('立即请卦');
    expect(shopDetailActionLabel(card(10), false, null)).toBe('立即购牌');
    expect(shopDetailActionLabel(heal(30), false, null)).toBe('立即回复');
    expect(shopDetailActionLabel(character(-120), false, null)).toBe('立即招募');
  });

  it('详情页主按钮：已购显示已购态，不可购显示原因', () => {
    expect(shopDetailActionLabel(character(45), true, null)).toBe('已招募');
    expect(shopDetailActionLabel(buci(30), true, null)).toBe('已请卦');
    expect(shopDetailActionLabel(card(10), true, null)).toBe('已购牌');
    expect(shopDetailActionLabel(heal(30), true, null)).toBe('已回复');
    const reasons = Object.keys(SHOP_BLOCK_REASON_LABEL) as (keyof typeof SHOP_BLOCK_REASON_LABEL)[];
    for (const reason of reasons) {
      expect(shopDetailActionLabel(character(45), false, reason)).toBe(SHOP_BLOCK_REASON_LABEL[reason]);
    }
  });

  it('卡面按钮：可购用紧凑动词，已购保持「已 购」，不可购显示原因', () => {
    expect(shopCardActionLabel(character(45), false, null)).toBe('招募');
    expect(shopCardActionLabel(buci(30), false, null)).toBe('请卦');
    expect(shopCardActionLabel(card(10), false, null)).toBe('购牌');
    expect(shopCardActionLabel(heal(30), false, null)).toBe('回复');
    expect(shopCardActionLabel(character(45), true, null)).toBe('已 购');
    expect(shopCardActionLabel(character(45), false, 'roster_full')).toBe('阵容已满');
    expect(shopCardActionLabel(buci(30), false, 'buci_bar_full')).toBe('卜辞栏已满');
    expect(shopCardActionLabel(heal(30), false, 'destiny_full')).toBe('天命已满');
    expect(shopCardActionLabel(card(10), false, 'insufficient')).toBe('通宝不足');
  });
});

describe('shopFooterStatus 详情页状态行', () => {
  it('普通可购：余额 N 通宝', () => {
    expect(shopFooterStatus(character(45), { tongbao: 100 }, false, null)).toEqual({
      text: '余额 100 通宝',
      tone: 'normal',
    });
    expect(shopFooterStatus(buci(30), { tongbao: 100 }, false, null).text).toBe('余额 100 通宝');
  });

  it('负价可购：明确写出「招募后通宝 +120」并保留当前余额', () => {
    const status = shopFooterStatus(character(-120), { tongbao: 100 }, false, null);
    expect(status.tone).toBe('success');
    expect(status.text).toBe('招募后通宝 +120 · 当前余额 100');
    expect(status.text).toContain('招募后通宝 +120');
    expect(shopFooterStatus(character(-30), { tongbao: 40 }, false, null).text).toBe(
      '招募后通宝 +30 · 当前余额 40',
    );
  });

  it('已购：按商品类型显示已购与不可重复，负价显示已返通宝', () => {
    expect(shopFooterStatus(character(45), { tongbao: 100 }, true, null)).toEqual({
      text: '已招募，不可重复购买',
      tone: 'muted',
    });
    expect(shopFooterStatus(buci(30), { tongbao: 100 }, true, null).text).toBe('已请卦，不可重复购买');
    expect(shopFooterStatus(card(10), { tongbao: 100 }, true, null).text).toBe('已购牌，不可重复购买');
    expect(shopFooterStatus(heal(30), { tongbao: 100 }, true, null).text).toBe('已回复，不可重复购买');
    expect(shopFooterStatus(character(-120), { tongbao: 220 }, true, null)).toEqual({
      text: '已招募，通宝已 +120',
      tone: 'muted',
    });
  });

  it('余额不足：显示当前余额与差额', () => {
    expect(shopFooterStatus(character(45), { tongbao: 20 }, false, 'insufficient')).toEqual({
      text: '余额 20 通宝 · 还差 25',
      tone: 'warn',
    });
    expect(shopFooterStatus(card(10), { tongbao: 3 }, false, 'insufficient').text).toBe('余额 3 通宝 · 还差 7');
    // 负价仅在余额低到无法结算返利时才可能不足：差额 = price - tongbao，仍为正数
    expect(shopFooterStatus(character(-120), { tongbao: -200 }, false, 'insufficient').text).toBe(
      '余额 -200 通宝 · 还差 80',
    );
  });

  it('队伍满 / 已拥有 / 卜辞栏满 / 天命已满等 blockReason 文案', () => {
    const run = { tongbao: 999 };
    expect(shopFooterStatus(character(45), run, false, 'roster_full')).toEqual({
      text: '阵容已满，暂不可招募',
      tone: 'warn',
    });
    expect(shopFooterStatus(character(45), run, false, 'owned')).toEqual({
      text: '已拥有，暂不可招募',
      tone: 'warn',
    });
    expect(shopFooterStatus(buci(30), run, false, 'buci_bar_full')).toEqual({
      text: '卜辞栏已满，暂不可请卦',
      tone: 'warn',
    });
    expect(shopFooterStatus(heal(30), run, false, 'destiny_full')).toEqual({
      text: '天命已满，暂不可回复',
      tone: 'warn',
    });
  });

  it('不可购原因标签与 ShopBlockReason 类型一一对应', () => {
    expect(SHOP_BLOCK_REASON_LABEL).toEqual({
      insufficient: '通宝不足',
      roster_full: '阵容已满',
      owned: '已拥有',
      buci_bar_full: '卜辞栏已满',
      destiny_full: '天命已满',
    });
  });
});

describe('reflowLineStartPunctuation 行首标点禁则', () => {
  it('行首逗号 / 句号并入上一行', () => {
    expect(reflowLineStartPunctuation(['若严嵩在最后一个站位', '，则移动至队伍最前。'])).toEqual([
      '若严嵩在最后一个站位，',
      '则移动至队伍最前。',
    ]);
    expect(reflowLineStartPunctuation(['前一行', '。后一行'])).toEqual(['前一行。', '后一行']);
  });

  it('连续禁则标点（省略号 / 引号 + 句号）整体回并', () => {
    expect(reflowLineStartPunctuation(['他说', '……」'])).toEqual(['他说……」']);
    expect(reflowLineStartPunctuation(['一句', '。”下一句'])).toEqual(['一句。”', '下一句']);
  });

  it('整行只有标点时合并后不产生空行', () => {
    expect(reflowLineStartPunctuation(['前文', '，。', '后文'])).toEqual(['前文，。', '后文']);
  });

  it('无需处理的行原样保留，首行行首标点保留', () => {
    const lines = ['第一行', '第二行没有禁则', '第三行！'];
    expect(reflowLineStartPunctuation(lines)).toEqual(lines);
    expect(reflowLineStartPunctuation(['，首行标点', '下一行'])).toEqual(['，首行标点', '下一行']);
  });

  it('空行作为段落分隔，不跨空行合并', () => {
    expect(reflowLineStartPunctuation(['第一段', '', '，第二段'])).toEqual(['第一段', '', '，第二段']);
  });

  it('所有禁则标点都能被识别（取首字符逐个验证）', () => {
    const chars = LINE_START_FORBIDDEN_PUNCTUATION.split('');
    for (const ch of chars) {
      expect(reflowLineStartPunctuation(['上一行', `${ch}下一行`])).toEqual([`上一行${ch}`, '下一行']);
    }
  });

  it('重排不改变字序与字符总量（空行除外）', () => {
    const lines = ['（常驻被动）除该角色牌和其左右两张牌外，玩家方其他角色', '的技能均无法触发或发动；当其它角色触发或发动技能后', '，若严嵩在最后一个站位，则移动至队伍最前。'];
    const fixed = reflowLineStartPunctuation(lines);
    expect(fixed.every((line) => !LINE_START_FORBIDDEN_PUNCTUATION.includes(line[0] ?? ''))).toBe(true);
    expect(fixed.join('')).toBe(lines.join(''));
  });

  it('长技能 / 32 字卜辞风格文本回并后行数不超过原行数', () => {
    const lines = [
      '（常驻被动）除该角色牌和其左右两张牌外，玩家方其他角色',
      '的技能均无法触发或发动；当其它角色触发或发动技能后',
      '，若严嵩在最后一个站位，则移动至队伍最前。',
    ];
    const fixed = reflowLineStartPunctuation(lines);
    expect(fixed.length).toBeLessThanOrEqual(lines.length);
    expect(fixed[1]).toBe('的技能均无法触发或发动；当其它角色触发或发动技能后，');
    expect(fixed[2]).toBe('若严嵩在最后一个站位，则移动至队伍最前。');
  });
});

describe('punctuationSafeWrapWidth 折行宽度预留', () => {
  it('缩进约 1.2 字宽，回并后不超出原容器', () => {
    const wrapWidth = 732;
    const fontSize = 30;
    const safe = punctuationSafeWrapWidth(wrapWidth, fontSize);
    expect(safe).toBeLessThan(wrapWidth);
    expect(wrapWidth - safe).toBe(Math.ceil(fontSize * 1.2));
    expect(wrapWidth - safe).toBeGreaterThanOrEqual(fontSize);
  });

  it('极窄容器不返回负数 / 小于字宽', () => {
    expect(punctuationSafeWrapWidth(40, 26)).toBe(26);
    expect(punctuationSafeWrapWidth(10, 26)).toBe(26);
  });
});
