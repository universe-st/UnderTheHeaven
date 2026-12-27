/**
 * 曲面屏 / 刘海屏安全边距。
 *
 * 画布是固定 2400×1080 并通过 FIT 缩放；手机横向握持时，圆角与挖孔会吃掉屏幕
 * 左右两端的物理像素。这里给出两级保护：
 * 1. 画布内的固定安全边（基准值，任何设备都生效）；
 * 2. 读取 CSS env(safe-area-inset-*)（viewport-fit=cover 已开启），按画布缩放
 *    换算后取较大值，供场景定位贴边 HUD 使用。
 */

export const SAFE_EDGE_X_BASE = 64;
export const SAFE_EDGE_Y_BASE = 36;

export interface SafeInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

let cachedInsets: SafeInsets | null = null;
let cachedViewport = '';

/** 纯函数：把 CSS 像素的安全区换算为画布像素（考虑 FIT 缩放与留白） */
export function computeSafeInsets(
  envInset: { left: number; right: number; top: number; bottom: number },
  viewportW: number,
  viewportH: number,
  canvasW: number = 2400,
  canvasH: number = 1080,
  baseX: number = SAFE_EDGE_X_BASE,
  baseY: number = SAFE_EDGE_Y_BASE,
): SafeInsets {
  const vw = viewportW > 0 ? viewportW : canvasW;
  const vh = viewportH > 0 ? viewportH : canvasH;
  // FIT 模式：整张画布完整显示，缩放取较小边；安全区换算时再乘 1.35 预留圆角弧面
  const scale = Math.min(vw / canvasW, vh / canvasH);
  const toCanvas = (cssPx: number) => (scale > 0 ? (cssPx / scale) * 1.35 : 0);
  const clampSide = (v: number) => Math.min(Math.max(v, 0), canvasW * 0.12);
  const clampY = (v: number) => Math.min(Math.max(v, 0), canvasH * 0.12);
  return {
    left: clampSide(Math.max(baseX, toCanvas(envInset.left))),
    right: clampSide(Math.max(baseX, toCanvas(envInset.right))),
    top: clampY(Math.max(baseY, toCanvas(envInset.top))),
    bottom: clampY(Math.max(baseY, toCanvas(envInset.bottom))),
  };
}

/** 读取当前设备的 CSS env(safe-area-inset-*)（浏览器不可用时返回 0） */
export function readCssSafeInsets(): { left: number; right: number; top: number; bottom: number } {
  if (typeof document === 'undefined' || !document.body) {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
  const probe = document.createElement('div');
  probe.style.cssText = [
    'position:fixed', 'visibility:hidden', 'pointer-events:none', 'z-index:-1',
    'top:0', 'left:0',
    'padding-top:env(safe-area-inset-top, 0px)',
    'padding-right:env(safe-area-inset-right, 0px)',
    'padding-bottom:env(safe-area-inset-bottom, 0px)',
    'padding-left:env(safe-area-inset-left, 0px)',
  ].join(';');
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const read = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const inset = {
    top: read(cs.paddingTop),
    right: read(cs.paddingRight),
    bottom: read(cs.paddingBottom),
    left: read(cs.paddingLeft),
  };
  probe.remove();
  return inset;
}

/** 获取当前视口下的画布安全边距（带缓存，窗口尺寸变化时重算） */
export function getSafeInsets(): SafeInsets {
  if (typeof window === 'undefined') {
    return { left: SAFE_EDGE_X_BASE, right: SAFE_EDGE_X_BASE, top: SAFE_EDGE_Y_BASE, bottom: SAFE_EDGE_Y_BASE };
  }
  const key = `${window.innerWidth}x${window.innerHeight}`;
  if (cachedInsets && cachedViewport === key) return cachedInsets;
  cachedViewport = key;
  cachedInsets = computeSafeInsets(readCssSafeInsets(), window.innerWidth, window.innerHeight);
  return cachedInsets;
}

/** 清理缓存（测试/屏幕旋转时调用） */
export function resetSafeInsetsCache(): void {
  cachedInsets = null;
  cachedViewport = '';
}
