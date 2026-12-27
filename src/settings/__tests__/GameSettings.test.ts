import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GAME_SETTINGS,
  applyAnimationSpeed,
  realMsToSceneMs,
  getAnimationSpeed,
  loadGameSettings,
  nextAnimationSpeed,
  saveGameSettings,
  setAnimationSpeed,
} from '../GameSettings';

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

describe('GameSettings', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorage());
  });

  it('未保存时返回默认值（动画速度 1.5×）', () => {
    expect(DEFAULT_GAME_SETTINGS.animationSpeed).toBe(1.5);
    expect(loadGameSettings()).toEqual({ animationSpeed: 1.5 });
    expect(getAnimationSpeed()).toBe(1.5);
  });

  it('保存后按原值读回，非法档位回退默认值', () => {
    setAnimationSpeed(2);
    expect(getAnimationSpeed()).toBe(2);
    localStorage.setItem('uth_game_settings', JSON.stringify({ animationSpeed: 99 }));
    expect(getAnimationSpeed()).toBe(1.5);
    localStorage.setItem('uth_game_settings', '{broken json');
    expect(getAnimationSpeed()).toBe(1.5);
  });

  it('saveGameSettings 会清洗非法值', () => {
    saveGameSettings({ animationSpeed: 3 });
    expect(JSON.parse(localStorage.getItem('uth_game_settings')!).animationSpeed).toBe(3);
  });

  it('nextAnimationSpeed 在四个档位间循环', () => {
    expect(nextAnimationSpeed(1)).toBe(1.5);
    expect(nextAnimationSpeed(1.5)).toBe(2);
    expect(nextAnimationSpeed(2)).toBe(3);
    expect(nextAnimationSpeed(3)).toBe(1);
  });

  it('realMsToSceneMs 按倍率换算，使真实停留时长保持恒定', () => {
    // 场景 timeScale=1.5 时，场景内 750ms 的真实时长约 500ms
    expect(realMsToSceneMs(500, 1.5)).toBe(750);
    expect(realMsToSceneMs(500, 2)).toBe(1000);
    expect(realMsToSceneMs(500, 1)).toBe(500);
    expect(realMsToSceneMs(0, 3)).toBe(0);
    expect(realMsToSceneMs(1, 3)).toBe(3);
  });

  it('applyAnimationSpeed 同步设置 tweens 与 time 的 timeScale', () => {
    setAnimationSpeed(2);
    const scene = { tweens: { timeScale: 1 }, time: { timeScale: 1 } };
    expect(applyAnimationSpeed(scene)).toBe(2);
    expect(scene.tweens.timeScale).toBe(2);
    expect(scene.time.timeScale).toBe(2);
  });
});
