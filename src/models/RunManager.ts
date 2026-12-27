import type { MapNode, NodeType, RunState, BuCiCard } from './RunState';
import { createNewRun, applyVictory, tongbaoReward, calcDestinyLoss, ROSTER_MAX } from './RunState';
import type { PlayerCharacterId } from './Character';
import { ENEMY_CHARACTERS, PLAYER_CHARACTERS } from './Character';
import type { GameModeId } from './GameModes';
import { getGameMode } from './GameModes';
import { createRng } from '../engine/MapGenerator';
import {
  adjustBattleReward,
  triggerDestinyUpOnBattleWin,
  triggerWinHealIfLow,
  triggerDropCardOnWin,
  triggerSealOnWin,
  triggerPoolScoreUpOnWin,
  mitigateDefeat,
  triggerRecruitDiscountAfterDefeat,
  triggerSaveFromZero,
} from '../engine/BuciEffects';

/**
 * 旧版卜辞牌迁移（§16.8）：
 * - 旧格式卡（8 天宫，无 `rarity`/`usage` 字段）**全量作废重置为空栏**；
 *   判别：栏内任一卡缺 `rarity` 即视为升级前存档，整体丢弃。
 * - 新格式卡（含 `rarity`）仅做结构校验保留。
 */
function migrateBuciCards(buciCards: unknown): BuCiCard[] {
  if (!Array.isArray(buciCards)) return [];
  const anyLegacy = buciCards.some((c) =>
    !!c && typeof c === 'object' && typeof (c as BuCiCard).rarity !== 'string');
  if (anyLegacy) return [];
  return buciCards.filter((c): c is BuCiCard =>
    !!c && typeof c === 'object'
    && typeof (c as BuCiCard).count === 'number'
    && typeof (c as BuCiCard).effect === 'object'
    && (c as BuCiCard).effect !== null,
  );
}

const SAVE_KEY = 'uth_run_save';
const SAVE_VERSION = 1;

const VALID_NODE_TYPES = new Set(['normal', 'elite', 'boss', 'shop', 'event', 'rest']);
const BATTLE_NODE_TYPES = new Set(['normal', 'elite', 'boss']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidNode(value: unknown, expectedFloor: number, seenIds: Set<string>): boolean {
  if (!isRecord(value)) return false;
  const { id, floor, index, type, enemyId, cleared } = value;
  if (typeof id !== 'string' || id.length === 0 || seenIds.has(id)) return false;
  if (!isFiniteNumber(floor) || floor !== expectedFloor) return false;
  if (!isFiniteNumber(index) || !Number.isInteger(index) || index < 0) return false;
  if (typeof type !== 'string' || !VALID_NODE_TYPES.has(type)) return false;
  if (typeof cleared !== 'boolean') return false;
  if (enemyId !== undefined && (typeof enemyId !== 'string' || !(enemyId in ENEMY_CHARACTERS))) return false;
  if (BATTLE_NODE_TYPES.has(type) && typeof enemyId !== 'string') return false;
  seenIds.add(id);
  return true;
}

/**
 * 存档结构校验：在迁移/赋值之前拦截 `run:{}`、`layers:{}`、坏节点、未知阵容等坏档，
 * 避免进入 MapScene 后因 `run.layers.length` 等抛错而黑屏且坏档残留。
 */
export function isValidSaveRun(value: unknown): value is RunState {
  if (!isRecord(value)) return false;
  const {
    floor, destiny, destinyMax, tongbao, cycle,
    bossKills, battlesWon, roster, cardPool, buciCards, layers,
  } = value;
  if (!isFiniteNumber(floor) || !Number.isInteger(floor) || floor < 1) return false;
  if (!isFiniteNumber(destiny) || destiny < 0) return false;
  if (!isFiniteNumber(destinyMax) || destinyMax < 1 || destiny > destinyMax) return false;
  if (!isFiniteNumber(tongbao) || tongbao < 0) return false;
  // cycle / mode 交给后面的迁移逻辑归一化（旧存档可能为 0 或未知字符串）
  void cycle;
  if (!isFiniteNumber(bossKills) || !Number.isInteger(bossKills) || bossKills < 0) return false;
  if (!isFiniteNumber(battlesWon) || !Number.isInteger(battlesWon) || battlesWon < 0) return false;
  if (!Array.isArray(roster) || roster.length < 1 || roster.length > ROSTER_MAX) return false;
  if (!roster.every((id) => typeof id === 'string' && id in PLAYER_CHARACTERS)) return false;
  if (cardPool !== undefined && !Array.isArray(cardPool)) return false;
  if (Array.isArray(cardPool) && cardPool.some((c) => !isRecord(c) || typeof c.uid !== 'string' || !isFiniteNumber(c.rank))) return false;
  if (buciCards !== undefined && !Array.isArray(buciCards)) return false;
  if (!Array.isArray(layers) || layers.length === 0) return false;
  const seenIds = new Set<string>();
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    // 章节地图的全局楼层号不一定从 1 开始（无尽第 2 轮从 10 开始），但同层节点 floor 相同且连续递增
    if (!Array.isArray(layer) || layer.length === 0) return false;
    const firstFloor = isRecord(layer[0]) ? layer[0].floor : undefined;
    if (!isFiniteNumber(firstFloor)) return false;
    if (i > 0 && firstFloor !== (isRecord(layers[i - 1]?.[0]) ? (layers[i - 1]![0] as Record<string, unknown>).floor as number : NaN) + 1) return false;
    for (const node of layer) {
      if (!isValidNode(node, firstFloor, seenIds)) return false;
    }
  }
  return true;
}

interface SaveData {
  version: number;
  run: RunState;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage 不可用（隐私模式抛异常 / 非浏览器环境）时的内存降级实现 */
const memoryBacking = new Map<string, string>();
const memoryStorage: StorageLike = {
  getItem: (key) => memoryBacking.get(key) ?? null,
  setItem: (key, value) => void memoryBacking.set(key, value),
  removeItem: (key) => void memoryBacking.delete(key),
};

function getStorage(): StorageLike {
  try {
    if (typeof localStorage !== 'undefined') {
      // 探测一次以触发隐私模式下的 SecurityError
      localStorage.getItem(SAVE_KEY);
      return localStorage;
    }
  } catch {
    // fall through
  }
  return memoryStorage;
}

let currentRun: RunState | null = null;

/**
 * 最近一次节点通过结算的利息（仅用于场景切换后的动画提示，不持久化）。
 * 消费后归零，避免同一利息被多次展示。
 */
let pendingInterest = 0;

/** 最近一次战斗结算的卦象提示文本（战斗结束浮层展示，消费后清零） */
let pendingBuciNotes: string[] = [];

/** 最近一次战斗胜利的实际通宝奖励（已含卦象修正，不含利息；失败为 0） */
let pendingBattleReward = 0;

/** 最近一次战斗失败的实际天命扣减（已含卦象修正链；胜利为 0） */
let pendingDestinyLoss = 0;

/** 读取并清零待展示的利息 */
export function consumePendingInterest(): number {
  const v = pendingInterest;
  pendingInterest = 0;
  return v;
}

/** 读取并清零待展示的卦象提示文本 */
export function consumeBuciNotes(): string[] {
  const v = pendingBuciNotes;
  pendingBuciNotes = [];
  return v;
}

/** 读取并清零最近战斗胜利的实际通宝奖励（已含卦象修正，不含利息） */
export function consumeLastBattleReward(): number {
  const v = pendingBattleReward;
  pendingBattleReward = 0;
  return v;
}

/** 读取并清零最近战斗失败的实际天命扣减（已含卦象修正链） */
export function consumeLastDestinyLoss(): number {
  const v = pendingDestinyLoss;
  pendingDestinyLoss = 0;
  return v;
}

/**
 * 开启新一局（可选种子，相同种子生成相同地图与初始角色）。
 * `initialCharacter` 为开局三选一确定的初始角色；缺省时随机抽取（原行为）。
 * `mode` 为征途模式；缺省 'standard'（旧调用保持标准局）。
 */
export function startNewRun(
  seed?: number,
  initialCharacter?: PlayerCharacterId,
  mode: GameModeId = 'standard',
): RunState {
  currentRun = createNewRun(createRng(seed ?? Date.now()), initialCharacter, mode);
  pendingInterest = 0;
  pendingBuciNotes = [];
  pendingBattleReward = 0;
  pendingDestinyLoss = 0;
  return currentRun;
}

export function getRun(): RunState | null {
  return currentRun;
}

export function setRun(run: RunState): void {
  currentRun = run;
}

export function hasSave(): boolean {
  try {
    return getStorage().getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

/** 将当前对局写入存档 */
export function save(): void {
  if (!currentRun) {
    return;
  }
  try {
    const data: SaveData = { version: SAVE_VERSION, run: currentRun };
    getStorage().setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // 存储不可用时静默失败，保持内存态
  }
}

/** 读取存档；解析失败或版本不符时清除存档并返回 false */
export function load(): boolean {
  let raw: string | null;
  try {
    raw = getStorage().getItem(SAVE_KEY);
  } catch {
    return false;
  }
  if (raw === null) {
    return false;
  }
  try {
    const data = JSON.parse(raw) as SaveData;
    if (data.version !== SAVE_VERSION || !data.run) {
      throw new Error('存档版本不符');
    }
    if (!isValidSaveRun(data.run)) {
      throw new Error('存档结构损坏');
    }
    // 兼容旧存档：补充后加入的字段默认值；卜辞栏迁移（旧结构整体作废）
    // 模式/轮次：模式功能上线前的旧存档没有 mode/cycle，按标准局第 1 轮迁移；
    // 未知 mode 回退 standard（getGameMode 内部兜底）。
    const legacyMode = (data.run as { mode?: unknown }).mode;
    data.run.mode = getGameMode(legacyMode as GameModeId | undefined).id;
    const legacyCycle = (data.run as { cycle?: unknown }).cycle;
    data.run.cycle = typeof legacyCycle === 'number' && Number.isFinite(legacyCycle) && legacyCycle >= 1
      ? Math.floor(legacyCycle)
      : 1;
    data.run.cardPool ??= [];
    data.run.buciCards = migrateBuciCards(data.run.buciCards);
    data.run.characterMarkers ??= {};
    data.run.characterSkillFlags ??= {};
    data.run.scoreBoosts ??= {};
    data.run.permanentSuitBans ??= [];
    data.run.vitalityMaxBoost ??= 0;
    data.run.eventsTriggered ??= [];
    data.run.pendingEventBattleReward ??= 0;
    data.run.buciMods ??= {};
    currentRun = data.run;
    return true;
  } catch {
    clearSave();
    currentRun = null;
    return false;
  }
}

/** 战斗结果写回入参 */
export interface BattleResultInput {
  nodeId: string;
  victory: boolean;
  /** 战败时敌方剩余气数百分比（0-100）；缺省按 100 计 */
  enemyVitalityPercent?: number;
  /** 胜利时确定的通宝奖励；缺省时内部按节点类型掷取 */
  reward?: number;
}

function findNode(run: RunState, nodeId: string): MapNode | null {
  for (const layer of run.layers) {
    for (const node of layer) {
      if (node.id === nodeId) return node;
    }
  }
  return null;
}

/**
 * 节点通过结算（商店离开、事件完成等）：推进层数、加通宝、结利息，
 * 并记录本次利息供返回地图后的动画提示。节点已清除时返回 null。
 */
export function settleNodeClear(node: MapNode, rewardOverride?: number): { reward: number; interest: number } | null {
  const run = currentRun;
  if (!run || node.cleared) return null;
  const settlement = applyVictory(run, node, Math.random, rewardOverride);
  pendingInterest = settlement.interest;
  return settlement;
}

/**
 * 战斗结束后将结果写回当前对局并落盘。
 * 胜利：清节点、推进层数、加通宝（事件节点按 normal 区间）、结利息、计数；
 * 失败：按敌方剩余气数扣天命（Boss 翻倍）。
 * 无对局或找不到节点时返回 null。
 */
export function applyBattleResult(result: BattleResultInput): RunState | null {
  const run = currentRun;
  if (!run) return null;
  const node = findNode(run, result.nodeId);
  if (!node) return null;

  if (result.victory) {
    const rewardType: NodeType = node.type === 'event' ? 'normal' : node.type;
    const baseReward = result.reward ?? tongbaoReward(rewardType, Math.random);
    // 卦象奖励修正（雷地豫 ×2 / 雷山小过 +5 / 泽风大过惩罚等），仅战斗节点
    const isBattleNode = node.type === 'normal' || node.type === 'elite' || node.type === 'boss';
    const adj = isBattleNode ? adjustBattleReward(run, node.type, baseReward) : null;
    const reward = adj ? adj.reward : baseReward;
    const settlement = applyVictory(run, node, Math.random, reward);
    pendingInterest = settlement.interest;
    pendingBattleReward = reward;
    pendingDestinyLoss = 0;
    const notes = [...(adj?.notes ?? [])];
    if (isBattleNode) {
      // 战斗节点胜利卦象（一次性，触发即消耗）
      const triggers = [
        triggerDestinyUpOnBattleWin(run, node.type), // 天火同人
        triggerWinHealIfLow(run), // 泽水困
        triggerDropCardOnWin(run), // 火天大有
        triggerSealOnWin(run), // 火风鼎
        triggerPoolScoreUpOnWin(run), // 风泽中孚
      ];
      for (const t of triggers) if (t) notes.push(t);
    }
    pendingBuciNotes = notes;
  } else {
    // 战败不结算利息；清空此前悬挂的提示，避免错位显示
    pendingInterest = 0;
    pendingBattleReward = 0;
    const rawLoss = calcDestinyLoss(result.enemyVitalityPercent ?? 100, node.type === 'boss');
    // 卦象扣减修正链：山雷颐（首败免扣）→ 天水讼（抵挡）→ 火水未济（改扣上限）→ 山风蛊（减半）→ 护盾吸收
    const { loss, notes } = mitigateDefeat(run, rawLoss);
    run.destiny = Math.max(0, run.destiny - loss);
    pendingDestinyLoss = loss;
    const notes2 = [...notes];
    // 天泽履：天命被扣到 ≤0 时回 1，避免游戏失败（覆盖战斗失败主要归零路径）
    if (triggerSaveFromZero(run)) notes2.push('【天泽履】天命归零之际回天有术（天命 → 1）');
    // 地火明夷：战败后下次招募费用折扣
    const recruitNote = triggerRecruitDiscountAfterDefeat(run);
    if (recruitNote) notes2.push(recruitNote);
    pendingBuciNotes = notes2;
  }

  save();
  return run;
}

/** 清除当前对局与存档 */
export function clear(): void {
  currentRun = null;
  clearSave();
}

function clearSave(): void {
  try {
    getStorage().removeItem(SAVE_KEY);
  } catch {
    // 存储不可用时忽略
  }
}
