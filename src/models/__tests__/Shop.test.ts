import { describe, it, expect } from 'vitest';
import { PLAYER_CHARACTERS } from '../Character';
import { createNewRun } from '../RunState';
import {
  HEXAGRAM_CATALOG, generateShopStock, purchase, characterPrice, cardPrice, randomShopCard,
  CHARACTER_PRICES, refreshPrice, cheapestTierCharacterIds, randomCheapCharacterChoices,
  shopPurchaseBlockReason, isPatternBoostBuci, isBattleBuffBuci, HEAL_ITEM,
} from '../Shop';
import type { ShopItem } from '../Shop';
import { SEAL_PRICE_EXTRA, CARD_SLOT_CHANCE } from '../FourSeal';
import { createRng } from '../../engine/MapGenerator';

describe('HEXAGRAM_CATALOG', () => {
  it('全量 64 卦：按上卦分 8 宫各 8 卦，含主/被动/稀有度/效果定义', () => {
    expect(HEXAGRAM_CATALOG).toHaveLength(64);
    const byPalace = new Map<string, number>();
    for (const e of HEXAGRAM_CATALOG) {
      expect(e.buci.name).toBeTruthy();
      expect(e.buci.desc).toBeTruthy();
      expect(e.buci.effect).toBeTruthy();
      expect(['active', 'passive']).toContain(e.buci.type);
      expect(['common', 'fine', 'rare', 'legendary']).toContain(e.buci.rarity);
      expect(e.buci.count).toBeGreaterThanOrEqual(1);
      expect(e.price).toBe(e.buci.price);
      expect(e.price).toBeGreaterThanOrEqual(20);
      expect(e.price).toBeLessThanOrEqual(50);
      byPalace.set(e.buci.upper, (byPalace.get(e.buci.upper) ?? 0) + 1);
    }
    expect(byPalace.size).toBe(8);
    for (const count of byPalace.values()) {
      expect(count).toBe(8);
    }
  });

  it('64 卦上下卦组合唯一，稀有度档位与设计一致（传说 8 = 纯卦）', () => {
    const combos = new Set<string>();
    for (const e of HEXAGRAM_CATALOG) {
      combos.add(`${e.buci.upper}/${e.buci.lower}`);
    }
    expect(combos.size).toBe(64);
    const legendaries = HEXAGRAM_CATALOG.filter((e) => e.buci.rarity === 'legendary');
    expect(legendaries).toHaveLength(8);
    for (const e of legendaries) {
      expect(e.buci.upper).toBe(e.buci.lower); // 纯卦
    }
    expect(HEXAGRAM_CATALOG.filter((e) => e.buci.rarity === 'rare')).toHaveLength(18);
    expect(HEXAGRAM_CATALOG.filter((e) => e.buci.rarity === 'fine')).toHaveLength(22);
    expect(HEXAGRAM_CATALOG.filter((e) => e.buci.rarity === 'common')).toHaveLength(16);
  });

  it('覆盖主/被动两类与全部天宫卦名', () => {
    const names = HEXAGRAM_CATALOG.map((e) => e.buci.name);
    // 天宫（上乾）8 卦
    expect(names.slice(0, 8)).toEqual(['乾为天', '天水讼', '天泽履', '天地否', '天火同人', '天雷无妄', '天山遁', '天风姤']);
    const actives = HEXAGRAM_CATALOG.filter((e) => e.buci.type === 'active');
    const passives = HEXAGRAM_CATALOG.filter((e) => e.buci.type === 'passive');
    expect(actives).toHaveLength(23);
    expect(passives).toHaveLength(41);
  });

  it('战斗类卜辞定价砍半：火雷噬嗑 20，离为火 25，风地观 20，火泽睽 20；其它条目保持 20-50', () => {
    const priceOf = (id: string): number => HEXAGRAM_CATALOG.find((e) => e.buci.id === id)!.price;
    expect(priceOf('hex_huo_lei_shi_ke')).toBe(20);
    expect(priceOf('hex_li_wei_huo')).toBe(25);
    expect(priceOf('hex_feng_di_guan')).toBe(20);
    expect(priceOf('hex_huo_ze_kui')).toBe(20);
    // 目录外层 price 与 buci.price 同步
    for (const e of HEXAGRAM_CATALOG) {
      expect(e.price).toBe(e.buci.price);
    }
    const shiKe = HEXAGRAM_CATALOG.find((e) => e.buci.id === 'hex_huo_lei_shi_ke')!;
    expect(shiKe.buci.desc).toContain('牌型系数 +1');
    expect(isPatternBoostBuci(shiKe.buci)).toBe(true);
    expect(isBattleBuffBuci(shiKe.buci)).toBe(true);
    // 非战斗增益卦不误标
    const jing = HEXAGRAM_CATALOG.find((e) => e.buci.id === 'hex_shui_feng_jing')!;
    expect(isPatternBoostBuci(jing.buci)).toBe(false);
    expect(isBattleBuffBuci(jing.buci)).toBe(false);
  });
});

describe('generateShopStock', () => {
  it('returns exactly 4 items', () => {
    const run = createNewRun(createRng(1));
    for (let seed = 1; seed <= 50; seed++) {
      expect(generateShopStock(run, createRng(seed))).toHaveLength(4);
    }
  });

  it('prices characters from CHARACTER_PRICES', () => {
    const run = createNewRun(createRng(1));
    for (let seed = 1; seed <= 50; seed++) {
      const stock = generateShopStock(run, createRng(seed));
      for (const item of stock) {
        if (item.kind === 'character') {
          expect(item.price).toBe(CHARACTER_PRICES[item.characterId]);
        }
      }
    }
  });

  it('offers no characters when roster is full (10)', () => {
    const run = createNewRun(createRng(1));
    run.roster = Object.keys(PLAYER_CHARACTERS).slice(0, 10) as typeof run.roster;
    expect(run.roster).toHaveLength(10);
    for (let seed = 1; seed <= 20; seed++) {
      const stock = generateShopStock(run, createRng(seed));
      expect(stock).toHaveLength(4);
      expect(stock.some((i) => i.kind === 'character')).toBe(false);
    }
  });

  it('does not offer already-recruited characters', () => {
    const run = createNewRun(createRng(1));
    for (let seed = 1; seed <= 50; seed++) {
      const stock = generateShopStock(run, createRng(seed));
      for (const item of stock) {
        if (item.kind === 'character') {
          expect(run.roster).not.toContain(item.characterId);
        }
      }
    }
  });

  it('上架 1-2 个未招募角色，且货架始终至少 1 张扑克牌', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const run = createNewRun(createRng(seed));
      const stock = generateShopStock(run, createRng(seed * 7 + 1));
      expect(stock).toHaveLength(4);
      const charCount = stock.filter((i) => i.kind === 'character').length;
      expect(charCount).toBeGreaterThanOrEqual(1);
      expect(charCount).toBeLessThanOrEqual(2);
      expect(stock.some((i) => i.kind === 'card')).toBe(true);
    }
  });

  it('扑克牌槽位概率提升到 50%（CARD_SLOT_CHANCE）', () => {
    expect(CARD_SLOT_CHANCE).toBe(0.5);
  });

  it('一次性折扣/带印概率结算后清空，但不覆盖其它 buciMods 字段', () => {
    const run = createNewRun(createRng(1));
    run.buciMods = {
      nextShopDiscount: 20,
      sealChanceUp: 25,
      freeRefreshCount: 1,
      refreshFixed: 5,
      recruitDiscount: 30,
      recruitDiscountAfterDefeat: 50,
    };
    generateShopStock(run, createRng(9));
    const mods = run.buciMods!;
    expect(mods.nextShopDiscount).toBe(0);
    expect(mods.sealChanceUp).toBe(0);
    expect(mods.freeRefreshCount).toBe(1);
    expect(mods.refreshFixed).toBe(5);
    expect(mods.recruitDiscount).toBe(30);
    expect(mods.recruitDiscountAfterDefeat).toBe(50);
  });
});

describe('characterPrice', () => {
  it('returns the fixed price table value', () => {
    expect(characterPrice('hanxin')).toBe(120);
    expect(characterPrice('bianque')).toBe(45);
  });
});

describe('cheapestTierCharacterIds', () => {
  it('only includes positive-price characters priced at most 75', () => {
    const ids = cheapestTierCharacterIds();
    expect(ids.length).toBeGreaterThanOrEqual(8);
    for (const id of ids) {
      const price = CHARACTER_PRICES[id]!;
      expect(price).toBeGreaterThan(0);
      expect(price).toBeLessThanOrEqual(75);
    }
  });

  it('excludes negative-price special characters (赵高/严嵩) and the expensive tier', () => {
    const ids = cheapestTierCharacterIds();
    expect(ids).not.toContain('zhaogao');
    expect(ids).not.toContain('yansong');
    expect(ids).not.toContain('hanxin');
    expect(ids).not.toContain('zhugeliang');
  });
});

describe('randomCheapCharacterChoices', () => {
  it('returns count distinct cheapest-tier ids', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const picks = randomCheapCharacterChoices(3, createRng(seed));
      expect(picks).toHaveLength(3);
      expect(new Set(picks).size).toBe(3);
      for (const id of picks) {
        const price = CHARACTER_PRICES[id]!;
        expect(price).toBeGreaterThan(0);
        expect(price).toBeLessThanOrEqual(75);
      }
    }
  });

  it('is reproducible for the same seed', () => {
    expect(randomCheapCharacterChoices(3, createRng(5))).toEqual(randomCheapCharacterChoices(3, createRng(5)));
  });
});

describe('refreshPrice', () => {
  it('starts at 5 and increases by 1 per refresh', () => {
    expect(refreshPrice(0)).toBe(5);
    expect(refreshPrice(1)).toBe(6);
    expect(refreshPrice(2)).toBe(7);
    expect(refreshPrice(9)).toBe(14);
  });
});

describe('purchase', () => {
  it('deducts tongbao and adds a character to the roster', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 200;
    const item: ShopItem = { kind: 'character', characterId: 'zhangfei', price: 75 };
    expect(purchase(run, item)).toBe(true);
    expect(run.tongbao).toBe(125);
    expect(run.roster).toContain('zhangfei');
  });

  it('adds buci cards (stackable: same hexagram stacks count in one slot)', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 200;
    const entry = HEXAGRAM_CATALOG[0]!;
    const item: ShopItem = { kind: 'buci', buci: { ...entry.buci, count: 1 }, price: entry.price };
    expect(purchase(run, item)).toBe(true);
    expect(purchase(run, item)).toBe(true);
    // 同卦堆叠在同一格
    expect(run.buciCards).toHaveLength(1);
    expect(run.buciCards[0]!.count).toBe(2);
    expect(run.tongbao).toBe(200 - entry.price * 2);
  });

  it('refuses buci purchase when the 3-slot bar is full of distinct hexagrams', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 1000;
    // 塞满 3 个不同卦
    run.buciCards = HEXAGRAM_CATALOG.slice(0, 3).map((e) => ({ ...e.buci, count: 1 }));
    const item: ShopItem = { kind: 'buci', buci: { ...HEXAGRAM_CATALOG[3]!.buci, count: 1 }, price: HEXAGRAM_CATALOG[3]!.price };
    expect(purchase(run, item)).toBe(false);
    expect(run.tongbao).toBe(1000);
  });

  it('heals destiny up to destinyMax', () => {
    const run = createNewRun(createRng(1));
    run.destiny = 75;
    run.tongbao = 100;
    expect(purchase(run, { kind: 'heal', amount: 10, price: 30 })).toBe(true);
    expect(run.destiny).toBe(run.destinyMax); // 75+10=85 → 截断到上限 80
    expect(run.tongbao).toBe(70);
  });

  it('returns false and leaves state unchanged when tongbao is insufficient', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 10;
    const snapshot = JSON.parse(JSON.stringify(run)) as unknown;
    const item: ShopItem = { kind: 'character', characterId: 'zhangfei', price: 75 };
    expect(purchase(run, item)).toBe(false);
    expect(JSON.parse(JSON.stringify(run))).toEqual(snapshot);
  });

  it('refuses to sell a character when roster is full', () => {
    const run = createNewRun(createRng(1));
    run.roster = Object.keys(PLAYER_CHARACTERS).slice(0, 10) as typeof run.roster;
    run.tongbao = 500;
    const item: ShopItem = { kind: 'character', characterId: 'zhangfei', price: 75 };
    expect(purchase(run, item)).toBe(false);
    expect(run.tongbao).toBe(500);
    expect(run.roster).toHaveLength(10);
  });

  it('heal：天命已满时拒绝购买，返回 false 且通宝/天命不变', () => {
    const run = createNewRun(createRng(1));
    run.destiny = run.destinyMax;
    run.tongbao = 100;
    const snapshot = JSON.parse(JSON.stringify(run)) as unknown;
    expect(purchase(run, { ...HEAL_ITEM, price: 30 })).toBe(false);
    expect(run.tongbao).toBe(100);
    expect(run.destiny).toBe(run.destinyMax);
    expect(JSON.parse(JSON.stringify(run))).toEqual(snapshot);
  });

  it('heal：未满天命时回复 10 点，且不会超过天命上限', () => {
    const run = createNewRun(createRng(1));
    run.destiny = 40;
    run.tongbao = 100;
    expect(purchase(run, { ...HEAL_ITEM, price: 30 })).toBe(true);
    expect(run.destiny).toBe(50);
    expect(run.tongbao).toBe(70);
    // 75 + 10 → 截断到 80
    expect(purchase(run, { ...HEAL_ITEM, price: 30 })).toBe(true);
    expect(run.destiny).toBe(60);
    run.destiny = 75;
    expect(purchase(run, { ...HEAL_ITEM, price: 30 })).toBe(true);
    expect(run.destiny).toBe(run.destinyMax);
    expect(run.tongbao).toBe(10);
    // 已满后再买被拒绝
    run.tongbao = 100;
    expect(purchase(run, { ...HEAL_ITEM, price: 30 })).toBe(false);
    expect(run.tongbao).toBe(100);
  });

  it('shopPurchaseBlockReason：与 purchase 判定一致（通宝不足/卜辞栏满/天命已满/阵容满/可购）', () => {
    const run = createNewRun(createRng(1));
    const charItem: ShopItem = { kind: 'character', characterId: 'zhangfei', price: 75 };
    const buciItem: ShopItem = { kind: 'buci', buci: { ...HEXAGRAM_CATALOG[3]!.buci, count: 1 }, price: HEXAGRAM_CATALOG[3]!.price };
    const healItem: ShopItem = { ...HEAL_ITEM, price: 30 };
    const cardItem: ShopItem = { kind: 'card', card: { uid: 'c1', suit: 'spade', rank: 7, rankLabel: '7', score: 7 }, price: 4 };

    run.tongbao = 200;
    expect(shopPurchaseBlockReason(run, charItem)).toBeNull();
    expect(shopPurchaseBlockReason(run, buciItem)).toBeNull();
    expect(shopPurchaseBlockReason(run, cardItem)).toBeNull();
    expect(shopPurchaseBlockReason(run, healItem)).toBeNull();

    // 天命已满
    run.destiny = run.destinyMax;
    expect(shopPurchaseBlockReason(run, healItem)).toBe('destiny_full');
    run.destiny = 40;

    // 卜辞栏已满且非同卦
    run.buciCards = HEXAGRAM_CATALOG.slice(0, 3).map((e) => ({ ...e.buci, count: 1 }));
    expect(shopPurchaseBlockReason(run, buciItem)).toBe('buci_bar_full');
    // 同卦可堆叠 → 可购买
    const stackable: ShopItem = { kind: 'buci', buci: { ...HEXAGRAM_CATALOG[0]!.buci, count: 1 }, price: HEXAGRAM_CATALOG[0]!.price };
    expect(shopPurchaseBlockReason(run, stackable)).toBeNull();

    // 阵容已满 / 已拥有
    run.roster = Object.keys(PLAYER_CHARACTERS).slice(0, 10) as typeof run.roster;
    expect(shopPurchaseBlockReason(run, charItem)).toBe('roster_full');
    run.roster = ['zhangfei'];
    expect(shopPurchaseBlockReason(run, charItem)).toBe('owned');

    // 通宝不足优先
    run.tongbao = 1;
    expect(shopPurchaseBlockReason(run, charItem)).toBe('insufficient');
    expect(shopPurchaseBlockReason(run, cardItem)).toBe('insufficient');
    expect(shopPurchaseBlockReason(run, healItem)).toBe('insufficient');
  });
});

describe('扑克牌商品（四象印）', () => {
  it('cardPrice 按点数减半：3→2、10→5、K→7、A→8、2→10、虎→12、龙→15', () => {
    const price = (rank: number): number => cardPrice({ uid: 'x', suit: 'spade', rank, rankLabel: String(rank), score: rank });
    expect(price(3)).toBe(2);
    expect(price(4)).toBe(2);
    expect(price(7)).toBe(4);
    expect(price(10)).toBe(5);
    expect(price(11)).toBe(6);
    expect(price(13)).toBe(7); // K
    expect(price(15)).toBe(8); // A
    expect(price(20)).toBe(10); // 2
    expect(cardPrice({ uid: 'x', suit: null, rank: 25, rankLabel: '虎', score: 25 })).toBe(12);
    expect(cardPrice({ uid: 'x', suit: null, rank: 30, rankLabel: '龍', score: 30 })).toBe(15);
  });

  it('cardPrice 带四象印再加 SEAL_PRICE_EXTRA（5）', () => {
    expect(SEAL_PRICE_EXTRA).toBe(5);
    expect(cardPrice({ uid: 'x', suit: 'heart', rank: 7, rankLabel: '7', score: 7, seal: 'qinglong' })).toBe(4 + SEAL_PRICE_EXTRA);
    expect(cardPrice({ uid: 'x', suit: 'heart', rank: 10, rankLabel: '10', score: 10, seal: 'baihu' })).toBe(5 + SEAL_PRICE_EXTRA);
    expect(cardPrice({ uid: 'x', suit: null, rank: 25, rankLabel: '虎', score: 25, seal: 'zhuque' })).toBe(12 + SEAL_PRICE_EXTRA);
    expect(cardPrice({ uid: 'x', suit: null, rank: 30, rankLabel: '龍', score: 30, seal: 'xuanwu' })).toBe(15 + SEAL_PRICE_EXTRA);
  });

  it('randomShopCard 生成标准牌（54 张范围内），约 25% 带印', () => {
    const rng = createRng(42);
    const seen = new Set<string>();
    let sealed = 0;
    for (let i = 0; i < 2000; i++) {
      const c = randomShopCard(rng);
      expect(c.rank).toBeGreaterThanOrEqual(3);
      expect(c.rank).toBeLessThanOrEqual(30);
      expect(c.uid).toBeTruthy();
      if (c.seal) {
        sealed += 1;
        expect(['qinglong', 'baihu', 'zhuque', 'xuanwu']).toContain(c.seal);
      }
      seen.add(`${c.suit ?? 'joker'}:${c.rank}`);
    }
    expect(seen.size).toBeGreaterThan(40); // 覆盖多种牌面
    expect(sealed / 2000).toBeGreaterThan(0.2);
    expect(sealed / 2000).toBeLessThan(0.3);
  });

  it('generateShopStock 可能刷出扑克牌商品，价格与 cardPrice 一致', () => {
    const run = createNewRun(createRng(7));
    let foundCard = false;
    for (let seed = 1; seed <= 200; seed++) {
      const stock = generateShopStock(run, createRng(seed));
      for (const item of stock) {
        if (item.kind === 'card') {
          foundCard = true;
          expect(item.price).toBe(cardPrice(item.card));
        }
      }
    }
    expect(foundCard).toBe(true); // 大样本下必出扑克牌
  });

  it('purchase 将扑克牌放入 cardPool 并扣款', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 200;
    const card = randomShopCard(createRng(99));
    const item: ShopItem = { kind: 'card', card, price: cardPrice(card) };
    expect(purchase(run, item)).toBe(true);
    expect(run.tongbao).toBe(200 - item.price);
    expect(run.cardPool).toHaveLength(1);
    expect(run.cardPool[0]!.uid).toBe(card.uid);
    expect(run.cardPool[0]!.seal).toBe(card.seal);
  });

  it('purchase 扑克牌通宝不足时状态不变', () => {
    const run = createNewRun(createRng(1));
    run.tongbao = 1; // 低于任意扑克牌最低售价（2）
    const card = randomShopCard(createRng(5));
    const item: ShopItem = { kind: 'card', card, price: cardPrice(card) };
    const snapshot = JSON.parse(JSON.stringify(run)) as unknown;
    expect(purchase(run, item)).toBe(false);
    expect(JSON.parse(JSON.stringify(run))).toEqual(snapshot);
  });
});

describe('SEAL_PRICE_EXTRA', () => {
  it('带印加价为 5（随卡价砍半同步下调）', () => {
    expect(SEAL_PRICE_EXTRA).toBe(5);
  });
});
