/**
 * 新手教程进度（localStorage，键 uth_tutorial_v1）。
 * - 首次进入新局时自动展示；
 * - 完成后写入 seen=true；
 * - 主菜单「玩法说明」可随时重看，不受 seen 影响。
 */

const STORAGE_KEY = 'uth_tutorial_v1';

export interface TutorialProgressData {
  seen: boolean;
  /** 最近一次浏览到的页码（便于重看时续读） */
  lastPage: number;
  /** 版本号：教程内容大改时可提升，让老玩家重新看到一次 */
  version: number;
}

export const TUTORIAL_VERSION = 1;

export const DEFAULT_TUTORIAL_PROGRESS: TutorialProgressData = {
  seen: false,
  lastPage: 0,
  version: TUTORIAL_VERSION,
};

function readStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.getItem(STORAGE_KEY);
      return localStorage;
    }
  } catch {
    // 存储不可用
  }
  return null;
}

export function loadTutorialProgress(): TutorialProgressData {
  try {
    const raw = readStorage()?.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TutorialProgressData>;
      if (parsed.version === TUTORIAL_VERSION) {
        return {
          seen: parsed.seen === true,
          lastPage: typeof parsed.lastPage === 'number' && parsed.lastPage >= 0 ? Math.floor(parsed.lastPage) : 0,
          version: TUTORIAL_VERSION,
        };
      }
    }
  } catch {
    // 损坏数据回退默认
  }
  return { ...DEFAULT_TUTORIAL_PROGRESS };
}

function persist(data: TutorialProgressData): void {
  try {
    readStorage()?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // 存储不可用时静默
  }
}

/** 是否仍应自动展示新手教程（未看过或教程版本升级） */
export function shouldAutoShowTutorial(): boolean {
  return !loadTutorialProgress().seen;
}

export function markTutorialSeen(): void {
  persist({ ...loadTutorialProgress(), seen: true });
}

export function saveTutorialPage(page: number): void {
  persist({ ...loadTutorialProgress(), lastPage: Math.max(0, Math.floor(page)) });
}

/** 调试/测试用：重置进度 */
export function resetTutorialProgress(): void {
  persist({ ...DEFAULT_TUTORIAL_PROGRESS });
}
