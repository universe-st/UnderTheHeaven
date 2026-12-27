/**
 * 征途模式（游戏模式）配置。
 *
 * - 快速局（quick）：9 层 1 个 Boss，容错更高（初始天命 60/100、战斗气数 +100、敌人气数 ×0.9）。
 * - 标准局（standard）：36 层 4 个 Boss，沿用原设计（初始天命 40/80、敌人气数 ×1）。
 * - 无尽模式（endless）：每 9 层一轮、每轮结尾 Boss，击败后自动进入下一轮；
 *   敌人气数每轮 ×(1 + 0.15 × (cycle - 1)) 递增，永不“通关”，只在天命归零时结算。
 *
 * 本文件是纯数据 + 纯函数，不依赖 Phaser / RunState / MapGenerator（避免循环依赖）。
 */

export type GameModeId = 'quick' | 'standard' | 'endless';

export interface GameModeConfig {
  id: GameModeId;
  name: string;
  subtitle: string;
  description: string;
  /** 每章层数（固定 9 层一章，每章末尾一个 Boss） */
  chapterFloors: number;
  /** 首轮地图总层数：quick 9 / standard 36 / endless 9（每轮 9 层） */
  initialFloors: number;
  /** 每多少层一个 Boss（固定 9） */
  bossEvery: number;
  /** 开局天命（当前值） */
  initialDestiny: number;
  /** 开局天命上限 */
  initialDestinyMax: number;
  /** 玩家战斗气数加成（叠加在 PLAYER_VITALITY=500 之上，事件加成另计） */
  playerVitalityBonus: number;
  /** 敌人气数基础倍率 */
  enemyVitalityScale: number;
  /** 无尽模式每过一轮敌人气数的额外倍率（0 表示不递增） */
  enemyScalePerCycle: number;
  /** 是否无尽模式（永不“通关”，只在天命归零时结算） */
  endless: boolean;
  /** 难度星标（1-3，用于 UI） */
  difficulty: number;
}

/** 有序模式列表（UI 按此顺序展示：快速局 → 标准局 → 无尽模式） */
export const GAME_MODES: readonly GameModeConfig[] = [
  {
    id: 'quick',
    name: '快速局',
    subtitle: '九层轻旅 · 一鼓作气',
    description: '九层定胜负：初始天命更高、战斗气数更足，适合快速体验。',
    chapterFloors: 9,
    initialFloors: 9,
    bossEvery: 9,
    initialDestiny: 60,
    initialDestinyMax: 100,
    playerVitalityBonus: 100,
    enemyVitalityScale: 0.9,
    enemyScalePerCycle: 0,
    endless: false,
    difficulty: 1,
  },
  {
    id: 'standard',
    name: '标准局',
    subtitle: '四章征途 · 稳扎稳打',
    description: '三十六层、四章四 Boss 的经典征途，资源与风险均衡。',
    chapterFloors: 9,
    initialFloors: 36,
    bossEvery: 9,
    initialDestiny: 40,
    initialDestinyMax: 80,
    playerVitalityBonus: 0,
    enemyVitalityScale: 1,
    enemyScalePerCycle: 0,
    endless: false,
    difficulty: 2,
  },
  {
    id: 'endless',
    name: '无尽模式',
    subtitle: '轮回不息 · 越战越强',
    description: '每九层一轮，击败 Boss 自动进入下一轮；敌人逐轮增强。',
    chapterFloors: 9,
    initialFloors: 9,
    bossEvery: 9,
    initialDestiny: 40,
    initialDestinyMax: 80,
    playerVitalityBonus: 0,
    enemyVitalityScale: 1,
    enemyScalePerCycle: 0.15,
    endless: true,
    difficulty: 3,
  },
];

/** 默认模式（无模式信息的旧调用 / 旧存档按标准局处理） */
export const DEFAULT_GAME_MODE_ID: GameModeId = 'standard';

/** 按 id 取模式配置；未知 / 缺省 id 回退标准局 */
export function getGameMode(id: GameModeId | string | null | undefined): GameModeConfig {
  const found = GAME_MODES.find((m) => m.id === id);
  return found ?? GAME_MODES.find((m) => m.id === DEFAULT_GAME_MODE_ID)!;
}

/** 默认模式配置（标准局） */
export function defaultGameMode(): GameModeConfig {
  return getGameMode(DEFAULT_GAME_MODE_ID);
}

/** 模式总层数：quick 9 / standard 36 / endless null（无限） */
export function modeTotalFloors(mode: GameModeConfig | GameModeId): number | null {
  const cfg = typeof mode === 'string' ? getGameMode(mode) : mode;
  return cfg.endless ? null : cfg.initialFloors;
}

/** Boss 池阶段数（每 36 层 / 4 个 Boss 轮回一次：phase0..3） */
export const BOSS_POOL_PHASE_COUNT = 4;

/**
 * 第 floor 层 Boss 所属的 Boss 池阶段（0-3，每 9 层一章、每 4 章一轮回）。
 * 例：9→0、18→1、27→2、36→3、45→0。非 Boss 层也按所在章节计算。
 */
export function bossPoolPhaseForFloor(floor: number): number {
  const safeFloor = Math.max(1, Math.floor(floor));
  const chapter = Math.floor((safeFloor - 1) / 9);
  return ((chapter % BOSS_POOL_PHASE_COUNT) + BOSS_POOL_PHASE_COUNT) % BOSS_POOL_PHASE_COUNT;
}

/** 第 floor 层 Boss 之后的下一个 Boss 池阶段（循环 0→1→2→3→0） */
export function nextBossPoolPhase(floor: number): number {
  return (bossPoolPhaseForFloor(floor) + 1) % BOSS_POOL_PHASE_COUNT;
}
