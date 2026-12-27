import { describe, it, expect } from 'vitest';
import { createNewRun, INITIAL_DESTINY_MAX, ROSTER_MAX } from '../RunState';
import type { RunState } from '../RunState';
import { createRng } from '../../engine/MapGenerator';
import { GAME_EVENTS } from '../Events';
import type { EventChoice, GameEvent } from '../Events';
import {
  describeChoiceHint,
  deltaTone,
  EVENT_POOL_META,
  previewVitalityMaxGain,
} from '../EventPresentation';
import { HEXAGRAM_CATALOG } from '../Shop';
import { PLAYER_CHARACTER_LIST } from '../Character';

/** 构造一个便于测试的事件预览环境 */
function makeRun(floor: number, opts: { roster?: string[]; tongbao?: number; destiny?: number; buci?: boolean } = {}): RunState {
  const run = createNewRun(createRng(1));
  run.floor = floor;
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

function choiceOf(eventId: string, idx: number): EventChoice {
  const choice = eventById(eventId).choices[idx];
  if (!choice) throw new Error(`选项不存在: ${eventId}#${idx}`);
  return choice;
}

function buciCard(id: string) {
  const entry = HEXAGRAM_CATALOG.find((c) => c.buci.id === id);
  if (!entry) throw new Error(`卦象不存在: ${id}`);
  return { ...entry.buci, count: 1 };
}

function fillBuciBar(run: RunState): void {
  run.buciCards = HEXAGRAM_CATALOG.slice(0, 3).map((c) => ({ ...c.buci, count: 1 }));
}

describe('EVENT_POOL_META 四池展示元数据', () => {
  it('标签与稀有度池对应，四池配色互不相同', () => {
    expect(EVENT_POOL_META.legendary.label).toBe('旷古罕见');
    expect(EVENT_POOL_META.rare.label).toBe('凤毛麟角');
    expect(EVENT_POOL_META.uncommon.label).toBe('可遇难求');
    expect(EVENT_POOL_META.common.label).toBe('稀松平常');
    const accents = new Set(Object.values(EVENT_POOL_META).map((m) => m.accent));
    expect(accents.size).toBe(4);
    for (const meta of Object.values(EVENT_POOL_META)) {
      expect(meta.text).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe('describeChoiceHint 收益/风险预览', () => {
  it('通宝收益随章节倍率变化：第 1 章 10~15、第 2 章 18~26、第 3 章 25~38', () => {
    expect(describeChoiceHint(makeRun(1), choiceOf('shan_shen_miao', 1))).toEqual({
      text: '通宝 +10~15',
      tone: 'good',
    });
    expect(describeChoiceHint(makeRun(10), choiceOf('shan_shen_miao', 1)).text).toBe('通宝 +18~26');
    expect(describeChoiceHint(makeRun(19), choiceOf('shan_shen_miao', 1)).text).toBe('通宝 +25~38');
    expect(describeChoiceHint(makeRun(28), choiceOf('shan_shen_miao', 1)).text).toBe('通宝 +33~49');
  });

  it('满天命时纯回血选项：标「天命已满，收益为 0」并建议禁用', () => {
    const full = describeChoiceHint(
      makeRun(1, { destiny: INITIAL_DESTINY_MAX }),
      choiceOf('shan_shen_miao', 0),
    );
    expect(full).toEqual({
      text: '天命已满，收益为 0',
      tone: 'neutral',
      disabled: true,
      reason: '天命已满',
    });
    // 非满天命：显示实际可回复量（受上限截断）
    expect(describeChoiceHint(makeRun(1, { destiny: 70 }), choiceOf('shan_shen_miao', 0))).toEqual({
      text: '天命 +10',
      tone: 'good',
    });
    expect(describeChoiceHint(makeRun(1, { destiny: 40 }), choiceOf('shan_shen_miao', 0)).text).toBe('天命 +15');
  });

  it('风险选项：通宝区间 + 风险概率 + 扣减数值，tone=risky', () => {
    const hint = describeChoiceHint(makeRun(1), choiceOf('shihuang', 1));
    expect(hint.text).toBe('通宝 +20~35 · 25% 风险（天命 -8）');
    expect(hint.tone).toBe('risky');
    expect(hint.disabled).toBeUndefined();
    expect(describeChoiceHint(makeRun(10), choiceOf('shihuang', 1)).text).toBe('通宝 +35~61 · 25% 风险（天命 -8）');
  });

  it('付费选项通宝不足：disabled + 原因，并给出所需数额', () => {
    const poor = makeRun(1, { tongbao: 10, destiny: 50 });
    const buyBuci = describeChoiceHint(poor, choiceOf('xingjiao_shang', 1)); // 旧书 15
    expect(buyBuci.disabled).toBe(true);
    expect(buyBuci.reason).toBe('通宝不足');
    expect(buyBuci.text).toBe('通宝不足（需 15）· 花 15 通宝 得随机卜辞');

    const trade = describeChoiceHint(poor, choiceOf('xingjiao_shang', 0)); // 续命丹 30
    expect(trade.disabled).toBe(true);
    expect(trade.reason).toBe('通宝不足');

    const ask = describeChoiceHint(poor, choiceOf('suanming_xiansheng', 0)); // 问前程 10
    expect(ask.disabled).toBeUndefined(); // 10 通宝刚好够
    expect(ask.tone).toBe('risky');
    expect(ask.text).toContain('花 10 通宝');
  });

  it('余额充足时付费选项可用，并展示实际收益', () => {
    const rich = makeRun(1, { tongbao: 100, destiny: 50 });
    const buyBuci = describeChoiceHint(rich, choiceOf('xingjiao_shang', 1));
    expect(buyBuci).toEqual({ text: '花 15 通宝 · 获得随机卜辞', tone: 'good' });

    const trade = describeChoiceHint(rich, choiceOf('xingjiao_shang', 0));
    expect(trade).toEqual({ text: '花 30 通宝 · 天命 +15', tone: 'good' });
  });

  it('满天命时付费换天命选项禁用并提示收益为 0；接近上限时按实际可回复量显示', () => {
    const full = describeChoiceHint(
      makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 100 }),
      choiceOf('xingjiao_shang', 0),
    );
    expect(full.disabled).toBe(true);
    expect(full.reason).toBe('天命已满');
    expect(full.text).toContain('天命已满，收益为 0');

    const nearFull = describeChoiceHint(
      makeRun(1, { destiny: 70, tongbao: 100 }),
      choiceOf('xingjiao_shang', 0),
    );
    expect(nearFull).toEqual({ text: '花 30 通宝 · 天命 +10', tone: 'good' });
  });

  it('满天命时问前程（destiny_random）禁用；非满天命显示胜率/收益/损失', () => {
    const full = describeChoiceHint(
      makeRun(1, { destiny: INITIAL_DESTINY_MAX, tongbao: 100 }),
      choiceOf('suanming_xiansheng', 0),
    );
    expect(full.disabled).toBe(true);
    expect(full.reason).toBe('天命已满');

    const normal = describeChoiceHint(
      makeRun(1, { destiny: 50, tongbao: 100 }),
      choiceOf('suanming_xiansheng', 0),
    );
    expect(normal.tone).toBe('risky');
    expect(normal.disabled).toBeUndefined();
    expect(normal.text).toBe('花 10 通宝 · 60% 天命 +15，败则天命 -10');
  });

  it('卜辞栏满（3/3）时随机卜辞选项禁用并显示原因', () => {
    const run = makeRun(1);
    fillBuciBar(run);
    const open = describeChoiceHint(run, choiceOf('baoxiang', 0));
    expect(open.disabled).toBe(true);
    expect(open.reason).toBe('卜辞栏已满');
    expect(open.text).toBe('卜辞栏已满（3/3）· 随机卜辞无处安放');

    const listen = describeChoiceHint(run, choiceOf('chaping_xiejiao', 1));
    expect(listen.disabled).toBe(true);
    expect(listen.reason).toBe('卜辞栏已满');
  });

  it('队伍已满时招募选项禁用；已在队伍中的指定人杰禁用；满员时指定人杰改为通宝 +50', () => {
    const full = makeRun(25);
    full.roster = PLAYER_CHARACTER_LIST.slice(0, ROSTER_MAX).map((c) => c.id) as RunState['roster'];
    const recruit = describeChoiceHint(full, choiceOf('liulang_wushi', 0));
    expect(recruit.disabled).toBe(true);
    expect(recruit.reason).toBe('队伍已满');
    expect(recruit.text).toContain('队伍已满');

    const fullNoXiangyu = makeRun(25);
    fullNoXiangyu.roster = PLAYER_CHARACTER_LIST
      .filter((c) => c.id !== 'xiangyu')
      .slice(0, ROSTER_MAX)
      .map((c) => c.id) as RunState['roster'];
    const replacement = describeChoiceHint(fullNoXiangyu, choiceOf('wujiangting_bawang', 0));
    expect(replacement.disabled).toBeUndefined();
    expect(replacement).toEqual({ text: '队伍已满 · 改为通宝 +50', tone: 'good' });

    const owned = describeChoiceHint(
      makeRun(25, { roster: ['hanxin', 'xiangyu'] }),
      choiceOf('wujiangting_bawang', 0),
    );
    expect(owned.disabled).toBe(true);
    expect(owned.reason).toBe('已在队伍中');
    expect(owned.text).toBe('已在队伍中 · 无变化');

    const normal = describeChoiceHint(makeRun(25), choiceOf('wujiangting_bawang', 0));
    expect(normal).toEqual({ text: '获得人杰 · 项羽', tone: 'good' });
  });

  it('打折招募：余额不足或满员时禁用；余额充足时展示折扣与起价', () => {
    const poor = describeChoiceHint(makeRun(1, { tongbao: 10 }), choiceOf('liulang_wushi', 0));
    expect(poor.disabled).toBe(true);
    expect(poor.reason).toBe('通宝不足');
    expect(poor.text).toContain('8 折招募随机人杰');

    const rich = describeChoiceHint(makeRun(1, { tongbao: 10000 }), choiceOf('liulang_wushi', 0));
    expect(rich.disabled).toBeUndefined();
    expect(rich.tone).toBe('good');
    expect(rich.text).toContain('8 折招募随机人杰');
  });

  it('条件选项（钓鱼老叟·虚心请教）：条件未达成提示无所得，达成提示获得姜尚', () => {
    const low = describeChoiceHint(makeRun(20), choiceOf('diaoyu_laosou', 1));
    expect(low.tone).toBe('neutral');
    expect(low.text).toContain('无所得');
    expect(low.disabled).toBeUndefined();

    expect(describeChoiceHint(makeRun(28), choiceOf('diaoyu_laosou', 1))).toEqual({
      text: '获得人杰 · 姜尚',
      tone: 'good',
    });
    expect(describeChoiceHint(makeRun(5, { buci: true }), choiceOf('diaoyu_laosou', 1)).text).toBe(
      '获得人杰 · 姜尚',
    );
  });

  it('气数上限提示含周瑜 / 桃园人杰加成，预览与实际结算一致', () => {
    expect(describeChoiceHint(makeRun(25), choiceOf('chibi_yifeng', 0))).toEqual({
      text: '气数上限 +1200',
      tone: 'good',
    });
    expect(describeChoiceHint(makeRun(25, { roster: ['zhouyu'] }), choiceOf('chibi_yifeng', 0)).text).toBe(
      '气数上限 +2000（人杰加成）',
    );
    expect(
      describeChoiceHint(makeRun(5, { roster: ['zhangfei', 'guanyu'] }), choiceOf('taoyuan_jieyi', 0)).text,
    ).toBe('气数上限 +2500（人杰加成）');

    const chibi = eventById('chibi_yifeng').choices[0]!.effect;
    if (chibi.type !== 'vitality_max_up') throw new Error('unexpected effect');
    expect(previewVitalityMaxGain(makeRun(25, { roster: ['zhouyu'] }), chibi)).toBe(2000);
    expect(previewVitalityMaxGain(makeRun(25), chibi)).toBe(1200);
  });

  it('市集赌马：显示下注成本与章节缩放后的赢额，余额不足禁用', () => {
    const hint = describeChoiceHint(makeRun(20, { tongbao: 100 }), choiceOf('shiji_duma', 0));
    expect(hint.tone).toBe('risky');
    expect(hint.disabled).toBeUndefined();
    expect(hint.text).toBe('花 40 通宝 · 40% 赢通宝 +250 · 败则损失 40');

    const poor = describeChoiceHint(makeRun(20, { tongbao: 30 }), choiceOf('shiji_duma', 0));
    expect(poor.disabled).toBe(true);
    expect(poor.reason).toBe('通宝不足');
  });

  it('战斗与伏兵奖励预览：战斗用风险提示，奖励随章节缩放', () => {
    const battle = describeChoiceHint(makeRun(1), choiceOf('zao_yu_dao_zei', 1));
    expect(battle).toEqual({ text: '进入战斗', tone: 'risky' });

    const rewarded = describeChoiceHint(makeRun(10), choiceOf('jian_jing_qiang_ren', 1));
    expect(rewarded.tone).toBe('risky');
    expect(rewarded.text).toBe('进入战斗 · 胜后通宝 +70');
  });

  it('卦象修正预览与结算规则一致：雷水解减半 / 雷火丰翻倍 / 山水蒙挡损', () => {
    const jieRun = makeRun(1, { tongbao: 100, destiny: 50 });
    jieRun.buciCards = [buciCard('hex_lei_shui_jie')];
    expect(describeChoiceHint(jieRun, choiceOf('suanming_xiansheng', 0)).text).toContain('花 5 通宝');
    expect(describeChoiceHint(jieRun, choiceOf('suanming_xiansheng', 1)).text).toBe('花 8 通宝 · 获得随机卜辞');
    // 预览不消耗卦象
    expect(jieRun.buciCards).toHaveLength(1);

    const fengRun = makeRun(10);
    fengRun.buciCards = [buciCard('hex_lei_huo_feng')];
    expect(describeChoiceHint(fengRun, choiceOf('shan_shen_miao', 1)).text).toBe('通宝 +36~52');

    const mengRun = makeRun(1, { destiny: 50 });
    mengRun.buciCards = [buciCard('hex_shan_shui_meng')];
    const blocked = describeChoiceHint(mengRun, choiceOf('zao_yu_dao_zei', 2));
    expect(blocked.tone).toBe('good');
    expect(blocked.text).toBe('天命无损 · 山水蒙可挡');
  });

  it('离开选项：中性「无得失」，不产生禁用', () => {
    const hint = describeChoiceHint(makeRun(1), choiceOf('shan_shen_miao', 2));
    expect(hint.tone).toBe('neutral');
    expect(hint.disabled).toBeUndefined();
    expect(hint.text).toContain('无得失');
  });
});

describe('deltaTone 实际收益色调', () => {
  it('上涨 good、下降 bad、战斗 battle、无 amount 为 neutral', () => {
    expect(deltaTone({ kind: 'tongbao', amount: 35, label: '通宝 +35' })).toBe('good');
    expect(deltaTone({ kind: 'vitalityMax', amount: 800, label: '气数上限 +800' })).toBe('good');
    expect(deltaTone({ kind: 'destiny', amount: -8, label: '天命 -8' })).toBe('bad');
    expect(deltaTone({ kind: 'tongbao', amount: -25, label: '通宝 -25' })).toBe('bad');
    expect(deltaTone({ kind: 'battle', label: '迎战' })).toBe('battle');
    expect(deltaTone({ kind: 'buci', amount: 1, label: '获得卜辞' })).toBe('good');
    expect(deltaTone({ kind: 'buci', label: '获得卜辞' })).toBe('neutral');
  });
});
