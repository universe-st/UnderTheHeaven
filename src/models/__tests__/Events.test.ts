import { describe, it, expect } from 'vitest';
import { createNewRun, INITIAL_DESTINY_MAX, TONGBAO_REWARD, ROSTER_MAX } from '../RunState';
import type { RunState } from '../RunState';
import {
  GAME_EVENTS,
  applyEventChoice,
  rollEvent,
  eventTongbaoMultiplier,
  scaleTongbaoByChapter,
  isEventUsefulAtState,
  isChoiceUsefulAtState,
  captureEventState,
  diffEventState,
  effectiveEventFloor,
} from '../Events';
import type { GameEvent } from '../Events';
import { createRng } from '../../engine/MapGenerator';
import { HEXAGRAM_CATALOG } from '../Shop';
import { PLAYER_CHARACTER_LIST } from '../Character';

/** 构造一个便于测试的事件抽取环境 */
function makeRun(
  floor: number,
  opts: { roster?: string[]; tongbao?: number; destiny?: number; buci?: boolean; mode?: 'quick' | 'standard' | 'endless' } = {},
): RunState {
  const run = createNewRun(createRng(1));
  run.floor = floor;
  if (opts.mode) run.mode = opts.mode;
  run.roster = (opts.roster ?? ['hanxin']) as RunState['roster'];
  run.tongbao = opts.tongbao ?? 100;
  run.destiny = opts.destiny ?? INITIAL_DESTINY_MAX;
  run.buciCards = opts.buci
    ? [{ ...HEXAGRAM_CATALOG.find((c) => c.buci.id === 'hex_qian_wei_tian')!.buci, count: 1 }]
    : [];
  return run;
}

function eventById(id: string): GameEvent {
  const event = GAME_EVENTS.find((e) => e.id === id);
  if (!event) throw new Error(`事件不存在: ${id}`);
  return event;
}

/** 取某张卦象的单张卡（用于构造卦象修正场景） */
function buciCard(id: string) {
  const entry = HEXAGRAM_CATALOG.find((c) => c.buci.id === id);
  if (!entry) throw new Error(`卦象不存在: ${id}`);
  return { ...entry.buci, count: 1 };
}

/** 把卜辞栏填满 3 格（互不相同的卦） */
function fillBuciBar(run: RunState): void {
  run.buciCards = HEXAGRAM_CATALOG.slice(0, 3).map((c) => ({ ...c.buci, count: 1 }));
}

describe('GAME_EVENTS 数据完整性', () => {
  it('共 20 个事件且 id 唯一', () => {
    expect(GAME_EVENTS).toHaveLength(20);
    expect(new Set(GAME_EVENTS.map((e) => e.id)).size).toBe(20);
  });

  it('四池数量：旷古罕见 2 / 凤毛麟角 4 / 可遇难求 5 / 稀松平常 9', () => {
    expect(GAME_EVENTS.filter((e) => e.pool === 'legendary')).toHaveLength(2);
    expect(GAME_EVENTS.filter((e) => e.pool === 'rare')).toHaveLength(4);
    expect(GAME_EVENTS.filter((e) => e.pool === 'uncommon')).toHaveLength(5);
    expect(GAME_EVENTS.filter((e) => e.pool === 'common')).toHaveLength(9);
  });

  it('每事件至少一个选项、层数合法、可遇难求及以上均每局唯一', () => {
    for (const e of GAME_EVENTS) {
      expect(e.choices.length).toBeGreaterThan(0);
      expect(e.floors[0]).toBeGreaterThanOrEqual(1);
      expect(e.floors[1]).toBeLessThanOrEqual(36);
      expect(e.floors[0]).toBeLessThanOrEqual(e.floors[1]);
      if (e.pool !== 'common') {
        expect(e.oncePerRun).toBe(true);
      }
    }
  });
});

describe('rollEvent 概率池抽取', () => {
  it('10 万次抽取四池占比收敛于 1%/5%/15%/79%', () => {
    const run = makeRun(20, { destiny: 50, buci: true });
    const counts: Record<string, number> = { legendary: 0, rare: 0, uncommon: 0, common: 0 };
    const rng = createRng(20260902);
    for (let i = 0; i < 100_000; i++) {
      const pool = rollEvent(run, rng).pool;
      counts[pool] = (counts[pool] ?? 0) + 1;
    }
    // 宽松容差，避免随机波动导致测试抖动
    expect(counts.legendary).toBeGreaterThan(400);
    expect(counts.legendary).toBeLessThan(1600);
    expect(counts.rare).toBeGreaterThan(3500);
    expect(counts.rare).toBeLessThan(6500);
    expect(counts.uncommon).toBeGreaterThan(12000);
    expect(counts.uncommon).toBeLessThan(18000);
    expect(counts.common).toBeGreaterThan(70000);
    expect(counts.common).toBeLessThan(86000);
  });

  it('触发条件过滤：没有姜尚时抽不到钓鱼老叟，拥有后抽取到乌江亭霸王', () => {
    const rng = () => 0.005; // roll = 0.5 → 旷古罕见
    const run = makeRun(20);
    expect(rollEvent(run, rng).id).toBe('diaoyu_laosou');
    run.roster = ['jiangshang'];
    expect(rollEvent(run, rng).id).toBe('wujiangting_bawang');
  });

  it('层数过滤：5 层时抽不到 10 层以上才可遇难求事件', () => {
    const run = makeRun(5);
    const rng = () => 0.2; // roll = 20 → 可遇难求
    const event = rollEvent(run, rng);
    expect(['nanmin_cunzhai', 'shiji_duma']).toContain(event.id);
  });

  it('每局唯一：卧薪尝胆触发后不再被抽出', () => {
    const rng = () => 0.03; // roll = 3 → 凤毛麟角
    const run = makeRun(20, { destiny: 50 });
    const first = rollEvent(run, rng);
    expect(['chibi_yifeng', 'woxin_changdan']).toContain(first.id);
    if (first.id === 'woxin_changdan') {
      applyEventChoice(run, first, 0, createRng(2));
      expect(run.eventsTriggered).toContain('woxin_changdan');
    } else {
      // 若先抽到赤壁遗风，手动标记后验证被过滤
      applyEventChoice(run, first, 2, createRng(2));
      run.eventsTriggered = ['woxin_changdan'];
    }
    const second = rollEvent(run, rng);
    expect(second.id).not.toBe('woxin_changdan');
    expect(run.eventsTriggered).toContain('woxin_changdan');
  });
});

describe('稀松平常事件结算', () => {
  it('山神庙：祭拜天命 +15 且不超过上限', () => {
    const run = makeRun(1, { destiny: 70 });
    const result = applyEventChoice(run, eventById('shan_shen_miao'), 0, createRng(2));
    expect(result.success).toBe(true);
    expect(run.destiny).toBe(INITIAL_DESTINY_MAX);
  });

  it('山神庙：离开无变化', () => {
    const run = makeRun(1);
    const before = { destiny: run.destiny, tongbao: run.tongbao };
    applyEventChoice(run, eventById('shan_shen_miao'), 2, createRng(2));
    expect(run.destiny).toBe(before.destiny);
    expect(run.tongbao).toBe(before.tongbao);
  });

  it('拾荒：翻找深处收益 20~35，可能被蛇咬（天命 -8）', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const run = makeRun(1);
      const before = run.tongbao;
      applyEventChoice(run, eventById('shihuang'), 1, createRng(seed));
      const gain = run.tongbao - before;
      expect(gain).toBeGreaterThanOrEqual(20);
      expect(gain).toBeLessThanOrEqual(35);
    }
    const run = makeRun(1);
    const biteRng = () => 0.1; // < 0.25 → 被咬
    applyEventChoice(run, eventById('shihuang'), 1, biteRng);
    expect(run.destiny).toBe(INITIAL_DESTINY_MAX - 8);
  });

  it('算命先生：问前程 60% 得 +15，40% 扣 10', () => {
    const winRun = makeRun(1, { destiny: 50 });
    applyEventChoice(winRun, eventById('suanming_xiansheng'), 0, () => 0.1);
    expect(winRun.tongbao).toBe(90);
    expect(winRun.destiny).toBe(65);

    const loseRun = makeRun(1, { destiny: 50 });
    applyEventChoice(loseRun, eventById('suanming_xiansheng'), 0, () => 0.9);
    expect(loseRun.tongbao).toBe(90);
    expect(loseRun.destiny).toBe(40);
  });

  it('遭遇盗贼：破财免灾 -25、迎战进战斗', () => {
    const run = makeRun(1);
    applyEventChoice(run, eventById('zao_yu_dao_zei'), 0, createRng(2));
    expect(run.tongbao).toBe(75);
    const battle = applyEventChoice(run, eventById('zao_yu_dao_zei'), 1, createRng(2));
    expect(battle.startBattle).toBe(true);
  });

  it('剪径强人：拼死一搏挂起胜利额外通宝 40', () => {
    const run = makeRun(1);
    const result = applyEventChoice(run, eventById('jian_jing_qiang_ren'), 1, createRng(2));
    expect(result.startBattle).toBe(true);
    expect(run.pendingEventBattleReward).toBe(40);
  });

  it('行脚商：淘旧书花 15 得随机卜辞', () => {
    const run = makeRun(1);
    applyEventChoice(run, eventById('xingjiao_shang'), 1, createRng(2));
    expect(run.tongbao).toBe(85);
    expect(run.buciCards).toHaveLength(1);
  });

  it('流浪武士：8 折招募 shopItem，队伍已满角色不可再招的触发条件外仍正常', () => {
    const run = makeRun(1, { roster: ['hanxin'] });
    const result = applyEventChoice(run, eventById('liulang_wushi'), 0, createRng(2));
    expect(result.success).toBe(true);
    expect(result.shopItem?.kind).toBe('character');
    if (result.shopItem?.kind === 'character') {
      expect(run.roster).not.toContain(result.shopItem.characterId);
      expect(result.shopItem.price).toBeGreaterThan(0);
      expect(result.shopItem.price).toBeLessThanOrEqual(96); // 120×0.8 = 96 上限
    }
  });

  it('上锁宝箱：撬开获得随机卜辞', () => {
    const run = makeRun(1);
    applyEventChoice(run, eventById('baoxiang'), 0, createRng(2));
    expect(run.buciCards).toHaveLength(1);
  });
});

describe('可遇难求事件结算', () => {
  it('山中隐士：请教养生 气数上限 +800', () => {
    const run = makeRun(1, { roster: ['hanxin', 'zhangfei', 'guanyu'] });
    applyEventChoice(run, eventById('shanzhong_yinshi'), 0, createRng(2));
    expect(run.vitalityMaxBoost).toBe(800);
  });

  it('沙场老兵：听战事 气数上限 +1000', () => {
    const run = makeRun(15);
    applyEventChoice(run, eventById('shachang_laobing'), 0, createRng(2));
    expect(run.vitalityMaxBoost).toBe(1000);
  });

  it('难民村寨：施舍 -40 天命 +25；征劳役 +20 天命 -15', () => {
    const run = makeRun(1, { tongbao: 60, destiny: 50 });
    applyEventChoice(run, eventById('nanmin_cunzhai'), 0, createRng(2));
    expect(run.tongbao).toBe(20);
    expect(run.destiny).toBe(75);

    const run2 = makeRun(1, { tongbao: 60, destiny: 50 });
    applyEventChoice(run2, eventById('nanmin_cunzhai'), 1, createRng(2));
    expect(run2.tongbao).toBe(80);
    expect(run2.destiny).toBe(35);
  });

  it('古战场遗址：披上故甲 气数上限 +600', () => {
    const run = makeRun(15);
    applyEventChoice(run, eventById('guzhanchang_yizhi'), 1, createRng(2));
    expect(run.vitalityMaxBoost).toBe(600);
  });

  it('市集赌马：通宝不足不可下注', () => {
    const run = makeRun(1, { tongbao: 30 });
    const result = applyEventChoice(run, eventById('shiji_duma'), 0, createRng(2));
    expect(result.success).toBe(false);
    expect(run.tongbao).toBe(30);
  });
});

describe('凤毛麟角事件结算', () => {
  it('赤壁遗风：凭吊 +1200；拥有周瑜则 +2000', () => {
    const run = makeRun(25);
    applyEventChoice(run, eventById('chibi_yifeng'), 0, createRng(2));
    expect(run.vitalityMaxBoost).toBe(1200);

    const run2 = makeRun(25, { roster: ['zhouyu'] });
    applyEventChoice(run2, eventById('chibi_yifeng'), 0, createRng(2));
    expect(run2.vitalityMaxBoost).toBe(2000);
  });

  it('卧薪尝胆：置胆于座 气数上限 +1500', () => {
    const run = makeRun(25, { destiny: 30 });
    applyEventChoice(run, eventById('woxin_changdan'), 0, createRng(2));
    expect(run.vitalityMaxBoost).toBe(1500);
  });

  it('高山流水：抚琴 天命 +20', () => {
    const run = makeRun(5, { destiny: 50, buci: true });
    applyEventChoice(run, eventById('gaoshan_liushui'), 0, createRng(2));
    expect(run.destiny).toBe(70);
  });

  it('桃园结义：一人 +1500，张飞关羽同在 +2500', () => {
    const run = makeRun(5, { roster: ['zhangfei'] });
    applyEventChoice(run, eventById('taoyuan_jieyi'), 0, createRng(2));
    expect(run.vitalityMaxBoost).toBe(1500);

    const run2 = makeRun(5, { roster: ['zhangfei', 'guanyu'] });
    applyEventChoice(run2, eventById('taoyuan_jieyi'), 0, createRng(2));
    expect(run2.vitalityMaxBoost).toBe(2500);
  });
});

describe('旷古罕见事件结算', () => {
  it('钓鱼老叟：询问缘由 气数上限 +2000', () => {
    const run = makeRun(5);
    applyEventChoice(run, eventById('diaoyu_laosou'), 0, createRng(2));
    expect(run.vitalityMaxBoost).toBe(2000);
  });

  it('钓鱼老叟：虚心请教 —— 层数 27 以上或卜辞区有乾为天才获姜尚', () => {
    // 层数不足且无乾为天 → 不招募
    const low = makeRun(20);
    applyEventChoice(low, eventById('diaoyu_laosou'), 1, createRng(2));
    expect(low.roster).not.toContain('jiangshang');

    // 28 层以上（27 层以上）→ 招募
    const high = makeRun(28);
    applyEventChoice(high, eventById('diaoyu_laosou'), 1, createRng(2));
    expect(high.roster).toContain('jiangshang');

    // 低层但有乾为天 → 招募
    const buci = makeRun(5, { buci: true });
    applyEventChoice(buci, eventById('diaoyu_laosou'), 1, createRng(2));
    expect(buci.roster).toContain('jiangshang');
  });

  it('钓鱼老叟：一起钓鱼得随机卜辞', () => {
    const run = makeRun(5);
    applyEventChoice(run, eventById('diaoyu_laosou'), 2, createRng(2));
    expect(run.buciCards).toHaveLength(1);
  });

  it('乌江亭·霸王：请霸王同行获项羽；队伍满员则通宝 +50', () => {
    const run = makeRun(25);
    applyEventChoice(run, eventById('wujiangting_bawang'), 0, createRng(2));
    expect(run.roster).toContain('xiangyu');

    const full = makeRun(25);
    full.roster = PLAYER_CHARACTER_LIST.slice(0, 10).map((c) => c.id) as RunState['roster'];
    applyEventChoice(full, eventById('wujiangting_bawang'), 0, createRng(2));
    expect(full.roster).toHaveLength(10);
    expect(full.tongbao).toBe(150);
  });

  it('每局唯一标记：触发后写入 eventsTriggered', () => {
    const run = makeRun(5);
    applyEventChoice(run, eventById('diaoyu_laosou'), 0, createRng(2));
    expect(run.eventsTriggered).toContain('diaoyu_laosou');
  });
});

describe('applyEventChoice 通用边界', () => {
  it('无效 choiceIdx 返回失败', () => {
    const run = makeRun(1);
    const result = applyEventChoice(run, eventById('shan_shen_miao'), 99, createRng(2));
    expect(result.success).toBe(false);
  });

  it('通宝不足的付费选项：success=false、状态不变、deltas 为空', () => {
    const run = makeRun(1, { tongbao: 10 });
    const result = applyEventChoice(run, eventById('xingjiao_shang'), 0, createRng(2)); // 续命丹 30
    expect(result.success).toBe(false);
    expect(run.tongbao).toBe(10);
    expect(result.deltas).toEqual([]);
  });

  it('eventsTriggered 仅记录 oncePerRun 事件：普通事件不写入，唯一事件写入一次', () => {
    const run = makeRun(1);
    applyEventChoice(run, eventById('shan_shen_miao'), 2, createRng(2));
    expect(run.eventsTriggered).toEqual([]);

    applyEventChoice(run, eventById('diaoyu_laosou'), 2, createRng(2));
    expect(run.eventsTriggered).toEqual(['diaoyu_laosou']);
  });
});

describe('事件通宝章节倍率', () => {
  it('eventTongbaoMultiplier：第 1 章 1、第 2 章 1.75、第 3 章 2.5、第 4 章 3.25，无尽每 9 层 +0.75', () => {
    expect(eventTongbaoMultiplier(1)).toBe(1);
    expect(eventTongbaoMultiplier(9)).toBe(1);
    expect(eventTongbaoMultiplier(10)).toBe(1.75);
    expect(eventTongbaoMultiplier(18)).toBe(1.75);
    expect(eventTongbaoMultiplier(19)).toBe(2.5);
    expect(eventTongbaoMultiplier(27)).toBe(2.5);
    expect(eventTongbaoMultiplier(28)).toBe(3.25);
    expect(eventTongbaoMultiplier(36)).toBe(3.25);
    expect(eventTongbaoMultiplier(37)).toBe(4);
    expect(eventTongbaoMultiplier(46)).toBe(4.75);
    expect(eventTongbaoMultiplier(1.9)).toBe(1);
    expect(eventTongbaoMultiplier(0)).toBe(1);
    expect(eventTongbaoMultiplier(-5)).toBe(1);
  });

  it('scaleTongbaoByChapter：正数按倍率四舍五入取整，负数/0 不缩放', () => {
    expect(scaleTongbaoByChapter(1, 15)).toBe(15);
    expect(scaleTongbaoByChapter(10, 10)).toBe(18); // 17.5 → 18
    expect(scaleTongbaoByChapter(10, 20)).toBe(35);
    expect(scaleTongbaoByChapter(19, 25)).toBe(63); // 62.5 → 63
    expect(scaleTongbaoByChapter(28, 45)).toBe(146); // 146.25 → 146
    expect(scaleTongbaoByChapter(20, -25)).toBe(-25);
    expect(scaleTongbaoByChapter(20, 0)).toBe(0);
  });

  it('第 2 章普通通宝事件 10~20 → 18~35，明显高于普通战斗 8~15', () => {
    const lo = scaleTongbaoByChapter(10, 10);
    const hi = scaleTongbaoByChapter(10, 20);
    expect([lo, hi]).toEqual([18, 35]);
    expect(lo).toBeGreaterThan(TONGBAO_REWARD.normal.max);
    expect(hi).toBeGreaterThan(TONGBAO_REWARD.normal.max * 2);
  });

  it('第 1 章倍率 1：山神庙/拾荒在 1 层数值不变', () => {
    const run = makeRun(1);
    const before = run.tongbao;
    applyEventChoice(run, eventById('shan_shen_miao'), 1, () => 0);
    expect(run.tongbao - before).toBe(10);
  });

  it('山神庙功德箱随章节成长：第 2 章 18~26，第 3 章 25~38', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const run2 = makeRun(10);
      const before2 = run2.tongbao;
      applyEventChoice(run2, eventById('shan_shen_miao'), 1, createRng(seed));
      const gain2 = run2.tongbao - before2;
      expect(gain2).toBeGreaterThanOrEqual(18);
      expect(gain2).toBeLessThanOrEqual(26);

      const run3 = makeRun(19);
      const before3 = run3.tongbao;
      applyEventChoice(run3, eventById('shan_shen_miao'), 1, createRng(seed));
      const gain3 = run3.tongbao - before3;
      expect(gain3).toBeGreaterThanOrEqual(25);
      expect(gain3).toBeLessThanOrEqual(38);
    }
  });

  it('古战场遗址仔细搜寻（25~45）：第 3 章 → 63~113', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const run = makeRun(20);
      const before = run.tongbao;
      applyEventChoice(run, eventById('guzhanchang_yizhi'), 0, createRng(seed));
      const gain = run.tongbao - before;
      expect(gain).toBeGreaterThanOrEqual(63);
      expect(gain).toBeLessThanOrEqual(113);
    }
  });

  it('拾荒翻找深处（20~35，带风险）：第 2 章正向通宝缩放为 35~61', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const run = makeRun(10, { destiny: 60 });
      const before = run.tongbao;
      applyEventChoice(run, eventById('shihuang'), 1, createRng(seed));
      const gain = run.tongbao - before;
      expect(gain).toBeGreaterThanOrEqual(35);
      expect(gain).toBeLessThanOrEqual(61);
    }
    // rng=0.5：基础 20+floor(0.5×16)=28 → ×1.75=49；0.5 ≥ 0.25 不被蛇咬
    const run = makeRun(10);
    const result = applyEventChoice(run, eventById('shihuang'), 1, () => 0.5);
    expect(run.tongbao).toBe(149);
    expect(result.deltas).toEqual([{ kind: 'tongbao', amount: 49, label: '通宝 +49' }]);
  });

  it('难民村寨征其劳役（通宝 +20，天命 -15）：第 3 章通宝 +50、天命仍 -15', () => {
    const run = makeRun(20, { tongbao: 60, destiny: 50 });
    const result = applyEventChoice(run, eventById('nanmin_cunzhai'), 1, createRng(2));
    expect(run.tongbao).toBe(110);
    expect(run.destiny).toBe(35);
    expect(result.deltas).toEqual([
      { kind: 'tongbao', amount: 50, label: '通宝 +50' },
      { kind: 'destiny', amount: -15, label: '天命 -15' },
    ]);
  });

  it('市集赌马：下注成本不缩放、赢额随章节缩放（第 3 章：花 40，赢 250）', () => {
    const winRun = makeRun(20, { tongbao: 100 });
    const win = applyEventChoice(winRun, eventById('shiji_duma'), 0, () => 0.1);
    expect(winRun.tongbao).toBe(310); // 100 - 40 + 250
    expect(win.description).toContain('250');
    expect(win.deltas).toEqual([{ kind: 'tongbao', amount: 210, label: '通宝 +210' }]);

    const loseRun = makeRun(20, { tongbao: 100 });
    const lose = applyEventChoice(loseRun, eventById('shiji_duma'), 0, () => 0.9);
    expect(loseRun.tongbao).toBe(60);
    expect(lose.deltas).toEqual([{ kind: 'tongbao', amount: -40, label: '通宝 -40' }]);
  });

  it('剪径强人拼死一搏：伏兵奖励随章节缩放（第 1 章 40，第 3 章 100）', () => {
    const run1 = makeRun(1);
    applyEventChoice(run1, eventById('jian_jing_qiang_ren'), 1, createRng(2));
    expect(run1.pendingEventBattleReward).toBe(40);

    const run3 = makeRun(20);
    applyEventChoice(run3, eventById('jian_jing_qiang_ren'), 1, createRng(2));
    expect(run3.pendingEventBattleReward).toBe(100);
  });

  it('雷火丰与章节倍率叠加只翻一次：第 2 章 10~15 → 36~52，且卦象消耗记入 deltas', () => {
    const run = makeRun(10);
    run.buciCards = [buciCard('hex_lei_huo_feng')];
    // rng=0 → 基础 10 → 章节 ×1.75 = 18（17.5 四舍五入）→ 雷火丰 ×2 = 36
    const result = applyEventChoice(run, eventById('shan_shen_miao'), 1, () => 0);
    expect(run.tongbao).toBe(136);
    expect(result.deltas).toEqual([
      { kind: 'tongbao', amount: 36, label: '通宝 +36' },
      { kind: 'buci', amount: -1, label: '消耗卜辞' },
    ]);
    expect(run.buciCards).toHaveLength(0);
  });

  it('雷水解免除事件代价（10→0），与结算一致', () => {
    const run = makeRun(1, { tongbao: 100, destiny: 50 });
    run.buciCards = [buciCard('hex_lei_shui_jie')];
    applyEventChoice(run, eventById('suanming_xiansheng'), 0, () => 0.1);
    expect(run.tongbao).toBe(100);
    expect(run.destiny).toBe(65);
    expect(run.buciCards).toHaveLength(0);
  });
});

describe('满天命智能过滤 isEventUsefulAtState / rollEvent', () => {
  it('满天命 + 身无分文：纯回血/付费类事件无用；山神庙仍有通宝选项保持有用', () => {
    const run = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 0 });
    expect(isEventUsefulAtState(run, eventById('suanming_xiansheng'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('xingjiao_shang'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('chaping_xiejiao'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('shan_shen_miao'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('shihuang'))).toBe(true);
    // 战斗/气数上限/随机卜辞类不误伤
    expect(isEventUsefulAtState(run, eventById('zao_yu_dao_zei'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('baoxiang'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('diaoyu_laosou'))).toBe(true);
  });

  it('满天命但有钱有卜辞位：茶棚歇脚/山神庙/行脚商仍有用（可听书/翻功德箱/淘旧书）', () => {
    const run = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 100 });
    expect(isEventUsefulAtState(run, eventById('chaping_xiejiao'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('shan_shen_miao'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('xingjiao_shang'))).toBe(true);
  });

  it('非满天命时纯回血事件可用（茶棚歇脚 / 满天命回血选项判定）', () => {
    const normal = makeRun(1, { destiny: 40, tongbao: 0 });
    expect(isEventUsefulAtState(normal, eventById('chaping_xiejiao'))).toBe(true);
    // 满天命：+8 天命选项本身不提供正收益
    const full = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 100 });
    expect(isChoiceUsefulAtState(full, eventById('chaping_xiejiao').choices[0]!.effect)).toBe(false);
    expect(isChoiceUsefulAtState(full, eventById('chaping_xiejiao').choices[1]!.effect)).toBe(true);
  });

  it('满天命 + 卜辞栏已满：高山流水 / 上锁宝箱 / 算命先生 / 茶棚 / 行脚商 均无用', () => {
    const run = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 100, buci: true });
    fillBuciBar(run);
    expect(isEventUsefulAtState(run, eventById('gaoshan_liushui'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('baoxiang'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('suanming_xiansheng'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('chaping_xiejiao'))).toBe(false);
    expect(isEventUsefulAtState(run, eventById('xingjiao_shang'))).toBe(false);
    // 仍有通宝 / 气数上限 / 战斗收益的事件不受影响
    expect(isEventUsefulAtState(run, eventById('shan_shen_miao'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('chibi_yifeng'))).toBe(true);
    expect(isEventUsefulAtState(run, eventById('taoyuan_jieyi'))).toBe(true);
  });

  it('rollEvent：满天命 + 身无分文时 2000 次抽取永不落到无用事件，山神庙仍会出现', () => {
    const run = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 0 });
    const rng = createRng(7);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const ev = rollEvent(run, rng);
      expect(isEventUsefulAtState(run, ev)).toBe(true);
      expect(['suanming_xiansheng', 'xingjiao_shang', 'chaping_xiejiao']).not.toContain(ev.id);
      seen.add(ev.id);
    }
    expect(seen.has('shan_shen_miao')).toBe(true);
    expect(seen.has('shihuang')).toBe(true);
  });

  it('非满天命时可以抽到回血事件（茶棚歇脚/算命先生），满天命+没钱时抽不到', () => {
    const rng = createRng(11);
    const normal = makeRun(1, { destiny: 40, tongbao: 100 });
    const seenNormal = new Set<string>();
    for (let i = 0; i < 1500; i++) seenNormal.add(rollEvent(normal, rng).id);
    expect(seenNormal.has('chaping_xiejiao')).toBe(true);
    expect(seenNormal.has('suanming_xiansheng')).toBe(true);

    const fullBroke = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 0 });
    const seenFull = new Set<string>();
    for (let i = 0; i < 1500; i++) seenFull.add(rollEvent(fullBroke, rng).id);
    expect(seenFull.has('chaping_xiejiao')).toBe(false);
    expect(seenFull.has('suanming_xiansheng')).toBe(false);
    expect(seenFull.has('shan_shen_miao')).toBe(true);
  });

  it('满天命 + 卜辞栏满：poll 2000 次不会抽到高山流水/上锁宝箱', () => {
    const run = makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 100, buci: true });
    fillBuciBar(run);
    const rng = createRng(13);
    for (let i = 0; i < 2000; i++) {
      const ev = rollEvent(run, rng);
      expect(ev.id).not.toBe('gaoshan_liushui');
      expect(ev.id).not.toBe('baoxiang');
      expect(isEventUsefulAtState(run, ev)).toBe(true);
    }
  });
});

describe('EventResult.deltas 结果反馈', () => {
  it('通宝收益 delta 记录实际变化', () => {
    const run = makeRun(1);
    const result = applyEventChoice(run, eventById('shan_shen_miao'), 1, createRng(2));
    expect(result.deltas).toHaveLength(1);
    expect(result.deltas![0]).toMatchObject({ kind: 'tongbao' });
    expect(result.deltas![0]!.amount).toBe(run.tongbao - 100);
    expect(result.deltas![0]!.label).toBe(`通宝 +${run.tongbao - 100}`);
  });

  it('满天命时虔诚祭拜无实际变化 → deltas 为空；未满时按实际回复量记录（截断到上限）', () => {
    const full = makeRun(1, { destiny: INITIAL_DESTINY_MAX });
    const r1 = applyEventChoice(full, eventById('shan_shen_miao'), 0, createRng(2));
    expect(r1.success).toBe(true);
    expect(r1.deltas).toEqual([]);

    const nearFull = makeRun(1, { destiny: 70 });
    const r2 = applyEventChoice(nearFull, eventById('shan_shen_miao'), 0, createRng(2));
    expect(r2.deltas).toEqual([{ kind: 'destiny', amount: 10, label: '天命 +10' }]);
  });

  it('气数上限 / 卜辞 / 人杰 / 战斗 deltas', () => {
    const vit = makeRun(15);
    const r1 = applyEventChoice(vit, eventById('shachang_laobing'), 0, createRng(2));
    expect(r1.deltas).toEqual([{ kind: 'vitalityMax', amount: 1000, label: '气数上限 +1000' }]);

    const buci = makeRun(1);
    const r2 = applyEventChoice(buci, eventById('baoxiang'), 0, createRng(2));
    expect(r2.deltas).toEqual([{ kind: 'buci', amount: 1, label: '获得卜辞' }]);

    const recruit = makeRun(25);
    const r3 = applyEventChoice(recruit, eventById('wujiangting_bawang'), 0, createRng(2));
    expect(r3.deltas?.some((d) => d.kind === 'roster' && d.label.includes('项羽'))).toBe(true);

    const battle = makeRun(1);
    const r4 = applyEventChoice(battle, eventById('zao_yu_dao_zei'), 1, createRng(2));
    expect(r4.startBattle).toBe(true);
    expect(r4.deltas).toEqual([{ kind: 'battle', label: '迎战' }]);

    const rewarded = makeRun(10);
    const r5 = applyEventChoice(rewarded, eventById('jian_jing_qiang_ren'), 1, createRng(2));
    expect(r5.startBattle).toBe(true);
    expect(r5.deltas).toEqual([{ kind: 'battle', label: '迎战 · 胜后通宝 +70' }]);
  });

  it('费用不足失败时无 deltas；成功但无变化时 deltas 为空（由弹窗展示「无实际变化」）', () => {
    const poor = makeRun(1, { tongbao: 5 });
    const failed = applyEventChoice(poor, eventById('suanming_xiansheng'), 0, createRng(2));
    expect(failed.success).toBe(false);
    expect(failed.deltas).toEqual([]);

    const low = makeRun(20);
    const nothing = applyEventChoice(low, eventById('diaoyu_laosou'), 1, createRng(2));
    expect(nothing.success).toBe(true);
    expect(nothing.deltas).toEqual([]);
  });

  it('卜辞栏满时开启宝箱：success 但无变化，deltas 为空', () => {
    const run = makeRun(1, { buci: true });
    fillBuciBar(run);
    // rng=0.99 → 抽到卦库末位（不在栏中前 3 格内）→ 无处安放
    const result = applyEventChoice(run, eventById('baoxiang'), 0, () => 0.99);
    expect(result.success).toBe(true);
    expect(result.deltas).toEqual([]);
    expect(run.buciCards).toHaveLength(3);
  });

  it('captureEventState / diffEventState：纯函数对比快照与实际变化', () => {
    const run = makeRun(1);
    const before = captureEventState(run);
    run.tongbao += 25;
    run.destiny -= 8;
    run.vitalityMaxBoost = (run.vitalityMaxBoost ?? 0) + 800;
    run.roster.push('zhangfei');
    run.buciCards.push(buciCard('hex_lei_huo_feng'));
    const deltas = diffEventState(before, run);
    expect(deltas).toEqual([
      { kind: 'tongbao', amount: 25, label: '通宝 +25' },
      { kind: 'destiny', amount: -8, label: '天命 -8' },
      { kind: 'vitalityMax', amount: 800, label: '气数上限 +800' },
      { kind: 'buci', amount: 1, label: '获得卜辞' },
      { kind: 'roster', amount: 1, label: '获得人杰 · 张飞' },
    ]);
    // 无变化时为空
    expect(diffEventState(captureEventState(run), run)).toEqual([]);
  });

  it('招募引荐（shopItem）不直接改变阵容，deltas 仅含 offer 之外的零变化', () => {
    const run = makeRun(1);
    const before = captureEventState(run);
    const result = applyEventChoice(run, eventById('liulang_wushi'), 0, createRng(2));
    expect(result.shopItem?.kind).toBe('character');
    expect(result.deltas).toEqual([]);
    expect(diffEventState(before, run)).toEqual([]);
  });
});

describe('无尽模式事件层数回绕（effectiveEventFloor）', () => {
  it('effectiveEventFloor：standard/quick 用真实层号，endless 每 36 层回绕', () => {
    expect(effectiveEventFloor(makeRun(40, { mode: 'standard' }))).toBe(40);
    expect(effectiveEventFloor(makeRun(5, { mode: 'quick' }))).toBe(5);
    expect(effectiveEventFloor(makeRun(1, { mode: 'endless' }))).toBe(1);
    expect(effectiveEventFloor(makeRun(36, { mode: 'endless' }))).toBe(36);
    expect(effectiveEventFloor(makeRun(37, { mode: 'endless' }))).toBe(1);
    expect(effectiveEventFloor(makeRun(40, { mode: 'endless' }))).toBe(4);
    expect(effectiveEventFloor(makeRun(45, { mode: 'endless' }))).toBe(9);
    expect(effectiveEventFloor(makeRun(73, { mode: 'endless' }))).toBe(1);
  });

  it('endless 第 40 层（等效第 4 层）：可抽到 [1,36] 常规事件，不会抽到 [10,36]/[19,36] 专属事件', () => {
    const run = makeRun(40, { mode: 'endless', destiny: 50, tongbao: 100, buci: true });
    const rng = createRng(41);
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const ev = rollEvent(run, rng);
      seen.add(ev.id);
      expect(ev.floors[0]).toBeLessThanOrEqual(4);
      expect(ev.id).not.toBe('shachang_laobing');
      expect(ev.id).not.toBe('guzhanchang_yizhi');
      expect(ev.id).not.toBe('woxin_changdan');
      expect(ev.id).not.toBe('wujiangting_bawang');
    }
    expect(seen.has('shan_shen_miao')).toBe(true);
    expect(seen.has('shihuang')).toBe(true);
    expect(seen.has('chaping_xiejiao')).toBe(true);
  });

  it('endless 第 45 层（等效第 9 层）：同样按 [1,36] 区间抽取，不出现 10 层以上专属事件', () => {
    const run = makeRun(45, { mode: 'endless', destiny: 50, tongbao: 100, buci: true });
    const rng = createRng(43);
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const ev = rollEvent(run, rng);
      seen.add(ev.id);
      expect(ev.floors[0]).toBeLessThanOrEqual(9);
      expect(ev.id).not.toBe('shachang_laobing');
      expect(ev.id).not.toBe('guzhanchang_yizhi');
      expect(ev.id).not.toBe('woxin_changdan');
      expect(ev.id).not.toBe('wujiangting_bawang');
    }
    expect(seen.has('shan_shen_miao')).toBe(true);
    expect(seen.has('shihuang')).toBe(true);
  });

  it('floor_gte 触发条件仍用真实层号：endless 第 40 层可触发赤壁遗风的 floor_gte 19', () => {
    const run = makeRun(40, { mode: 'endless', destiny: 50, tongbao: 100, buci: true });
    const rng = createRng(47);
    const rareSeen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const ev = rollEvent(run, rng);
      if (ev.pool === 'rare') rareSeen.add(ev.id);
    }
    // 凤毛麟角池：chibi_yifeng（真实层 40 ≥ 19 触发）与 gaoshan_liushui（持卜辞触发）
    expect([...rareSeen].sort()).toEqual(['chibi_yifeng', 'gaoshan_liushui']);
  });

  it('endless 通宝奖励仍按真实层数倍率：第 40 层（×4）山神庙 10~15 → 40~60', () => {
    expect(eventTongbaoMultiplier(40)).toBe(4);
    expect(eventTongbaoMultiplier(45)).toBe(4);
    expect(eventTongbaoMultiplier(46)).toBe(4.75);
    for (let seed = 1; seed <= 30; seed++) {
      const run = makeRun(40, { mode: 'endless' });
      const before = run.tongbao;
      applyEventChoice(run, eventById('shan_shen_miao'), 1, createRng(seed));
      const gain = run.tongbao - before;
      expect(gain).toBeGreaterThanOrEqual(40);
      expect(gain).toBeLessThanOrEqual(60);
    }
  });
});
