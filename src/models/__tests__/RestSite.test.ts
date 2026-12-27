import { describe, expect, it } from 'vitest';
import { createRng } from '../../engine/MapGenerator';
import { createNewRun } from '../RunState';
import {
  REST_FUNDS_TONGBAO,
  REST_HEAL_AMOUNT,
  applyRestOption,
  createTrainCardPool,
  getRestOptionViews,
  pickTrainTargets,
} from '../RestSite';

function makeRun() {
  return createNewRun(createRng(1), 'hanxin', 'standard');
}

describe('RestSite 驿站', () => {
  it('训练池为 54 张标准牌，键唯一', () => {
    const pool = createTrainCardPool();
    expect(pool).toHaveLength(54);
    expect(new Set(pool.map((c) => `${c.suit ?? 'joker'}-${c.rank}`)).size).toBe(54);
  });

  it('歇脚回复 25 天命并夹紧到上限', () => {
    const run = makeRun();
    run.destiny = 70; // 上限 80 → 只能回复 10
    const r = applyRestOption(run, 'heal');
    expect(r.ok).toBe(true);
    expect(run.destiny).toBe(run.destinyMax);
    expect(r.message).toContain('+10');
  });

  it('满天命时歇脚被拒绝且状态不变', () => {
    const run = makeRun();
    run.destiny = run.destinyMax;
    const before = JSON.stringify(run);
    const r = applyRestOption(run, 'heal');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('天命已满');
    expect(JSON.stringify(run)).toBe(before);
    const views = getRestOptionViews(run);
    expect(views.find((v) => v.id === 'heal')!.disabled).toBe(true);
  });

  it('未满天命时预览显示实际回复量', () => {
    const run = makeRun();
    run.destiny = 65;
    const heal = getRestOptionViews(run).find((v) => v.id === 'heal')!;
    expect(heal.disabled).toBe(false);
    expect(heal.hint).toContain('15'); // 上限 80 → 实际 15
    expect(REST_HEAL_AMOUNT).toBe(25);
  });

  it('操练随机强化 3 种不同牌，累计到 scoreBoosts 并封顶 +5', () => {
    const run = makeRun();
    const r1 = applyRestOption(run, 'train', createRng(7));
    expect(r1.ok).toBe(true);
    const keys = Object.keys(run.scoreBoosts ?? {});
    expect(keys).toHaveLength(3);
    expect(Object.values(run.scoreBoosts!).every((v) => v === 1)).toBe(true);

    // 每个目标封顶 +5
    for (const k of keys) run.scoreBoosts![k] = 5;
    const targets = pickTrainTargets(run, createRng(7));
    expect(targets.every((c) => (run.scoreBoosts![`${c.suit ?? 'joker'}_${c.rank}`] ?? 0) < 5)).toBe(true);
    for (let i = 0; i < 8; i++) applyRestOption(run, 'train', createRng(100 + i));
    expect(Object.values(run.scoreBoosts!).every((v) => v <= 5)).toBe(true);
  });

  it('打理行囊获得 20 通宝', () => {
    const run = makeRun();
    run.tongbao = 100;
    const r = applyRestOption(run, 'funds');
    expect(r.ok).toBe(true);
    expect(run.tongbao).toBe(100 + REST_FUNDS_TONGBAO);
  });
});
