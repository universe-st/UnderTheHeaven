import { CARD_RANKS, SUITS, cardDisplayName, cardScoreBoostKey, rankToLabel, type Card } from './Card';
import type { RunState } from './RunState';

/**
 * 驿站（rest 节点）：地图上新增的休整节点，三选一后即通过该节点并推进一层。
 * - 歇脚：回复天命（上限不足时禁用，避免满天命白跑）
 * - 操练：随机 3 种标准扑克牌永久 +1 分（写入 run.scoreBoosts，跨战斗生效）
 * - 打理行囊：通宝 +20
 */
export type RestOptionId = 'heal' | 'train' | 'funds';

export const REST_HEAL_AMOUNT = 25;
export const REST_FUNDS_TONGBAO = 20;
export const REST_TRAIN_COUNT = 3;

type TrainCard = Pick<Card, 'uid' | 'suit' | 'rank' | 'rankLabel' | 'score'>;

/** 训练池：54 张标准牌（不含四象印），顺序固定便于测试与回放 */
export function createTrainCardPool(): TrainCard[] {
  const pool: TrainCard[] = [];
  for (const suit of SUITS) {
    for (const rank of CARD_RANKS) {
      pool.push({ uid: `train-${suit}-${rank}`, suit, rank, rankLabel: rankToLabel(rank), score: rank });
    }
  }
  pool.push({ uid: 'train-joker-25', suit: null, rank: 25, rankLabel: '虎', score: 25 });
  pool.push({ uid: 'train-joker-30', suit: null, rank: 30, rankLabel: '龍', score: 30 });
  return pool;
}

/** 纯函数：选出本次操练强化的卡牌身份键（不重复） */
export function pickTrainTargets(run: RunState, rng: () => number = Math.random): TrainCard[] {
  const pool = createTrainCardPool();
  // 先剔除已经叠满 +5 的牌，避免把强化浪费在封顶项上；不足时仍从全池补足
  const boosts = run.scoreBoosts ?? {};
  const open = pool.filter((c) => (boosts[cardScoreBoostKey(c)] ?? 0) < 5);
  const source = open.length >= REST_TRAIN_COUNT ? open : pool;
  const arr = [...source];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr.slice(0, Math.min(REST_TRAIN_COUNT, arr.length));
}

export interface RestOptionView {
  id: RestOptionId;
  badge: string;
  title: string;
  description: string;
  hint: string;
  disabled: boolean;
  reason?: string;
}

/** 选项预览（弹窗与实际结算共用同一套数值口径） */
export function getRestOptionViews(run: RunState): RestOptionView[] {
  const missing = Math.max(0, run.destinyMax - run.destiny);
  const healAmount = Math.min(REST_HEAL_AMOUNT, missing);
  const healFull = missing <= 0;
  return [
    {
      id: 'heal',
      badge: '回复',
      title: '歇脚休整',
      description: `卸下行囊，温一壶热茶。\n回复 ${REST_HEAL_AMOUNT} 点天命。`,
      hint: healFull ? '天命已满，无需歇息' : `回复 ${healAmount} 天命（${run.destiny} → ${run.destiny + healAmount}）`,
      disabled: healFull,
      reason: healFull ? '天命已满' : undefined,
    },
    {
      id: 'train',
      badge: '永久',
      title: '演武操练',
      description: `随机磨炼 ${REST_TRAIN_COUNT} 种扑克牌。\n每种永久 +1 分。`,
      hint: `随机 ${REST_TRAIN_COUNT} 种牌永久 +1 分（每种上限 +5）`,
      disabled: false,
    },
    {
      id: 'funds',
      badge: '通宝',
      title: '打理行囊',
      description: `清点沿途铜钱，换成整串。\n获得 ${REST_FUNDS_TONGBAO} 通宝。`,
      hint: `通宝 +${REST_FUNDS_TONGBAO}`,
      disabled: false,
    },
  ];
}

export interface RestOptionResult {
  ok: boolean;
  message: string;
  reason?: string;
}

/** 应用驿站选择；失败（如满天命选歇脚）时不修改任何状态 */
export function applyRestOption(
  run: RunState,
  option: RestOptionId,
  rng: () => number = Math.random,
): RestOptionResult {
  if (option === 'heal') {
    const missing = run.destinyMax - run.destiny;
    if (missing <= 0) {
      return { ok: false, message: '天命已满，无需歇息', reason: '天命已满' };
    }
    const healed = Math.min(REST_HEAL_AMOUNT, missing);
    run.destiny += healed;
    return { ok: true, message: `驿站歇脚 · 天命 +${healed}` };
  }

  if (option === 'train') {
    const targets = pickTrainTargets(run, rng);
    const boosts = run.scoreBoosts ?? {};
    for (const card of targets) {
      const key = cardScoreBoostKey(card);
      boosts[key] = Math.min(5, (boosts[key] ?? 0) + 1);
    }
    run.scoreBoosts = boosts;
    const names = targets.map((c) => cardDisplayName(c as Card)).join('、');
    return { ok: true, message: `驿站操练 · ${names} 永久 +1 分` };
  }

  run.tongbao += REST_FUNDS_TONGBAO;
  return { ok: true, message: `打理行囊 · 通宝 +${REST_FUNDS_TONGBAO}` };
}
