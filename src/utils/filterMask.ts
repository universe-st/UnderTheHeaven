import type Phaser from 'phaser';

/**
 * 安全地为容器添加过滤器遮罩。
 *
 * Phaser 4 的 filters / internal.addMask 依赖 WebGL 渲染管线；在 Canvas 渲染器
 * （无 WebGL、--disable-gpu 或老 WebView）下 `container.filters` 可能不存在，
 * 直接 `container.filters!.internal.addMask()` 会抛错并打断场景创建。
 *
 * 调用方应先 `container.enableFilters()`，再用本函数：
 * - 支持时返回带 autoUpdate=false 的 Mask 过滤器；
 * - 不支持或抛错时返回 null，调用方按“无裁剪”降级继续运行（不得裸用 `!`）。
 */
export function addFilterMaskIfSupported(
  container: Phaser.GameObjects.Container,
  maskShape: Phaser.GameObjects.Graphics,
): Phaser.Filters.Mask | null {
  const internal = container.filters?.internal;
  if (!internal || typeof internal.addMask !== 'function') return null;
  try {
    const maskFilter = internal.addMask(maskShape);
    maskFilter.autoUpdate = false;
    return maskFilter;
  } catch {
    return null;
  }
}
