import Phaser from 'phaser';
import { gameConfig } from './config';
import { initScreenManager } from './utils/ScreenManager';

// 初始化屏幕管理器（手机浏览器全屏 + 横屏锁定）
initScreenManager();

const game = new Phaser.Game(gameConfig);

// 仅开发模式暴露实例，供本地 QA 脚本（CDP 截图/场景跳转）与调试使用
const isDev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV ?? false;
if (isDev) {
  (window as unknown as { __UTH_GAME__?: Phaser.Game }).__UTH_GAME__ = game;
}
