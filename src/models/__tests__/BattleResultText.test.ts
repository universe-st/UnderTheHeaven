import { describe, expect, it } from 'vitest';
import { formatDestinyLossText, settledAmount } from '../BattleResultText';

describe('战斗结算展示纯函数', () => {
  it('settledAmount 在已结算时保留真实 0，不回落为原始值', () => {
    expect(settledAmount(true, 0, 20)).toBe(0);
    expect(settledAmount(true, 35, 20)).toBe(35);
    expect(settledAmount(false, 0, 20)).toBe(20);
  });

  it('免扣时展示为未扣减而非「天命 -0 / -20」', () => {
    expect(formatDestinyLossText(0)).toBe('天命未扣减（卦象减免）');
    expect(formatDestinyLossText(0, '被洗劫：牌库 -2 张')).toBe('天命未扣减（卦象减免） · 被洗劫：牌库 -2 张');
    expect(formatDestinyLossText(20)).toBe('天命 -20');
    expect(formatDestinyLossText(20, '被洗劫：牌库 -2 张')).toBe('天命 -20 · 被洗劫：牌库 -2 张');
  });
});
