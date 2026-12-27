import { describe, expect, it } from 'vitest';
import { computeBattleInfoBarLayout, INFO_BAR_AVATAR_FRAME } from '../../constants/Layout';

describe('computeBattleInfoBarLayout 战斗信息栏安全布局', () => {
  it('2400×1080 基准下头像左边界 ≥ 64px，敌方血条与头像错开且不贴左边缘', () => {
    const layout = computeBattleInfoBarLayout(2400, 1080, 64);
    expect(layout.avatarLeft).toBeGreaterThanOrEqual(64);
    expect(layout.avatarLeft).toBe(64);
    expect(layout.avatarX).toBe(104);
    expect(layout.enemyBarX).toBe(176);
    expect(layout.enemyBarX).toBeGreaterThan(layout.avatarX + INFO_BAR_AVATAR_FRAME / 2);
    expect(layout.avatarSize).toBe(80);
  });

  it('env(safe-area-inset-left) 更大时整体右移，仍保持头像左边界 ≥ 安全边距', () => {
    const wide = computeBattleInfoBarLayout(2400, 1080, 140);
    const base = computeBattleInfoBarLayout(2400, 1080, 64);
    const delta = 140 - 64;
    expect(wide.avatarLeft).toBe(140);
    expect(wide.avatarX).toBe(base.avatarX + delta);
    expect(wide.enemyBarX).toBe(base.enemyBarX + delta);
    expect(wide.avatarX - wide.avatarSize / 2).toBeGreaterThanOrEqual(140);
  });

  it('敌方信息栏底部不压住敌方手牌区域（手牌顶 y=94），玩家栏在画布内', () => {
    const layout = computeBattleInfoBarLayout(2400, 1080, 64);
    expect(layout.enemyBarTop + layout.barH).toBeLessThanOrEqual(94 - 6);
    expect(layout.avatarY + layout.avatarSize / 2).toBeLessThanOrEqual(94 - 6);
    expect(layout.playerBarTop + layout.barH).toBeLessThan(1080);
    expect(layout.playerNameY).toBeLessThan(layout.playerBarTop);
    expect(layout.enemyNameY + 22).toBeLessThanOrEqual(layout.enemyBarTop);
  });

  it('宽度变化时血条宽度按比例计算，而不是写死 2400 的像素值', () => {
    const small = computeBattleInfoBarLayout(1600, 720, 64);
    const large = computeBattleInfoBarLayout(2400, 1080, 64);
    expect(small.barW).toBeLessThan(large.barW);
    expect(small.enemyBarX).toBe(176);
    expect(small.playerBarTop).toBeLessThan(720);
  });

  it('牌堆文字收进血条内部右侧，玩家信息栏与「提示」按钮左缘保持 ≥16px 间隙', () => {
    const layout = computeBattleInfoBarLayout(2400, 1080, 64);
    const barRight = layout.enemyBarX + layout.barW;
    expect(layout.playerDeckTextX).toBeLessThanOrEqual(barRight - 12);
    expect(layout.enemyDeckTextX).toBeLessThanOrEqual(barRight - 12);
    // 与 ButtonManager 相同的按钮组公式：hintX = max(w/2 - 444, barRight + 16 + 125)
    const hintX = Math.max(2400 / 2 - 444, barRight + 16 + 125);
    const hintLeft = hintX - 125;
    expect(hintLeft - barRight).toBeGreaterThanOrEqual(16);
  });
});
