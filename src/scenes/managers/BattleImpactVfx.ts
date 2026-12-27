import Phaser from 'phaser';
import { DEPTH_DAMAGE, FONT_FAMILY } from '../../constants/Layout';
import { ensureVfxTextures, VFX_TEX } from '../../utils/VfxTextures';

export interface ImpactBurstOptions {
  /** 主色（火花/内环/柔光，数字 tint） */
  color?: number;
  /** 高光色（外环/部分火花） */
  accent?: number;
  /** 整体缩放（默认 1） */
  scale?: number;
  /** 大牌型：双层冲击环 + 外射速度线 + 更多火花 */
  big?: boolean;
  /** 覆盖火花数量（逐张牌轻量命中传 2-4） */
  sparkCount?: number;
  /** 是否生成冲击环（默认 true） */
  ring?: boolean;
  /** 是否生成中心柔光（默认 true） */
  glow?: boolean;
  /** 深度（默认 DEPTH_DAMAGE - 2，位于中央牌之上、伤害数字之下） */
  depth?: number;
}

export interface DamagePopOptions {
  color?: string;
  stroke?: string;
  glow?: string;
  big?: boolean;
  depth?: number;
}

export interface BannerOptions {
  accent?: number;
  color?: string;
  stroke?: string;
  /** 横幅中心 Y（默认画布底部上方 408px，避开中央牌与按钮） */
  y?: number;
  depth?: number;
}

export interface CardTrailOptions {
  color?: number;
  depth?: number;
  count?: number;
  /** 单个残影存活时长（scene ms，随动画速度缩放） */
  duration?: number;
}

export interface HealBurstOptions {
  color?: number;
  accent?: number;
  big?: boolean;
  depth?: number;
}

export interface VictimFlashOptions {
  color?: number;
  alpha?: number;
  duration?: number;
}

export interface GlowPulseOptions {
  color: number;
  fromScaleX: number;
  fromScaleY: number;
  toScaleX: number;
  toScaleY: number;
  duration: number;
  peakAlpha: number;
  depth: number;
}

/** 对象池上限：避免极端连击时无限缓存 Image */
const MAX_POOLED_IMAGES = 72;
const DEFAULT_FX_DEPTH = DEPTH_DAMAGE - 2;

type AnyTween = Phaser.Tweens.Tween | Phaser.Tweens.TweenChain;

/**
 * 战斗打击感纯视觉辅助（由 JuiceManager 组合调用，也可单独使用）。
 *
 * 性能约束：
 * - 纹理走 VfxTextures 的幂等运行时纹理，不重复创建；
 * - 高频小对象（火花/圆环/柔光/速度线/余烬）使用对象池：tween 完成后回收，池满或场景销毁时 destroy；
 * - 文本/横幅/全屏闪光等一次性对象在 tween 完成后 destroy；
 * - 所有 tween 与临时对象都被登记，`clearTransient()` 可一次性停止并清理（结算取消/场景切换）；
 * - 不注册任何逐帧 update 轮询，全部由 tween 的 onComplete 驱动。
 */
export class BattleImpactVfx {
  private scene: Phaser.Scene;
  private destroyed = false;

  private pool: Phaser.GameObjects.Image[] = [];
  private activeImages = new Set<Phaser.GameObjects.Image>();
  private activeObjects = new Set<Phaser.GameObjects.GameObject>();
  private activeTweens = new Set<AnyTween>();
  private pendingResolvers = new Set<() => void>();

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  // ────────────────────────────── 对象池 / 生命周期 ──────────────────────────────

  private acquireImage(key: string): Phaser.GameObjects.Image {
    const pooled = this.pool.pop();
    if (pooled?.scene) {
      pooled.setTexture(key);
      pooled.setActive(true).setVisible(true);
      pooled.clearTint();
      pooled.setBlendMode(Phaser.BlendModes.NORMAL);
      pooled.setAlpha(1).setScale(1, 1).setRotation(0).setOrigin(0.5, 0.5);
      pooled.setPosition(-2000, -2000);
      return pooled;
    }
    return this.scene.add.image(-2000, -2000, key);
  }

  /** 回收一个仍在场景中的 Image：池未满则隐藏复用，否则销毁 */
  private recycleImage(img: Phaser.GameObjects.Image, allowPool: boolean): void {
    if (!img.scene) {
      img.destroy();
      return;
    }
    if (allowPool && !this.destroyed && this.pool.length < MAX_POOLED_IMAGES) {
      img.setActive(false).setVisible(false).setPosition(-2000, -2000).setAlpha(0);
      this.pool.push(img);
    } else {
      img.destroy();
    }
  }

  /** 正常动画结束：从活跃集合移除并回到对象池 */
  private retireImage(img: Phaser.GameObjects.Image): void {
    if (!this.activeImages.delete(img)) return;
    this.recycleImage(img, true);
  }

  private retireObject(obj: Phaser.GameObjects.GameObject): void {
    if (!this.activeObjects.delete(obj)) return;
    if (obj.scene) obj.destroy();
  }

  private stopTrackedTween(tween: AnyTween): void {
    this.activeTweens.delete(tween);
    try {
      tween.stop();
    } catch {
      // 场景销毁过程中忽略
    }
  }

  /**
   * 停止并清理所有临时特效（结算被取消 / 场景切换 / 重启）。
   * 会同时 resolve 仍在等待中的受击闪光 Promise，避免调用方 await 悬挂。
   */
  clearTransient(): void {
    for (const tween of [...this.activeTweens]) {
      this.stopTrackedTween(tween);
    }
    this.activeTweens.clear();
    for (const img of [...this.activeImages]) {
      this.activeImages.delete(img);
      if (!img.scene) continue;
      try {
        this.scene.tweens.killTweensOf(img);
      } catch {
        // 忽略
      }
      this.recycleImage(img, true);
    }
    for (const obj of [...this.activeObjects]) {
      this.activeObjects.delete(obj);
      if (!obj.scene) continue;
      try {
        this.scene.tweens.killTweensOf(obj);
      } catch {
        // 忽略
      }
      obj.destroy();
    }
    for (const resolve of [...this.pendingResolvers]) {
      resolve();
    }
    this.pendingResolvers.clear();
  }

  /** 场景 shutdown/destroy 时调用：清理所有对象（含对象池）并阻止后续 spawn */
  destroy(): void {
    if (this.destroyed) return;
    this.clearTransient();
    this.destroyed = true;
    for (const img of this.pool) {
      if (img.scene) img.destroy();
    }
    this.pool.length = 0;
  }

  // ────────────────────────────── 基础积木 ──────────────────────────────

  private spawnGlow(x: number, y: number, opts: GlowPulseOptions): void {
    const img = this.acquireImage(VFX_TEX.softGlow);
    img.setPosition(x, y)
      .setTint(opts.color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(opts.depth)
      .setAlpha(Math.max(0.02, opts.peakAlpha))
      .setScale(opts.fromScaleX, opts.fromScaleY);
    this.activeImages.add(img);
    const tween = this.scene.tweens.add({
      targets: img,
      scaleX: opts.toScaleX,
      scaleY: opts.toScaleY,
      alpha: 0,
      duration: opts.duration,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.activeTweens.delete(tween);
        this.retireImage(img);
      },
    });
    this.activeTweens.add(tween);
  }

  /** 通用柔光脉冲（供 JuiceManager 做血条治疗光/低血呼吸光等） */
  glowPulse(x: number, y: number, opts: GlowPulseOptions): void {
    if (this.destroyed) return;
    ensureVfxTextures(this.scene);
    this.spawnGlow(x, y, opts);
  }

  private spawnRing(
    x: number,
    y: number,
    color: number,
    fromScale: number,
    toScale: number,
    duration: number,
    depth: number,
    alpha: number,
    delay: number = 0,
  ): void {
    const img = this.acquireImage(VFX_TEX.ring);
    img.setPosition(x, y)
      .setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(depth)
      .setAlpha(alpha)
      .setScale(fromScale, fromScale);
    this.activeImages.add(img);
    const tween = this.scene.tweens.add({
      targets: img,
      scaleX: toScale,
      scaleY: toScale,
      alpha: 0,
      duration,
      delay,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.activeTweens.delete(tween);
        this.retireImage(img);
      },
    });
    this.activeTweens.add(tween);
  }

  /** 星形火花 / 余烬：从 (x,y) 沿 angle 方向飞出并淡出 */
  private spawnMote(
    x: number,
    y: number,
    angle: number,
    distance: number,
    opts: {
      texture?: string;
      color: number;
      size: number;
      duration: number;
      depth: number;
      spin?: number;
      lift?: number;
      ease?: string;
    },
  ): void {
    const img = this.acquireImage(opts.texture ?? VFX_TEX.spark);
    img.setPosition(x, y)
      .setTint(opts.color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(opts.depth)
      .setAlpha(1)
      .setScale(opts.size * 0.35, opts.size * 0.35)
      .setRotation(angle);
    this.activeImages.add(img);
    const tween = this.scene.tweens.add({
      targets: img,
      x: x + Math.cos(angle) * distance,
      y: y + Math.sin(angle) * distance - (opts.lift ?? 0),
      scaleX: opts.size,
      scaleY: opts.size,
      alpha: 0,
      rotation: angle + (opts.spin ?? 1.4),
      duration: opts.duration,
      ease: opts.ease ?? 'Cubic.easeOut',
      onComplete: () => {
        this.activeTweens.delete(tween);
        this.retireImage(img);
      },
    });
    this.activeTweens.add(tween);
  }

  /** 速度线/刀光：沿 angle 方向冲出并拉长淡出 */
  private spawnStreak(
    x: number,
    y: number,
    angle: number,
    startOffset: number,
    drift: number,
    opts: { color: number; lengthScale: number; thickness: number; duration: number; depth: number },
  ): void {
    const img = this.acquireImage(VFX_TEX.streak);
    img.setPosition(x + Math.cos(angle) * startOffset, y + Math.sin(angle) * startOffset)
      .setRotation(angle)
      .setTint(opts.color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(opts.depth)
      .setAlpha(0.95)
      .setScale(opts.lengthScale, opts.thickness);
    this.activeImages.add(img);
    const tween = this.scene.tweens.add({
      targets: img,
      x: img.x + Math.cos(angle) * drift,
      y: img.y + Math.sin(angle) * drift,
      alpha: 0,
      scaleX: opts.lengthScale * 1.35,
      scaleY: opts.thickness * 0.35,
      duration: opts.duration,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.activeTweens.delete(tween);
        this.retireImage(img);
      },
    });
    this.activeTweens.add(tween);
  }

  // ────────────────────────────── 对外特效 API ──────────────────────────────

  /**
   * 命中爆点：中心柔光 + 冲击环（scale 0.3→2.4，alpha 1→0）+ 6-10 个火花/碎屑。
   * 大牌型额外第二层扩散环与 4 道外射速度线；逐张牌轻量命中可传 sparkCount: 2-4、ring: false。
   */
  impactBurst(x: number, y: number, opts: ImpactBurstOptions = {}): void {
    if (this.destroyed) return;
    ensureVfxTextures(this.scene);
    const big = opts.big ?? false;
    const color = opts.color ?? 0xffb347;
    const accent = opts.accent ?? 0xfff2c8;
    const scale = opts.scale ?? 1;
    const depth = opts.depth ?? DEFAULT_FX_DEPTH;
    const sparkCount = Math.max(0, opts.sparkCount ?? (big ? 11 : 6));

    if (opts.glow !== false) {
      this.spawnGlow(x, y, {
        color,
        fromScaleX: 0.28 * scale,
        fromScaleY: 0.28 * scale,
        toScaleX: (big ? 1.55 : 0.95) * scale,
        toScaleY: (big ? 1.55 : 0.95) * scale,
        duration: big ? 340 : 230,
        peakAlpha: big ? 0.85 : 0.68,
        depth: depth - 1,
      });
    }

    if (opts.ring !== false) {
      // 主环：scale 0.3 → 2.4（大牌型扩大到约 2.7），alpha 0.95 → 0
      this.spawnRing(x, y, accent, 0.3 * scale, (big ? 2.7 : 2.4) * scale, big ? 500 : 380, depth, 0.95, 0);
      if (big) {
        // 第二层延迟扩散环：更有「炸开」的层次
        this.spawnRing(x, y, color, 0.22 * scale, 3.15 * scale, 620, depth, 0.72, 85);
      }
    }

    for (let i = 0; i < sparkCount; i++) {
      const angle = (Math.PI * 2 * i) / Math.max(1, sparkCount) + Math.random() * 0.75;
      const distance = (big ? 215 : 130) * scale * (0.65 + Math.random() * 0.55);
      const useEmber = i % 4 === 3;
      this.spawnMote(x, y, angle, distance, {
        texture: useEmber ? VFX_TEX.ember : i % 4 === 2 ? VFX_TEX.shard : VFX_TEX.spark,
        color: i % 3 === 0 ? accent : color,
        size: (big ? 0.78 : 0.56) * (0.75 + Math.random() * 0.5),
        duration: (big ? 380 : 290) * (0.8 + Math.random() * 0.4),
        depth: depth + 1,
        spin: 1.1 + Math.random() * 1.4,
        lift: 26,
      });
    }

    if (big) {
      for (let i = 0; i < 4; i++) {
        const angle = (Math.PI * 2 * i) / 4 + Math.PI / 4 + (Math.random() - 0.5) * 0.28;
        this.spawnStreak(x, y, angle, 34 * scale, 165 * scale, {
          color: accent,
          lengthScale: (0.72 + Math.random() * 0.3) * scale,
          thickness: 0.62 * Math.min(1.4, Math.max(0.75, scale)),
          duration: 330,
          depth: depth + 1,
        });
      }
    }
  }

  /** 治疗/回血爆点：绿色柔光 + 轻冲击环 + 缓缓上浮的光点 */
  healBurst(x: number, y: number, opts: HealBurstOptions = {}): void {
    if (this.destroyed) return;
    ensureVfxTextures(this.scene);
    const big = opts.big ?? false;
    const color = opts.color ?? 0x49e07c;
    const accent = opts.accent ?? 0xc8ffd4;
    const depth = opts.depth ?? DEFAULT_FX_DEPTH;

    this.spawnGlow(x, y, {
      color,
      fromScaleX: 0.24,
      fromScaleY: 0.24,
      toScaleX: big ? 1.25 : 0.88,
      toScaleY: big ? 1.25 : 0.88,
      duration: 380,
      peakAlpha: 0.66,
      depth: depth - 1,
    });
    this.spawnRing(x, y, accent, 0.25, big ? 1.9 : 1.45, 430, depth, 0.7, 0);

    const count = big ? 7 : 4;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.7;
      this.spawnMote(x + (Math.random() - 0.5) * 76, y + (Math.random() - 0.5) * 34, angle, 70 + Math.random() * 70, {
        texture: VFX_TEX.ember,
        color: i % 2 === 0 ? color : accent,
        size: 0.36 + Math.random() * 0.24,
        duration: 500 + Math.random() * 240,
        depth: depth + 1,
        spin: 0.5,
        lift: 20,
        ease: 'Sine.easeOut',
      });
    }
  }

  /**
   * 伤害数字弹出：放大回弹（0.35→1.2+→1.0）→ 上浮淡出，结束后自动销毁。
   * 返回创建的 Text（供调用方需要时读取），销毁由本类负责。
   */
  damagePop(textStr: string, x: number, y: number, opts: DamagePopOptions = {}): Phaser.GameObjects.Text | null {
    if (this.destroyed) return null;
    const big = opts.big ?? false;
    const text = this.scene.add.text(x, y, textStr, {
      fontSize: big ? '112px' : '86px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: opts.color ?? '#ffd24a',
      stroke: opts.stroke ?? '#260600',
      strokeThickness: big ? 9 : 7,
    }).setOrigin(0.5).setDepth(opts.depth ?? DEPTH_DAMAGE + 4).setAlpha(0).setScale(0.35)
      .setShadow(0, 5, opts.glow ?? '#ff9a2e', 20, true, true);
    this.activeObjects.add(text);

    const chain = this.scene.tweens.chain({
      targets: text,
      tweens: [
        { alpha: 1, scaleX: big ? 1.24 : 1.18, scaleY: big ? 1.24 : 1.18, y: y - 24, duration: 150, ease: 'Back.easeOut' },
        { scaleX: big ? 1.03 : 1.0, scaleY: big ? 1.03 : 1.0, duration: 100, ease: 'Sine.easeInOut' },
        { alpha: 0, y: y - 108, duration: 360, ease: 'Sine.easeIn' },
      ],
      onComplete: () => {
        this.activeTweens.delete(chain);
        this.retireObject(text);
      },
    });
    this.activeTweens.add(chain);
    return text;
  }

  /** 全屏闪光（位于 DEPTH_DAMAGE 之上、DEPTH_UI 之下，不遮挡按钮/血条/弹窗） */
  screenFlash(color: number = 0xffffff, alpha: number = 0.3, duration: number = 220, depth: number = DEPTH_DAMAGE + 6): void {
    if (this.destroyed || alpha <= 0) return;
    const { width, height } = this.scene.scale;
    const rect = this.scene.add.rectangle(width / 2, height / 2, width, height, color, alpha)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.activeObjects.add(rect);
    const tween = this.scene.tweens.add({
      targets: rect,
      alpha: 0,
      duration: Math.max(60, duration),
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.activeTweens.delete(tween);
        this.retireObject(rect);
      },
    });
    this.activeTweens.add(tween);
  }

  /** 全屏暗角冲击：四周压暗后快速退去，结束后自动销毁 */
  vignettePulse(strength: number = 0.6, duration: number = 520, depth: number = DEPTH_DAMAGE + 3): void {
    if (this.destroyed || strength <= 0) return;
    ensureVfxTextures(this.scene);
    const { width, height } = this.scene.scale;
    const img = this.scene.add.image(width / 2, height / 2, VFX_TEX.vignette)
      .setDisplaySize(width, height)
      .setDepth(depth)
      .setAlpha(0);
    this.activeObjects.add(img);
    const inMs = Math.max(50, Math.round(duration * 0.3));
    const outMs = Math.max(80, duration - inMs);
    const chain = this.scene.tweens.chain({
      targets: img,
      tweens: [
        { alpha: Math.min(0.85, strength), duration: inMs, ease: 'Sine.easeOut' },
        { alpha: 0, duration: outMs, ease: 'Sine.easeIn' },
      ],
      onComplete: () => {
        this.activeTweens.delete(chain);
        this.retireObject(img);
      },
    });
    this.activeTweens.add(chain);
  }

  /**
   * 大牌型/清空手牌横幅：左右两端渐隐的深色绸带 + 金色描边线 + 主标题/副标题。
   * 入场回弹 → 停留 → 上浮淡出销毁，总时长约 870ms（场景时间，随动画速度加快，真实 ≤ 1s）。
   * 默认位于顶部中央（y = height × 0.14，1080 高时约 151）：避开中央最终伤害数字(540)、
   * 回合提示(640)、按钮(720 起)、血条与手牌，不遮挡关键 UI；深度低于 DEPTH_UI，UI 始终绘制在横幅之上。
   */
  banner(title: string, sub?: string, opts: BannerOptions = {}): void {
    if (this.destroyed || !title) return;
    const { width, height } = this.scene.scale;
    const cx = width / 2;
    const cy = opts.y ?? Math.round(height * 0.14);
    const depth = opts.depth ?? DEPTH_DAMAGE + 8;
    const accent = opts.accent ?? 0xffc45c;

    const titleText = this.scene.add.text(0, sub ? -16 : 0, title, {
      fontSize: '56px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: opts.color ?? '#ffe9a8',
      stroke: opts.stroke ?? '#2a0803',
      strokeThickness: 7,
    }).setOrigin(0.5).setShadow(0, 4, '#ff8c1a', 16, true, true);

    const subText = sub
      ? this.scene.add.text(0, 34, sub, {
        fontSize: '28px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffd9a0',
        stroke: '#2a0803',
        strokeThickness: 4,
      }).setOrigin(0.5)
      : null;

    const contentW = Math.max(titleText.width, subText?.width ?? 0);
    const bandW = Math.min(width - 200, Math.max(660, contentW + 260));
    const bandH = sub ? 118 : 90;
    const halfW = bandW / 2;
    const halfH = bandH / 2;

    const bg = this.scene.add.graphics();
    // 中央深色、左右两端渐隐的绸带：用左右两段渐变拼出「透明 → 深色 → 透明」
    bg.fillGradientStyle(0x1a0703, 0x1a0703, 0x1a0703, 0x1a0703, 0, 0.86, 0, 0.86);
    bg.fillRect(-halfW, -halfH, halfW, bandH);
    bg.fillGradientStyle(0x1a0703, 0x1a0703, 0x1a0703, 0x1a0703, 0.86, 0, 0.86, 0);
    bg.fillRect(0, -halfH, halfW, bandH);
    // 上下金色边线（两端收进，避免生硬）
    bg.lineStyle(2, accent, 0.85);
    bg.lineBetween(-halfW + 86, -halfH, halfW - 86, -halfH);
    bg.lineBetween(-halfW + 86, halfH, halfW - 86, halfH);
    // 两侧菱形装饰
    bg.fillStyle(accent, 0.95);
    for (const dir of [-1, 1]) {
      const dx = dir * (halfW - 58);
      bg.fillTriangle(dx, -8, dx + 8, 0, dx, 8);
      bg.fillTriangle(dx, -8, dx - 8, 0, dx, 8);
    }

    const children: Phaser.GameObjects.GameObject[] = [bg, titleText];
    if (subText) children.push(subText);
    const container = this.scene.add.container(cx, cy, children)
      .setDepth(depth)
      .setAlpha(0)
      .setScale(0.72, 0.82);
    this.activeObjects.add(container);

    const chain = this.scene.tweens.chain({
      targets: container,
      tweens: [
        { alpha: 1, scaleX: 1, scaleY: 1, duration: 170, ease: 'Back.easeOut' },
        { alpha: 1, scaleX: 1.02, scaleY: 1.02, duration: 470, ease: 'Sine.easeInOut' },
        { alpha: 0, scaleX: 1.06, scaleY: 1.06, y: cy - 14, duration: 230, ease: 'Sine.easeIn' },
      ],
      onComplete: () => {
        this.activeTweens.delete(chain);
        this.retireObject(container);
      },
    });
    this.activeTweens.add(chain);
  }

  /**
   * 卡牌/伤害数字飞行轨迹：沿 from → to 生成若干渐隐速度线残影。
   * 也用于 BattleFlow 中卡牌飞向中央时调用（由 JuiceManager.cardTrail 暴露）。
   */
  cardTrail(fromX: number, fromY: number, toX: number, toY: number, opts: CardTrailOptions = {}): void {
    if (this.destroyed) return;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dist = Math.hypot(dx, dy);
    if (dist < 60) return;
    ensureVfxTextures(this.scene);
    const angle = Math.atan2(dy, dx);
    const count = Math.max(1, Math.min(9, opts.count ?? 5));
    const color = opts.color ?? 0xffc46b;
    const duration = opts.duration ?? 280;
    const depth = opts.depth ?? DEPTH_DAMAGE - 6;
    const distFactor = Math.min(2.4, Math.max(0.7, dist / 420));

    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      // 残影分布在轨迹后 65%（靠近终点更密），逐个错开延迟形成拖尾
      const t = 0.3 + f * 0.68;
      const px = fromX + dx * t;
      const py = fromY + dy * t;
      const lengthScale = (0.34 + 0.42 * f) * distFactor;
      const thickness = 0.2 + 0.16 * f;

      const img = this.acquireImage(VFX_TEX.streak);
      img.setPosition(px, py)
        .setRotation(angle)
        .setTint(color)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(depth + i)
        .setAlpha(0)
        .setScale(lengthScale * 0.6, thickness);
      this.activeImages.add(img);

      const tween = this.scene.tweens.add({
        targets: img,
        alpha: { from: 0.78, to: 0 },
        x: px + Math.cos(angle) * 48,
        y: py + Math.sin(angle) * 48,
        scaleX: lengthScale * 1.15,
        duration,
        delay: i * 24,
        ease: 'Sine.easeOut',
        onComplete: () => {
          this.activeTweens.delete(tween);
          this.retireImage(img);
        },
      });
      this.activeTweens.add(tween);
    }
  }

  /**
   * 受击侧边闪光：敌方在上半屏、玩家在下半屏，带颜色的渐隐闪光并自动销毁。
   * 返回的 Promise 在闪光结束（或 clearTransient 清理）时 resolve。
   */
  victimFlash(target: 'enemy' | 'player', opts: VictimFlashOptions = {}): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const { width, height } = this.scene.scale;
    const color = opts.color ?? (target === 'enemy' ? 0xff5a36 : 0xff3a2e);
    const alpha = Math.max(0.02, Math.min(0.6, opts.alpha ?? 0.3));
    const duration = Math.max(60, opts.duration ?? 190);

    const g = this.scene.add.graphics()
      .setDepth(DEPTH_DAMAGE - 1)
      .setBlendMode(Phaser.BlendModes.ADD);
    if (target === 'enemy') {
      // 顶部最浓 → 中线渐隐
      g.fillGradientStyle(color, color, color, color, alpha, alpha, 0, 0);
      g.fillRect(0, 0, width, height * 0.52);
    } else {
      // 底部最浓 → 中线渐隐
      g.fillGradientStyle(color, color, color, color, 0, 0, alpha, alpha);
      g.fillRect(0, height * 0.48, width, height * 0.52);
    }
    this.activeObjects.add(g);

    return new Promise<void>(resolve => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        this.pendingResolvers.delete(done);
        this.retireObject(g);
        resolve();
      };
      this.pendingResolvers.add(done);
      const tween = this.scene.tweens.add({
        targets: g,
        alpha: 0,
        duration,
        ease: 'Sine.easeOut',
        onComplete: () => {
          this.activeTweens.delete(tween);
          done();
        },
      });
      this.activeTweens.add(tween);
    });
  }
}
