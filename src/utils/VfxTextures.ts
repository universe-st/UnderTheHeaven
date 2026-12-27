import Phaser from 'phaser';

/** 运行时生成的通用特效纹理键（与静态资源不冲突） */
export const VFX_TEX = {
  /** 柔和径向光晕（白色，使用时 tint 上色） */
  softGlow: 'uth_vfx_soft_glow',
  /** 细圆环（冲击波用，白色，使用时 tint 上色） */
  ring: 'uth_vfx_ring',
  /** 四角星火花（白色，使用时 tint 上色） */
  spark: 'uth_vfx_spark',
  /** 斜向刀光/速度线（白色，右侧为亮端；使用时旋转朝向运动方向并 tint 上色） */
  streak: 'uth_vfx_streak',
  /** 余烬/光点（白色小光球，用于火花尾迹、治疗光点） */
  ember: 'uth_vfx_ember',
  /** 棱角碎屑（白色三角碎片，用于爆点飞溅的碎屑） */
  shard: 'uth_vfx_shard',
  /** 全屏暗角（黑色径向渐隐，中心透明；不依赖 tint） */
  vignette: 'uth_vfx_vignette',
} as const;

/**
 * 幂等生成通用特效纹理：光晕、圆环、星形火花、速度线、余烬、碎屑、暗角。
 * 全部使用 Graphics.generateTexture 程序化绘制，WebGL / Canvas 渲染下均可用。
 */
export function ensureVfxTextures(scene: Phaser.Scene): void {
  const textures = scene.textures;

  if (!textures.exists(VFX_TEX.softGlow)) {
    const size = 128;
    const half = size / 2;
    const g = scene.make.graphics();
    const steps = 12;
    for (let i = steps; i >= 1; i--) {
      const t = i / steps;
      g.fillStyle(0xffffff, 0.16 * (1 - t) + 0.02);
      g.fillCircle(half, half, t * half);
    }
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(half, half, half * 0.18);
    g.generateTexture(VFX_TEX.softGlow, size, size);
    g.destroy();
  }

  if (!textures.exists(VFX_TEX.ring)) {
    const size = 128;
    const g = scene.make.graphics();
    g.lineStyle(7, 0xffffff, 1);
    g.strokeCircle(size / 2, size / 2, size / 2 - 6);
    g.lineStyle(2, 0xffffff, 0.6);
    g.strokeCircle(size / 2, size / 2, size / 2 - 13);
    g.generateTexture(VFX_TEX.ring, size, size);
    g.destroy();
  }

  if (!textures.exists(VFX_TEX.spark)) {
    const size = 32;
    const half = size / 2;
    const g = scene.make.graphics();
    const v = (px: number, py: number) => new Phaser.Math.Vector2(px, py);
    g.fillStyle(0xffffff, 1);
    g.fillPoints(
      [
        v(half, 0),
        v(half + 3, half - 3),
        v(size, half),
        v(half + 3, half + 3),
        v(half, size),
        v(half - 3, half + 3),
        v(0, half),
        v(half - 3, half - 3),
      ],
      true,
    );
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(half, half, 4);
    g.generateTexture(VFX_TEX.spark, size, size);
    g.destroy();
  }

  if (!textures.exists(VFX_TEX.streak)) {
    // 128×32 横向楔形速度线：左端（尾部）淡、右端（尖端）亮，叠加多层形成刀光渐变
    const w = 128;
    const h = 32;
    const cy = h / 2;
    const g = scene.make.graphics();
    for (let i = 0; i < 6; i++) {
      const tailX = 4 + i * 10;
      const halfWidth = 1.4 + i * 1.15;
      g.fillStyle(0xffffff, 0.1 + i * 0.15);
      g.fillTriangle(tailX, cy, w - 6, cy - halfWidth, w - 6, cy + halfWidth);
    }
    g.fillStyle(0xffffff, 0.4);
    g.fillCircle(w - 10, cy, 8);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(w - 10, cy, 4.5);
    g.generateTexture(VFX_TEX.streak, w, h);
    g.destroy();
  }

  if (!textures.exists(VFX_TEX.ember)) {
    // 32×32 余烬光球：外圈逐层衰减 + 明亮核心
    const size = 32;
    const half = size / 2;
    const g = scene.make.graphics();
    const steps = 8;
    for (let i = steps; i >= 1; i--) {
      const t = i / steps;
      g.fillStyle(0xffffff, 0.2 * (1 - t) + 0.03);
      g.fillCircle(half, half, t * (half - 1));
    }
    g.fillStyle(0xffffff, 1);
    g.fillCircle(half, half, 4.5);
    g.generateTexture(VFX_TEX.ember, size, size);
    g.destroy();
  }

  if (!textures.exists(VFX_TEX.shard)) {
    // 32×32 棱角碎屑：亮面 + 暗面三角拼接，带一点体积感
    const size = 32;
    const g = scene.make.graphics();
    g.fillStyle(0xffffff, 0.55);
    g.fillTriangle(5, 25, 15, 3, 27, 20);
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(5, 25, 15, 3, 19, 17);
    g.generateTexture(VFX_TEX.shard, size, size);
    g.destroy();
  }

  if (!textures.exists(VFX_TEX.vignette)) {
    // 256×256 黑色暗角：仅四周渐隐变暗，中心 36% 区域保持全透明
    const size = 256;
    const band = size * 0.19;
    const frames = 28;
    const step = band / frames;
    const g = scene.make.graphics();
    for (let i = 0; i < frames; i++) {
      const t = (i + 1) / frames;
      const inset = i * step;
      g.lineStyle(step + 0.6, 0x000000, 0.62 * t * t);
      g.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
    }
    g.generateTexture(VFX_TEX.vignette, size, size);
    g.destroy();
  }
}
