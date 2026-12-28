import type { RunState } from './RunState';
import { BUCI_BAR_MAX, ROSTER_MAX } from './RunState';
import type { EventChoice, EventDelta, EventEffect, EventPool } from './Events';
import {
  evalCondition,
  hasRoomForRandomBuci,
  previewEventCost,
  scaleTongbaoByChapter,
} from './Events';
import { PLAYER_CHARACTER_LIST } from './Character';
import { characterPrice } from './Shop';

/**
 * 事件展示层纯函数（无 Phaser 依赖，可单测）：
 * - describeChoiceHint：从 EventChoice.effect 推导选项的简明收益/风险提示 + 不可用判定；
 * - deltaTone：实际收益 chip 的语义色调；
 * - EVENT_POOL_META：四概率池的稀有度标签与配色。
 *
 * 预览只读 run（不消耗卜辞/不改状态），与 applyEventChoice 的成本/截断规则保持一致：
 * - 雷水解（事件代价免除）→ 预览代价按 0 显示；
 * - 雷火丰（事件通宝奖励翻倍）→ 预览通宝按翻倍显示；
 * - 山水蒙（抵挡一次事件天命扣减）→ 预览天命损失为 0；
 * - 章节通宝倍率 → 与结算一致的取整结果。
 */

export type ChoiceHintTone = 'good' | 'bad' | 'risky' | 'neutral';

export interface ChoiceHint {
  /** 完整提示文案（不可用时包含原因，可直接展示） */
  text: string;
  tone: ChoiceHintTone;
  /** 当前状态下不可选（资源不足 / 天命已满回血 / 卜辞栏满 / 队伍已满等），UI 应禁用点击并灰显 */
  disabled?: boolean;
  /** 不可用原因短标签（disabled=true 时给出） */
  reason?: string;
}

export type DeltaTone = 'good' | 'bad' | 'battle' | 'neutral';

export interface EventPoolPresentation {
  label: string;
  /** 强调色（数字，用于 Phaser Graphics） */
  accent: number;
  border: number;
  fill: number;
  text: string;
}

/** 四概率池的展示元数据：旷古罕见金 / 凤毛麟角朱红 / 可遇难求蓝 / 稀松平常灰青 */
export const EVENT_POOL_META: Record<EventPool, EventPoolPresentation> = {
  legendary: { label: '旷古罕见', accent: 0xf2cb62, border: 0xe8c060, fill: 0x33260c, text: '#ffe9a8' },
  rare: { label: '凤毛麟角', accent: 0xe07a52, border: 0xd05a3e, fill: 0x35150f, text: '#ffb79f' },
  uncommon: { label: '可遇难求', accent: 0x6aa8e0, border: 0x5a9bd8, fill: 0x10202e, text: '#a9d4ff' },
  common: { label: '稀松平常', accent: 0x93aca8, border: 0x7f9a98, fill: 0x1c2626, text: '#cfdedb' },
};

function hasBuci(run: RunState, id: string): boolean {
  return run.buciCards.some((c) => c.id === id && c.count > 0);
}

/** 预览正向通宝收益：章节倍率取整后，若持有雷火丰再翻倍（不消耗卦象） */
function predictedTongbaoGain(run: RunState, baseAmount: number): number {
  const scaled = scaleTongbaoByChapter(run.floor, baseAmount);
  if (scaled <= 0) return scaled;
  const feng = run.buciCards.find((c) => c.id === 'hex_lei_huo_feng' && c.count > 0);
  return feng?.effect.kind === 'event_tongbao_mult' ? scaled * feng.effect.mult : scaled;
}

/** 预览实际可回复的天命（受上限截断） */
function predictedDestinyGain(run: RunState, amount: number): number {
  if (amount <= 0) return 0;
  return Math.min(amount, Math.max(0, run.destinyMax - run.destiny));
}

/** 预览实际会损失的天命（山水蒙抵挡 → 0；下限 0） */
function predictedDestinyLoss(run: RunState, negativeAmount: number): number {
  if (negativeAmount >= 0) return 0;
  if (hasBuci(run, 'hex_shan_shui_meng')) return 0;
  return Math.min(-negativeAmount, Math.max(0, run.destiny));
}

/** 预览「气数上限 +N」的实际数值（含周瑜/桃园人杰加成） */
export function previewVitalityMaxGain(
  run: RunState,
  effect: Extract<EventEffect, { type: 'vitality_max_up' }>,
): number {
  if (effect.amountIfHasCharacter && run.roster.includes(effect.amountIfHasCharacter.characterId)) {
    return effect.amountIfHasCharacter.amount;
  }
  if (effect.amountIfHasBothCharacters?.characterIds.every((id) => run.roster.includes(id))) {
    return effect.amountIfHasBothCharacters.amount;
  }
  return effect.amount;
}

function fullDestinyHint(): ChoiceHint {
  return { text: '天命已满，收益为 0', tone: 'neutral', disabled: true, reason: '天命已满' };
}

function buciFullHint(run: RunState): ChoiceHint {
  return {
    text: `卜辞栏已满（${run.buciCards.length}/${BUCI_BAR_MAX}）· 随机卜辞无处安放`,
    tone: 'neutral',
    disabled: true,
    reason: '卜辞栏已满',
  };
}

function unaffordableHint(cost: number, suffix: string): ChoiceHint {
  return {
    text: `通宝不足（需 ${cost}）· ${suffix}`,
    tone: 'neutral',
    disabled: true,
    reason: '通宝不足',
  };
}

/** 选项效果预览（从 EventChoice.effect 推导简明标签；不可用选项给出 disabled + 原因） */
export function describeChoiceHint(run: RunState, choice: EventChoice): ChoiceHint {
  return describeEffectHint(run, choice.effect);
}

function describeEffectHint(run: RunState, effect: EventEffect): ChoiceHint {
  switch (effect.type) {
    case 'none':
      return { text: '不作停留 · 无得失', tone: 'neutral' };

    case 'tongbao': {
      if (effect.amount > 0) {
        if (effect.amountMax !== undefined && effect.amountMax > effect.amount) {
          const lo = predictedTongbaoGain(run, effect.amount);
          const hi = predictedTongbaoGain(run, effect.amountMax);
          return { text: `通宝 +${lo === hi ? `${lo}` : `${lo}~${hi}`}`, tone: 'good' };
        }
        return { text: `通宝 +${predictedTongbaoGain(run, effect.amount)}`, tone: 'good' };
      }
      if (effect.amount < 0) {
        const loss = Math.min(-effect.amount, run.tongbao);
        if (loss === 0) return { text: '通宝不足 · 无财可破', tone: 'neutral' };
        return { text: `通宝 -${loss}`, tone: 'bad' };
      }
      return { text: '无通宝变化', tone: 'neutral' };
    }

    case 'destiny': {
      if (effect.amount > 0) {
        const gain = predictedDestinyGain(run, effect.amount);
        if (gain <= 0) return fullDestinyHint();
        return { text: `天命 +${gain}`, tone: 'good' };
      }
      if (effect.amount < 0) {
        if (hasBuci(run, 'hex_shan_shui_meng')) {
          return { text: '天命无损 · 山水蒙可挡', tone: 'good' };
        }
        const loss = predictedDestinyLoss(run, effect.amount);
        if (loss === 0) return { text: '天命已尽，无可再损', tone: 'neutral' };
        return { text: `天命 -${loss}`, tone: 'bad' };
      }
      return { text: '无天命变化', tone: 'neutral' };
    }

    case 'tongbao_with_risk': {
      const lo = predictedTongbaoGain(run, effect.amount);
      const hi = predictedTongbaoGain(run, effect.amountMax);
      const riskPct = Math.round(effect.riskChance * 100);
      const blocked = hasBuci(run, 'hex_shan_shui_meng');
      const riskText = blocked
        ? `${riskPct}% 风险（山水蒙可挡）`
        : `${riskPct}% 风险（天命 ${effect.riskDestiny}）`;
      return {
        text: `通宝 +${lo === hi ? `${lo}` : `${lo}~${hi}`} · ${riskText}`,
        tone: 'risky',
      };
    }

    case 'destiny_random': {
      const cost = previewEventCost(run, effect.cost);
      const pct = Math.round(effect.winChance * 100);
      if (run.tongbao < cost) {
        return unaffordableHint(cost, `花 ${cost} 通宝 卜卦`);
      }
      if (predictedDestinyGain(run, effect.win) <= 0) {
        return {
          text: `天命已满，卜卦无益 · 花 ${cost} 通宝`,
          tone: 'risky',
          disabled: true,
          reason: '天命已满',
        };
      }
      const winGain = predictedDestinyGain(run, effect.win);
      const loseText = hasBuci(run, 'hex_shan_shui_meng')
        ? '败则无损（山水蒙可挡）'
        : `败则天命 ${effect.lose}`;
      return {
        text: `花 ${cost} 通宝 · ${pct}% 天命 +${winGain}，${loseText}`,
        tone: 'risky',
      };
    }

    case 'buy_buci': {
      const cost = previewEventCost(run, effect.cost);
      if (run.tongbao < cost) {
        return unaffordableHint(cost, `花 ${cost} 通宝 得随机卜辞`);
      }
      if (!hasRoomForRandomBuci(run)) return buciFullHint(run);
      return { text: `花 ${cost} 通宝 · 获得随机卜辞`, tone: 'good' };
    }

    case 'tongbao_and_destiny': {
      const parts: string[] = [];
      let tone: ChoiceHintTone = effect.tongbao > 0 ? 'good' : 'neutral';
      if (effect.tongbao > 0) {
        parts.push(`通宝 +${predictedTongbaoGain(run, effect.tongbao)}`);
      } else if (effect.tongbao < 0) {
        const loss = Math.min(-effect.tongbao, run.tongbao);
        parts.push(`通宝 -${loss}`);
      }
      if (effect.destiny > 0) {
        const gain = predictedDestinyGain(run, effect.destiny);
        if (gain > 0) parts.push(`天命 +${gain}`);
        else parts.push('天命已满（无收益）');
      } else if (effect.destiny < 0) {
        if (hasBuci(run, 'hex_shan_shui_meng')) {
          parts.push('天命无损（山水蒙可挡）');
        } else {
          const loss = predictedDestinyLoss(run, effect.destiny);
          if (loss > 0) {
            parts.push(`天命 -${loss}`);
            tone = 'risky';
          } else {
            parts.push('天命已尽（无可再损）');
          }
        }
      }
      return { text: parts.join(' · '), tone };
    }

    case 'buci': {
      if (!hasRoomForRandomBuci(run)) return buciFullHint(run);
      return { text: '获得随机卜辞', tone: 'good' };
    }

    case 'battle':
      return { text: '进入战斗', tone: 'risky' };

    case 'battle_with_reward':
      return {
        text: `进入战斗 · 胜后通宝 +${predictedTongbaoGain(run, effect.reward)}`,
        tone: 'risky',
      };

    case 'recruit': {
      if (run.roster.length >= ROSTER_MAX) {
        return {
          text: `队伍已满（${run.roster.length}/${ROSTER_MAX}）· 无法招募`,
          tone: 'neutral',
          disabled: true,
          reason: '队伍已满',
        };
      }
      const unrecruited = PLAYER_CHARACTER_LIST.filter((c) => !run.roster.includes(c.id));
      const discountLabel = Math.round(effect.discount * 10); // 0.8 → 8 折
      // 只按正价角色估算起价（负价格的特殊角色不计入）
      const prices = unrecruited
        .map((c) => Math.ceil(characterPrice(c.id) * effect.discount))
        .filter((price) => price > 0);
      if (prices.length === 0) {
        return { text: '已无可招募人杰', tone: 'neutral', disabled: true, reason: '已无可招募人杰' };
      }
      const minPrice = Math.min(...prices);
      if (run.tongbao < minPrice) {
        return unaffordableHint(minPrice, `${discountLabel} 折招募随机人杰`);
      }
      return { text: `${discountLabel} 折招募随机人杰（${minPrice} 通宝起）`, tone: 'good' };
    }

    case 'recruit_character': {
      const name = PLAYER_CHARACTER_LIST.find((c) => c.id === effect.characterId)?.name ?? effect.characterId;
      if (run.roster.includes(effect.characterId)) {
        return { text: '已在队伍中 · 无变化', tone: 'neutral', disabled: true, reason: '已在队伍中' };
      }
      if (run.roster.length >= ROSTER_MAX) {
        return { text: '队伍已满 · 改为通宝 +50', tone: 'good' };
      }
      return { text: `获得人杰 · ${name}`, tone: 'good' };
    }

    case 'trade': {
      const cost = previewEventCost(run, effect.tongbaoCost);
      if (run.tongbao < cost) {
        return unaffordableHint(cost, `花 ${cost} 通宝 换天命`);
      }
      const gain = predictedDestinyGain(run, effect.destinyGain);
      if (gain <= 0) {
        return {
          text: `天命已满，收益为 0 · 花 ${cost} 通宝`,
          tone: 'neutral',
          disabled: true,
          reason: '天命已满',
        };
      }
      return { text: `花 ${cost} 通宝 · 天命 +${gain}`, tone: 'good' };
    }

    case 'gamble': {
      const cost = previewEventCost(run, effect.tongbaoCost);
      const pct = Math.round(effect.winChance * 100);
      if (run.tongbao < cost) {
        return unaffordableHint(cost, `花 ${cost} 通宝 押注`);
      }
      const win = predictedTongbaoGain(run, effect.winAmount);
      return { text: `花 ${cost} 通宝 · ${pct}% 赢通宝 +${win} · 败则损失 ${cost}`, tone: 'risky' };
    }

    case 'vitality_max_up': {
      const amount = previewVitalityMaxGain(run, effect);
      return {
        text: `气数上限 +${amount}${amount > effect.amount ? '（人杰加成）' : ''}`,
        tone: 'good',
      };
    }

    case 'conditional': {
      if (evalCondition(run, effect.if)) return describeEffectHint(run, effect.then);
      if (effect.elseText !== undefined) {
        return { text: '时机未到 · 此刻无所得', tone: 'neutral' };
      }
      return describeEffectHint(run, effect.else);
    }
  }
}

/** 实际收益 chip 的语义色调：上涨金色（good）、下降红色（bad）、战斗警示（battle） */
export function deltaTone(delta: EventDelta): DeltaTone {
  if (delta.kind === 'battle') return 'battle';
  if (delta.amount !== undefined && delta.amount < 0) return 'bad';
  if (delta.amount !== undefined && delta.amount > 0) return 'good';
  return 'neutral';
}
