import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TUTORIAL_PROGRESS,
  TUTORIAL_VERSION,
  loadTutorialProgress,
  markTutorialSeen,
  resetTutorialProgress,
  saveTutorialPage,
  shouldAutoShowTutorial,
} from '../TutorialProgress';

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

describe('TutorialProgress', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorage());
  });

  it('新玩家默认未看过教程', () => {
    expect(loadTutorialProgress()).toEqual(DEFAULT_TUTORIAL_PROGRESS);
    expect(shouldAutoShowTutorial()).toBe(true);
  });

  it('标记已看后不再自动展示，并保留页码', () => {
    saveTutorialPage(3);
    markTutorialSeen();
    const p = loadTutorialProgress();
    expect(p.seen).toBe(true);
    expect(p.lastPage).toBe(3);
    expect(shouldAutoShowTutorial()).toBe(false);
  });

  it('旧版本进度视为未看，损坏数据安全回退', () => {
    localStorage.setItem('uth_tutorial_v1', JSON.stringify({ seen: true, lastPage: 2, version: TUTORIAL_VERSION - 1 }));
    expect(shouldAutoShowTutorial()).toBe(true);
    localStorage.setItem('uth_tutorial_v1', 'not-json');
    expect(loadTutorialProgress()).toEqual(DEFAULT_TUTORIAL_PROGRESS);
  });

  it('resetTutorialProgress 重置为未看', () => {
    markTutorialSeen();
    resetTutorialProgress();
    expect(shouldAutoShowTutorial()).toBe(true);
  });
});
