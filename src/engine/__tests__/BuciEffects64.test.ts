import { describe, it, expect } from 'vitest';
import { createNewRun, getBuciMods, ROSTER_MAX } from '../../models/RunState';
import type { BuCiCard, RunState, MapNode } from '../../models/RunState';
import { PLAYER_CHARACTER_LIST } from '../../models/Character';
import { HEXAGRAM_CATALOG, generateShopStock, purchase, sellBuci, effectiveRefreshPrice, REFRESH_BASE_PRICE } from '../../models/Shop';
import type { ShopItem } from '../../models/Shop';
import { createRng } from '../MapGenerator';
import { applyEventChoice } from '../../models/Events';
import type { GameEvent } from '../../models/Events';
import {
  useSimpleActive,
  simpleActiveBlockReason,
  findBuci,
  triggerDestinyUpOnBattleWin,
  triggerWinHealIfLow,
  adjustBattleReward,
  triggerDropCardOnWin,
  triggerSealOnWin,
  triggerPoolScoreUpOnWin,
  mitigateDefeat,
  triggerRecruitDiscountAfterDefeat,
  applyBuciSellHooks,
  applyBuciPurchaseHooks,
  applyNodeEnterHooks,
  applyShopEnterHooks,
  resolveRemoveCharacter,
  resolveRemoveCardsForTongbao,
  resolveGrantSealToPool,
  resolveCopyCardToPool,
  resolveRemoveCardHeal,
  battleStartBuciMods,
  resolvePassAnyNode,
  resolveAdvanceFloor,
} from '../BuciEffects';

/** 从目录取一张卦，注入栏位 */
function cardFromCatalog(id: string, count = 1): BuCiCard {
  const entry = HEXAGRAM_CATALOG.find((e) => e.buci.id === id);
  if (!entry) throw new Error(`目录无此卦: ${id}`);
  return { ...entry.buci, count };
}

function makeRun(cards: BuCiCard[]): RunState {
  const run = createNewRun(createRng(1));
  run.buciCards = cards;
  run.tongbao = 1000;
  return run;
}

// ═══ 新主动（纯数值）═══

describe('新主动卦（useSimpleActive）', () => {
  it('山天大畜：天命上限 +20', () => {
    const run = makeRun([cardFromCatalog('hex_shan_tian_da_xu')]);
    const m0 = run.destinyMax;
    expect(useSimpleActive(run, 'hex_shan_tian_da_xu')).toContain('+20');
    expect(run.destinyMax).toBe(m0 + 20);
    expect(findBuci(run, 'hex_shan_tian_da_xu')).toBeNull();
  });

  it('艮为山：获得 60 护盾；先有山地剥则护盾 +50%（90）且被动消耗', () => {
    const run = makeRun([cardFromCatalog('hex_gen_wei_shan'), cardFromCatalog('hex_shan_di_bo')]);
    useSimpleActive(run, 'hex_gen_wei_shan');
    expect(getBuciMods(run).destinyShield).toBe(90); // 60 × 1.5
    expect(run.buciCards.find((c) => c.id === 'hex_shan_di_bo')).toBeUndefined(); // 山地剥已消耗
  });

  it('兑为泽：天命 +60（一次性，无常驻恢复加成）', () => {
    const run = makeRun([cardFromCatalog('hex_dui_wei_ze'), cardFromCatalog('hex_tian_huo_tong_ren')]);
    run.destinyMax = 200;
    run.destiny = 50;
    useSimpleActive(run, 'hex_dui_wei_ze');
    expect(run.destiny).toBe(110); // +60
    expect(findBuci(run, 'hex_dui_wei_ze')).toBeNull(); // 主动使用后消耗
    const d0 = run.destiny;
    triggerDestinyUpOnBattleWin(run, 'normal');
    expect(run.destiny).toBe(d0 + 10); // 天火同人无恢复加成
  });

  it('泽风大过：天命 +35，下一场战斗胜利奖励 -20', () => {
    const run = makeRun([cardFromCatalog('hex_ze_feng_da_guo')]);
    run.destinyMax = 200; // 固定上限，使 50+35=85 不被初始 80 上限截断
    run.destiny = 50;
    useSimpleActive(run, 'hex_ze_feng_da_guo');
    expect(run.destiny).toBe(85);
    expect(getBuciMods(run).nextBattleRewardPenalty).toBe(20);
  });

  it('坎为水：通宝 +150（一次性，无常驻利息）', () => {
    const run = makeRun([cardFromCatalog('hex_kan_wei_shui')]);
    const t0 = run.tongbao;
    useSimpleActive(run, 'hex_kan_wei_shui');
    expect(run.tongbao).toBe(t0 + 150);
    expect(findBuci(run, 'hex_kan_wei_shui')).toBeNull(); // 主动使用后消耗
  });

  it('地天泰：随机招募一名未招募角色入阵容；地泽临：下次招募折扣；水山蹇：免费刷新；离为火：下一场气数上限；火泽睽：移敌牌', () => {
    const run = makeRun([
      cardFromCatalog('hex_di_tian_tai'),
      cardFromCatalog('hex_di_ze_lin'),
      cardFromCatalog('hex_shui_shan_jian'),
      cardFromCatalog('hex_li_wei_huo'),
      cardFromCatalog('hex_huo_ze_kui'),
    ]);
    run.roster = ['hanxin'];
    const rosterBefore = run.roster.length;
    useSimpleActive(run, 'hex_di_tian_tai');
    expect(run.roster.length).toBe(rosterBefore + 1); // 随机招募一名
    useSimpleActive(run, 'hex_di_ze_lin');
    useSimpleActive(run, 'hex_shui_shan_jian');
    useSimpleActive(run, 'hex_li_wei_huo');
    useSimpleActive(run, 'hex_huo_ze_kui');
    const mods = getBuciMods(run);
    expect(mods.recruitDiscount).toBe(30);
    expect(mods.freeRefreshCount).toBe(5);
    expect(mods.vitalityUpNextBattle).toBe(150);
    expect(mods.removeEnemyCardNext).toBe(true);
    expect(findBuci(run, 'hex_di_tian_tai')).toBeNull(); // 地天泰主动使用后消耗
  });

  it('泽山咸：使用其他主动卦时额外回 15 天命', () => {
    const run = makeRun([cardFromCatalog('hex_shan_tian_da_xu'), cardFromCatalog('hex_ze_shan_xian')]);
    run.destiny = 50;
    useSimpleActive(run, 'hex_shan_tian_da_xu');
    expect(run.destiny).toBe(65); // +15 泽山咸
    expect(findBuci(run, 'hex_ze_shan_xian')).toBeNull();
  });

  it('泽火革：改为通宝 +90', () => {
    const run = makeRun([cardFromCatalog('hex_ze_huo_ge')]);
    const t0 = run.tongbao;
    expect(useSimpleActive(run, 'hex_ze_huo_ge')).toContain('+90');
    expect(run.tongbao).toBe(t0 + 90);
    expect(findBuci(run, 'hex_ze_huo_ge')).toBeNull();
  });

  it('地天泰：阵容已满时不可用、不消耗', () => {
    const run = makeRun([cardFromCatalog('hex_di_tian_tai')]);
    run.roster = PLAYER_CHARACTER_LIST.slice(0, ROSTER_MAX).map((c) => c.id);
    expect(simpleActiveBlockReason(run, run.buciCards[0]!)).toBe('阵容已满，无法招募');
    expect(useSimpleActive(run, 'hex_di_tian_tai')).toBeNull();
    expect(findBuci(run, 'hex_di_tian_tai')).not.toBeNull();
  });

  it('地天泰招募成功同样触发「招募时」卦象（地风升回 10 天命并消耗）', () => {
    const run = makeRun([cardFromCatalog('hex_di_tian_tai'), cardFromCatalog('hex_di_feng_sheng')]);
    run.roster = ['hanxin'];
    run.destiny = 50;
    const desc = useSimpleActive(run, 'hex_di_tian_tai');
    expect(run.roster).toHaveLength(2);
    expect(run.destiny).toBe(60);
    expect(desc).toContain('地风升');
    expect(findBuci(run, 'hex_di_feng_sheng')).toBeNull();
  });
});

// ═══ 战败修正链 ═══

describe('mitigateDefeat 战败扣减修正链', () => {
  it('山雷颐：本局首次战败免扣', () => {
    const run = makeRun([cardFromCatalog('hex_shan_lei_yi')]);
    const { loss } = mitigateDefeat(run, 20);
    expect(loss).toBe(0);
    expect(findBuci(run, 'hex_shan_lei_yi')).toBeNull();
  });

  it('天水讼：抵挡战败扣减', () => {
    const run = makeRun([cardFromCatalog('hex_tian_shui_song')]);
    const { loss } = mitigateDefeat(run, 20);
    expect(loss).toBe(0);
  });

  it('火水未济：战败改为天命上限 -10', () => {
    const run = makeRun([cardFromCatalog('hex_huo_shui_wei_ji')]);
    const m0 = run.destinyMax;
    const { loss } = mitigateDefeat(run, 20);
    expect(loss).toBe(0);
    expect(run.destinyMax).toBe(m0 - 10);
  });

  it('火水未济：天命高于新上限时同步压到新上限（避免 destiny > destinyMax 的坏档）', () => {
    const run = makeRun([cardFromCatalog('hex_huo_shui_wei_ji')]);
    run.destinyMax = 80;
    run.destiny = 75;
    const { loss } = mitigateDefeat(run, 20);
    expect(loss).toBe(0);
    expect(run.destinyMax).toBe(70);
    expect(run.destiny).toBe(70);
    expect(run.destiny).toBeLessThanOrEqual(run.destinyMax);
  });

  it('山风蛊：扣减减半（向上取整），并返还 25 通宝', () => {
    const run = makeRun([cardFromCatalog('hex_shan_feng_gu')]);
    const t0 = run.tongbao;
    const { loss } = mitigateDefeat(run, 21);
    expect(loss).toBe(11); // ceil(21/2)
    expect(run.tongbao).toBe(t0 + 25);
    expect(findBuci(run, 'hex_shan_feng_gu')).toBeNull();
  });

  it('护盾吸收扣减', () => {
    const run = makeRun([]);
    run.buciMods = { destinyShield: 30 };
    const { loss, notes } = mitigateDefeat(run, 20);
    expect(loss).toBe(0);
    expect(getBuciMods(run).destinyShield).toBe(10);
    expect(notes.some((n) => n.includes('护盾'))).toBe(true);
  });

  it('地火明夷：战败后下次招募 -50%', () => {
    const run = makeRun([cardFromCatalog('hex_di_huo_ming_yi')]);
    triggerRecruitDiscountAfterDefeat(run);
    expect(getBuciMods(run).recruitDiscountAfterDefeat).toBe(50);
    expect(findBuci(run, 'hex_di_huo_ming_yi')).toBeNull();
  });
});

// ═══ 战斗胜利奖励 ═══

describe('adjustBattleReward 战斗胜利奖励', () => {
  it('雷地豫 ×2 且消耗', () => {
    const run = makeRun([cardFromCatalog('hex_lei_di_yu')]);
    const { reward } = adjustBattleReward(run, 'normal', 10);
    expect(reward).toBe(20);
    expect(findBuci(run, 'hex_lei_di_yu')).toBeNull();
  });

  it('雷天大壮仅 Boss 节点 ×2', () => {
    const run = makeRun([cardFromCatalog('hex_lei_tian_da_zhuang')]);
    expect(adjustBattleReward(run, 'normal', 10).reward).toBe(10); // 非 Boss 不触发（卦保留）
    expect(findBuci(run, 'hex_lei_tian_da_zhuang')).not.toBeNull();
    expect(adjustBattleReward(run, 'boss', 10).reward).toBe(20);
    expect(findBuci(run, 'hex_lei_tian_da_zhuang')).toBeNull();
  });

  it('雷山小过 +25、火地晋精英 +50、火山旅 +25、泽风大过 -20 组合', () => {
    const run = makeRun([
      cardFromCatalog('hex_lei_shan_xiao_guo'),
      cardFromCatalog('hex_huo_di_jin'),
      cardFromCatalog('hex_huo_shan_lv'),
    ]);
    run.buciMods = { nextBattleRewardPenalty: 20 };
    const { reward } = adjustBattleReward(run, 'elite', 10);
    expect(reward).toBe(10 + 25 + 50 + 25 - 20); // 90
    expect(getBuciMods(run).nextBattleRewardPenalty).toBe(0);
  });

  it('泽水困：天命 <30 时胜利回 20，否则不触发', () => {
    const run = makeRun([cardFromCatalog('hex_ze_shui_kun')]);
    run.destiny = 20;
    triggerWinHealIfLow(run);
    expect(run.destiny).toBe(40);
    expect(findBuci(run, 'hex_ze_shui_kun')).toBeNull();
    // 再买一张，天命高于阈值不触发
    run.buciCards.push(cardFromCatalog('hex_ze_shui_kun'));
    run.destiny = 50;
    expect(triggerWinHealIfLow(run)).toBeNull();
    expect(findBuci(run, 'hex_ze_shui_kun')).not.toBeNull();
  });
});

// ═══ 牌库类胜利效果 ═══

describe('牌库类胜利/交互效果', () => {
  it('火天大有：胜利获得 8 张随机扑克牌入牌库', () => {
    const run = makeRun([cardFromCatalog('hex_huo_tian_da_you')]);
    const n0 = run.cardPool.length;
    triggerDropCardOnWin(run, createRng(7));
    expect(run.cardPool.length).toBe(n0 + 8);
    expect(findBuci(run, 'hex_huo_tian_da_you')).toBeNull();
  });

  it('火风鼎：胜利时牌库随机 3 张获四象印（牌库只有 2 张则 2 张都带印）', () => {
    const run = makeRun([cardFromCatalog('hex_huo_feng_ding')]);
    run.cardPool = [
      { uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 },
      { uid: 'b', suit: 'heart', rank: 9, rankLabel: '9', score: 9 },
    ];
    triggerSealOnWin(run, createRng(3));
    expect(run.cardPool.every((c) => c.seal !== undefined)).toBe(true);
  });

  it('风泽中孚：胜利时牌库随机 4 张各 +2 点数', () => {
    const run = makeRun([cardFromCatalog('hex_feng_ze_zhong_fu')]);
    run.cardPool = [
      { uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 },
      { uid: 'b', suit: 'heart', rank: 9, rankLabel: '9', score: 9 },
      { uid: 'c', suit: 'club', rank: 5, rankLabel: '5', score: 5 },
      { uid: 'd', suit: 'diamond', rank: 8, rankLabel: '8', score: 8 },
      { uid: 'e', suit: 'spade', rank: 10, rankLabel: '10', score: 10 },
    ];
    triggerPoolScoreUpOnWin(run, createRng(5));
    const boosted = run.cardPool.filter((c) => c.score > c.rank).length;
    expect(boosted).toBe(4);
    for (const c of run.cardPool) {
      expect(c.score === c.rank || c.score === c.rank + 2).toBe(true);
    }
  });

  it('巽为风：移除最多 3 张牌，每张 +8 通宝', () => {
    const run = makeRun([cardFromCatalog('hex_xun_wei_feng')]);
    run.cardPool = [
      { uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 },
      { uid: 'b', suit: 'heart', rank: 9, rankLabel: '9', score: 9 },
    ];
    const t0 = run.tongbao;
    resolveRemoveCardsForTongbao(run, ['a', 'b', 'missing']);
    expect(run.cardPool).toHaveLength(0);
    expect(run.tongbao).toBe(t0 + 16);
    expect(findBuci(run, 'hex_xun_wei_feng')).toBeNull();
  });

  it('坤为地：牌库 7 选 2 赐玄武印', () => {
    const run = makeRun([cardFromCatalog('hex_kun_wei_di')]);
    run.cardPool = [
      { uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 },
      { uid: 'b', suit: 'heart', rank: 9, rankLabel: '9', score: 9 },
      { uid: 'c', suit: 'club', rank: 5, rankLabel: '5', score: 5 },
    ];
    resolveGrantSealToPool(run, ['a', 'c']);
    expect(run.cardPool.find((c) => c.uid === 'a')!.seal).toBe('xuanwu');
    expect(run.cardPool.find((c) => c.uid === 'c')!.seal).toBe('xuanwu');
    expect(run.cardPool.find((c) => c.uid === 'b')!.seal).toBeUndefined();
  });

  it('风火家人：复制 2 张入牌库', () => {
    const run = makeRun([cardFromCatalog('hex_feng_huo_jia_ren')]);
    run.cardPool = [{ uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 }];
    resolveCopyCardToPool(run, 'a');
    expect(run.cardPool).toHaveLength(3);
    expect(run.cardPool[1]!.uid).not.toBe('a');
  });

  it('山泽损：移除 1 张牌，天命 +20', () => {
    const run = makeRun([cardFromCatalog('hex_shan_ze_sun')]);
    run.cardPool = [{ uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 }];
    run.destiny = 50;
    resolveRemoveCardHeal(run, 'a');
    expect(run.cardPool).toHaveLength(0);
    expect(run.destiny).toBe(70);
  });

  it('天风姤 + 地雷复：移除角色回天命并返还 45 通宝', () => {
    const run = makeRun([cardFromCatalog('hex_tian_feng_gou'), cardFromCatalog('hex_di_lei_fu')]);
    run.roster = ['hanxin', 'zhangfei'];
    run.destiny = 50;
    const t0 = run.tongbao;
    const desc = resolveRemoveCharacter(run, 'zhangfei');
    expect(desc).toContain('返还 45 通宝');
    expect(run.roster).toEqual(['hanxin']);
    expect(run.tongbao).toBe(t0 + 45);
  });
});

// ═══ 商店钩子 ═══

describe('商店 / 出售 / 刷新钩子', () => {
  it('applyBuciSellHooks：水天需返全价 +20，地山谦额外 +200%', () => {
    const run = makeRun([cardFromCatalog('hex_shui_tian_xu'), cardFromCatalog('hex_di_shan_qian')]);
    expect(applyBuciSellHooks(run, 10)).toBe(120); // (10×2+20)×3
    expect(run.buciCards).toHaveLength(0);
    // 无增益卦
    expect(applyBuciSellHooks(makeRun([]), 10)).toBe(10);
  });

  it('sellBuci：出售返还并入账（地山谦 +200%）', () => {
    const run = makeRun([cardFromCatalog('hex_di_shan_qian'), cardFromCatalog('hex_qian_wei_tian')]);
    const t0 = run.tongbao;
    const refund = sellBuci(run, 'hex_qian_wei_tian'); // 50/2=25 → ×3 = 75
    expect(refund).toBe(75);
    expect(run.tongbao).toBe(t0 + 75);
    expect(run.buciCards.some((c) => c.id === 'hex_qian_wei_tian')).toBe(false);
  });

  it('purchase 角色：地水师赐印 + 地风升回天命 + 招募折扣消耗', () => {
    const run = makeRun([cardFromCatalog('hex_di_shui_shi'), cardFromCatalog('hex_di_feng_sheng')]);
    run.cardPool = [{ uid: 'a', suit: 'spade', rank: 7, rankLabel: '7', score: 7 }];
    run.destiny = 50;
    run.buciMods = { recruitDiscount: 30, recruitDiscountAfterDefeat: 50 };
    const item: ShopItem = { kind: 'character', characterId: 'zhangfei', price: 75 };
    expect(purchase(run, item)).toBe(true);
    expect(run.roster).toContain('zhangfei');
    expect(run.cardPool[0]!.seal).toBe('xuanwu');
    expect(run.destiny).toBe(60); // 地风升 +10
    expect(getBuciMods(run).recruitDiscount).toBe(0);
    expect(getBuciMods(run).recruitDiscountAfterDefeat).toBe(0);
  });

  it('purchase 扑克牌：风雷益免单+3 张，风天小畜 +6 张，水泽节全额返利（均一次性）', () => {
    const run = makeRun([cardFromCatalog('hex_feng_lei_yi'), cardFromCatalog('hex_feng_tian_xiao_chu'), cardFromCatalog('hex_shui_ze_jie')]);
    const t0 = run.tongbao;
    const item: ShopItem = { kind: 'card', card: { uid: 'x', suit: 'spade', rank: 10, rankLabel: '10', score: 10 }, price: 10 };
    expect(purchase(run, item)).toBe(true);
    // 10 支出；风雷益返 10（免单）；水泽节返还 100%×10=10；扑克牌 1 张 + 风雷益 3 张 + 风天小畜 6 张
    expect(run.tongbao).toBe(t0 - 10 + 10 + 10);
    expect(run.cardPool.length).toBe(1 + 3 + 6);
    // 三张卦均一次性消耗
    expect(findBuci(run, 'hex_feng_lei_yi')).toBeNull();
    expect(findBuci(run, 'hex_feng_tian_xiao_chu')).toBeNull();
    expect(findBuci(run, 'hex_shui_ze_jie')).toBeNull();
  });

  it('effectiveRefreshPrice：refreshFixed 固定价 / 免费次数优先', () => {
    const run = makeRun([]);
    run.buciMods = { refreshFixed: 5 };
    expect(effectiveRefreshPrice(run, 9)).toBe(5);
    run.buciMods = { refreshFixed: 5, freeRefreshCount: 1 };
    expect(effectiveRefreshPrice(run, 9)).toBe(0);
    expect(effectiveRefreshPrice(makeRun([]), 3)).toBe(REFRESH_BASE_PRICE + 3);
  });

  it('generateShopStock：水地比下一次商店折扣只作用一次库存（一次性）', () => {
    const run = makeRun([cardFromCatalog('hex_shui_di_bi')]);
    applyShopEnterHooks(run);
    expect(getBuciMods(run).nextShopDiscount).toBe(15); // 进店触发已设下一次折扣
    // 第一次生成库存：水地比折扣计入商品价（若出天命回复则 30×0.85=26）
    const first = generateShopStock(run, createRng(1));
    for (const item of first) {
      if (item.kind === 'heal') expect(item.price).toBe(26);
    }
    expect(getBuciMods(run).nextShopDiscount).toBe(0); // 折扣只作用本次库存后清空
    // 第二次生成：折扣已清空，恢复正常价
    for (let seed = 2; seed <= 30; seed++) {
      const later = generateShopStock(run, createRng(seed));
      for (const item of later) {
        if (item.kind === 'heal') expect(item.price).toBe(30);
      }
    }
    expect(findBuci(run, 'hex_shui_di_bi')).toBeNull(); // 卡片进店时已消耗
  });

  it('applyShopEnterHooks：水风井+30、雷风恒+45 均进店直接给通宝；其余设下一次修饰并一次性消耗', () => {
    const run = makeRun([
      cardFromCatalog('hex_shui_feng_jing'),
      cardFromCatalog('hex_ze_lei_sui'),
      cardFromCatalog('hex_lei_feng_heng'),
      cardFromCatalog('hex_feng_shan_jian'),
      cardFromCatalog('hex_shui_di_bi'),
    ]);
    run.destiny = 50;
    const t0 = run.tongbao;
    applyShopEnterHooks(run);
    const mods = getBuciMods(run);
    // 水风井 +30、雷风恒 +45 直接入账；泽雷随回 12 天命
    expect(run.tongbao).toBe(t0 + 30 + 45);
    expect(run.destiny).toBe(62);
    // 风山渐：设下一次带印概率 +75%；水地比：设下一次折扣 15%
    expect(mods.refreshFixed).toBeNull();
    expect(mods.sealChanceUp).toBe(75);
    expect(mods.nextShopDiscount).toBe(15);
    expect(run.buciCards).toHaveLength(0); // 全部一次性消耗
  });

  it('applyNodeEnterHooks：水雷屯 进入节点直接 +30 通宝（一次性）', () => {
    const run = makeRun([cardFromCatalog('hex_shui_lei_tun')]);
    const t0 = run.tongbao;
    applyNodeEnterHooks(run);
    expect(run.tongbao).toBe(t0 + 30);
    expect(findBuci(run, 'hex_shui_lei_tun')).toBeNull();
  });

  it('场景发放：水雷屯进节点 / 水风井进店 / 泽雷随进店均一次性直接结算', () => {
    const run = makeRun([cardFromCatalog('hex_shui_lei_tun'), cardFromCatalog('hex_shui_feng_jing'), cardFromCatalog('hex_ze_lei_sui')]);
    run.destiny = 50;
    applyNodeEnterHooks(run);
    applyShopEnterHooks(run);
    expect(run.tongbao).toBe(1000 + 30 + 30);
    expect(run.destiny).toBe(62);
    expect(run.buciCards).toHaveLength(0); // 三张均消耗
  });
});

// ═══ 战斗开始（局内）═══

describe('battleStartBuciMods 局内战斗开始', () => {
  it('读取离为火气数上限、触发火雷噬嗑/风地观/风水涣/火泽睽', () => {
    const run = makeRun([
      cardFromCatalog('hex_li_wei_huo'),
      cardFromCatalog('hex_huo_lei_shi_ke'),
      cardFromCatalog('hex_feng_di_guan'),
      cardFromCatalog('hex_feng_shui_huan'),
      cardFromCatalog('hex_huo_ze_kui'),
    ]);
    // 主动卦先使用（离为火设下一场气数、火泽睽设移敌牌标记）
    useSimpleActive(run, 'hex_li_wei_huo');
    useSimpleActive(run, 'hex_huo_ze_kui');
    const mods = battleStartBuciMods(run);
    expect(mods.vitalityBonus).toBe(150);
    expect(mods.coefficientBoost).toBe(1);
    expect(mods.handBonus).toBe(1);
    expect(mods.enemyHandDown).toBe(1);
    expect(mods.removeEnemyCards).toBe(true);
    expect(run.buciCards).toHaveLength(0); // 一次性全部消耗
    // 二次调用不再有一/次性效果（离为火也按下一场一次性，已清除）
    const mods2 = battleStartBuciMods(run);
    expect(mods2.coefficientBoost).toBe(0);
    expect(mods2.removeEnemyCards).toBe(false);
    expect(mods2.vitalityBonus).toBe(0);
  });
});

// ═══ 地图行动卦 ═══

describe('地图行动卦（震为雷 / 雷泽归妹）', () => {
  it('震为雷：任意通过一个节点，按类型结算胜利并消耗', () => {
    const run = makeRun([cardFromCatalog('hex_zhen_wei_lei')]);
    const node: MapNode = { id: 'n1', type: 'normal', floor: 1, index: 0, cleared: false };
    const t0 = run.tongbao;
    const result = resolvePassAnyNode(run, node);
    expect(result).not.toBeNull();
    expect(node.cleared).toBe(true);
    expect(run.tongbao).toBeGreaterThan(t0); // 通宝 + 利息
    expect(findBuci(run, 'hex_zhen_wei_lei')).toBeNull();
    // 已通过节点不可重复结算
    expect(resolvePassAnyNode(run, node)).toBeNull();
  });

  it('雷泽归妹：跳过本层剩余节点，推进一层；最后一层不可用', () => {
    const run = makeRun([cardFromCatalog('hex_lei_ze_gui_mei')]);
    run.layers[0] = [
      { id: 'a', type: 'normal', floor: 1, index: 0, cleared: false },
      { id: 'b', type: 'normal', floor: 1, index: 1, cleared: true },
    ];
    const f0 = run.floor;
    expect(resolveAdvanceFloor(run)).toBe(f0 + 1);
    expect(run.layers[0]!.find((n) => n.id === 'a')!.cleared).toBe(true); // 被跳节点标记为通过
    expect(findBuci(run, 'hex_lei_ze_gui_mei')).toBeNull();
    // 最后一层不可推进
    const run2 = makeRun([cardFromCatalog('hex_lei_ze_gui_mei')]);
    run2.floor = 36;
    expect(resolveAdvanceFloor(run2)).toBeNull();
    expect(findBuci(run2, 'hex_lei_ze_gui_mei')).not.toBeNull(); // 不消耗
  });
});

// ═══ 事件卦象钩子（Events.applyEventChoice 集成） ═══

describe('事件卦象钩子', () => {
  function eventWith(choice: { label: string; effect: GameEvent['choices'][0]['effect'] }): GameEvent {
    return {
      id: 'test_event', title: '测试事件', pool: 'common', floors: [1, 36],
      trigger: [], oncePerRun: false, description: '测试',
      choices: [choice],
    };
  }

  it('雷水解：事件通宝代价免除（10 → 0）', () => {
    const run = makeRun([cardFromCatalog('hex_lei_shui_jie')]);
    const t0 = run.tongbao;
    const result = applyEventChoice(run, eventWith({ label: 'x', effect: { type: 'destiny_random', cost: 10, winChance: 1, win: 15, lose: 0 } }), 0, createRng(1));
    expect(result.success).toBe(true);
    expect(run.tongbao).toBe(t0);
    expect(findBuci(run, 'hex_lei_shui_jie')).toBeNull();
  });

  it('山水蒙：抵挡一次事件天命扣减（天命 -8 → 0）', () => {
    const run = makeRun([cardFromCatalog('hex_shan_shui_meng')]);
    run.destiny = 50;
    applyEventChoice(run, eventWith({ label: 'x', effect: { type: 'destiny', amount: -8 } }), 0, createRng(1));
    expect(run.destiny).toBe(50);
    expect(findBuci(run, 'hex_shan_shui_meng')).toBeNull();
  });

  it('雷火丰：事件通宝奖励翻倍（+10 → +20）', () => {
    const run = makeRun([cardFromCatalog('hex_lei_huo_feng')]);
    const t0 = run.tongbao;
    applyEventChoice(run, eventWith({ label: 'x', effect: { type: 'tongbao', amount: 10 } }), 0, createRng(1));
    expect(run.tongbao).toBe(t0 + 20);
    expect(findBuci(run, 'hex_lei_huo_feng')).toBeNull();
  });

  it('泽地萃：非负面选项额外回 8 天命（天命 +8 → +16）', () => {
    const run = makeRun([cardFromCatalog('hex_ze_di_cui')]);
    run.destiny = 50;
    applyEventChoice(run, eventWith({ label: 'x', effect: { type: 'destiny', amount: 8 } }), 0, createRng(1));
    expect(run.destiny).toBe(66);
    expect(findBuci(run, 'hex_ze_di_cui')).toBeNull();
  });

  it('泽地萃：负面选项不触发（未消耗）', () => {
    const run = makeRun([cardFromCatalog('hex_ze_di_cui')]);
    run.destiny = 50;
    applyEventChoice(run, eventWith({ label: 'x', effect: { type: 'destiny', amount: -8 } }), 0, createRng(1));
    expect(run.destiny).toBe(42);
    expect(findBuci(run, 'hex_ze_di_cui')).not.toBeNull();
  });
});

// ═══ 交互 resolve 边界 ═══

describe('交互 resolve 边界', () => {
  it('无对应卦或不可用时返回 null 且不消耗', () => {
    const run = makeRun([]);
    expect(resolveRemoveCardsForTongbao(run, ['x'])).toBeNull();
    expect(resolveGrantSealToPool(run, ['x'])).toBeNull();
    expect(resolveCopyCardToPool(run, 'x')).toBeNull();
    expect(resolveRemoveCardHeal(run, 'x')).toBeNull();
  });
});
