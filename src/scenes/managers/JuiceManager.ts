import Phaser from 'phaser';
import { DEPTH_DAMAGE, DEPTH_UI } from '../../constants/Layout';
import { getAnimationSpeed } from '../../settings/GameSettings';
import {
  HITSTOP_SPEED_FACTOR,
  LOW_HP_WARNING_RATIO,
  MAX_SHAKE_DURATION_MS,
  MAX_SHAKE_INTENSITY,
  shakeProfileFor,
  type ShakeProfile,
} from '../../utils/damageFeel';
import { ensureVfxTextures, VFX_TEX } from '../../utils/VfxTextures';
import {
  BattleImpactVfx,
  type BannerOptions,
  type CardTrailOptions,
  type DamagePopOptions,
  type HealBurstOptions,
  type ImpactBurstOptions,
  type VictimFlashOptions,
} from './BattleImpactVfx';

export interface ShakeForDamageOptions {
  /** 是否清空手牌（×5）：使用最高档反馈 */
  isEmptyHand?: boolean;
  /** 是否同时触发顿帧（默认 true；调用方按 profile 统一触发可传 false 避免重复） */
  hitstop?: boolean;
}

/**
 * 战斗打击感管理器（DamageSettlementManager 持有，可被未来其他 Manager 复用）。
 *
 * - 时间倍率约定：场景 speed = getAnimationSpeed()，applyAnimationSpeed 已把
 *   tweens.timeScale / time.timeScale 设为 speed。hitstop 只临时把 tweens.timeScale
 *   降为 `speed × 0.15`，结束后必须恢复为 `getAnimationSpeed()`，绝不写死 1。
 * - 顿帧/最终伤害定格/震屏都按「真实时间」计算，不受动画速度吞掉：
 *   Clock 的真实时长 = delay / time.timeScale，Tween 的真实时长 = duration / tweens.timeScale。
 *   故真实 H ms 的延迟 = H × clockScale（见 damageFeel.finalDamageHoldSceneMs）。
 * - 场景 shutdown/destroy 时自动 cancelHitstop + 清理低血光晕 + 清空 VFX，避免卡在 0.15 或残留对象。
 */
export class JuiceManager {
  private static readonly BAR_X = 120;
  private static readonly BAR_W = 420;
  private static readonly BAR_H = 34;

  private scene: Phaser.Scene;
  private vfx: BattleImpactVfx;

  private destroyed = false;
  private hitstopActive = false;
  private hitstopTimer: Phaser.Time.TimerEvent | null = null;
  private hitstopToken = 0;

  private lowHpAuras = new Map<'enemy' | 'player', { image: Phaser.GameObjects.Image; tween: Phaser.Tweens.Tween }>();

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.vfx = new BattleImpactVfx(scene);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleSceneShutdown, this);
    scene.events.once(Phaser.Scenes.Events.DESTROY, this.handleSceneShutdown, this);
  }

  private handleSceneShutdown(): void {
    this.destroy();
  }

  private getClockScale(fallback: number): number {
    const ts = this.scene.time?.timeScale;
    return typeof ts === 'number' && ts > 0 ? ts : fallback;
  }

  private clearHitstopTimer(): void {
    if (this.hitstopTimer) {
      this.hitstopTimer.remove(false);
      this.hitstopTimer = null;
    }
  }

  private restoreTimescale(): void {
    if (this.destroyed) return;
    try {
      this.scene.tweens.timeScale = getAnimationSpeed();
    } catch {
      // 场景销毁中忽略
    }
  }

  // ────────────────────────────── 顿帧 / 震屏 ──────────────────────────────

  /**
   * 短暂顿帧：把 tween 时间倍率压到 `speed × 0.15`，持续 `ms` 毫秒真实时间后恢复 `getAnimationSpeed()`。
   * 可重入：重复调用会重置计时并保持单次减速（不会叠乘）；场景切换会自动恢复，不会卡在 0.15。
   */
  hitstop(ms: number = 80): void {
    if (this.destroyed || ms <= 0) return;
    const speed = getAnimationSpeed();
    this.hitstopToken += 1;
    const token = this.hitstopToken;
    this.clearHitstopTimer();
    this.hitstopActive = true;
    this.scene.tweens.timeScale = speed * HITSTOP_SPEED_FACTOR;

    // 真实 ms → 场景延迟：delay = ms × clockScale（Clock 以 timeScale 加速）
    const clockScale = this.getClockScale(speed);
    const delay = Math.max(1, Math.round(ms * clockScale));
    this.hitstopTimer = this.scene.time.delayedCall(delay, () => {
      if (token !== this.hitstopToken) return;
      this.hitstopTimer = null;
      this.hitstopActive = false;
      this.restoreTimescale();
    });
  }

  /** 立即取消顿帧并恢复 tween 时间倍率为玩家设置的动画速度（结算取消/场景切换时调用） */
  cancelHitstop(): void {
    this.hitstopToken += 1;
    this.clearHitstopTimer();
    if (!this.hitstopActive) return;
    this.hitstopActive = false;
    this.restoreTimescale();
  }

  /** 应用相机震动（带时长/强度上限钳制；force 让更强的命中覆盖进行中的轻震） */
  shake(durationMs: number, intensity: number): void {
    if (this.destroyed || durationMs <= 0 || intensity <= 0) return;
    const duration = Math.min(MAX_SHAKE_DURATION_MS, Math.round(durationMs));
    const clamped = Math.min(MAX_SHAKE_INTENSITY, intensity);
    this.scene.cameras.main.shake(duration, clamped, true);
  }

  /** 逐张牌命中时的轻微点震（不超过重击档，避免叠加成持续抖动） */
  microShake(intensity: number = 0.0024, durationMs: number = 70): void {
    this.shake(durationMs, Math.min(0.004, intensity));
  }

  /**
   * 按伤害分级触发震屏 + 短促顿帧，并返回该档位参数（供调用方复用 flashAlpha/ringScale/sparkCount）。
   */
  shakeForDamage(damage: number, isBomb: boolean, opts: ShakeForDamageOptions = {}): ShakeProfile {
    const profile = shakeProfileFor(damage, isBomb, opts.isEmptyHand ?? false);
    if (this.destroyed) return profile;
    this.shake(profile.durationMs, profile.intensity);
    if (opts.hitstop !== false && profile.hitstopMs > 0) {
      this.hitstop(profile.hitstopMs);
    }
    return profile;
  }

  /**
   * 受击方侧边闪光：敌方上半屏 / 玩家下半屏的彩色渐隐闪光，自动销毁；
   * Promise 在闪光结束（或 clearTransientEffects 清理）时 resolve。
   */
  flashVictimSide(target: 'enemy' | 'player', opts: VictimFlashOptions = {}): Promise<void> {
    return this.vfx.victimFlash(target, opts);
  }

  // ────────────────────────────── 特效代理（BattleImpactVfx） ──────────────────────────────

  /** 命中爆点：柔光 + 冲击环 + 火花/碎屑；大牌型额外第二层环与速度线 */
  impactBurst(x: number, y: number, opts: ImpactBurstOptions = {}): void {
    this.vfx.impactBurst(x, y, opts);
  }

  /** 伤害/治疗数字弹出（放大回弹 → 上浮淡出 → 自动销毁） */
  damagePop(text: string, x: number, y: number, opts: DamagePopOptions = {}): Phaser.GameObjects.Text | null {
    return this.vfx.damagePop(text, x, y, opts);
  }

  /** 全屏闪光（在伤害层，不遮挡按钮/血条/弹窗） */
  screenFlash(color: number = 0xffffff, alpha: number = 0.3, duration: number = 220): void {
    this.vfx.screenFlash(color, alpha, duration);
  }

  /** 全屏暗角冲击（大牌型用，四周压暗后快速退去） */
  vignettePulse(strength: number = 0.55, duration: number = 520): void {
    this.vfx.vignettePulse(strength, duration);
  }

  /** 大牌型/清空手牌横幅（总时长约 0.87s 场景时间，随动画速度加快，真实 ≤ 1s；显示后自动销毁） */
  banner(title: string, sub?: string, opts: BannerOptions = {}): void {
    this.vfx.banner(title, sub, opts);
  }

  /** 卡牌/数字飞行轨迹（沿起点到终点生成渐隐速度线残影） */
  cardTrail(fromX: number, fromY: number, toX: number, toY: number, opts: CardTrailOptions = {}): void {
    this.vfx.cardTrail(fromX, fromY, toX, toY, opts);
  }

  /** 治疗通用反馈：绿色柔光 + 轻冲击环 + 上浮光点（在指定坐标播放） */
  healBurst(x: number, y: number, opts: HealBurstOptions = {}): void {
    this.vfx.healBurst(x, y, opts);
  }

  /**
   * 血条位置的治疗反馈：绿色柔光脉冲 + 血条旁 `+N` 数字（通用方法，技能/管理器可直接调用）。
   * 不修改气数数值，仅视觉表现；调用前请先更新 battle 血量并刷新血条。
   */
  healAtBar(target: 'player' | 'enemy', amount: number): void {
    if (this.destroyed || amount <= 0) return;
    this.healBarPulse(target);
    const { x, y } = this.barCenter(target);
    const big = amount >= 30;
    this.vfx.damagePop(`+${amount}`, x, y + (target === 'enemy' ? 60 : -60), {
      color: '#7dff9c',
      stroke: '#043018',
      glow: '#3cff7a',
      big,
      depth: DEPTH_DAMAGE + 5,
    });
  }

  /** 血条位置的绿色治疗柔光脉冲（仅视觉，不生成数字） */
  healBarPulse(target: 'player' | 'enemy'): void {
    if (this.destroyed) return;
    ensureVfxTextures(this.scene);
    const { x, y } = this.barCenter(target);
    this.vfx.glowPulse(x, y, {
      color: 0x45e07c,
      fromScaleX: 3.2,
      fromScaleY: 0.55,
      toScaleX: 4.6,
      toScaleY: 1.0,
      duration: 430,
      peakAlpha: 0.5,
      depth: DEPTH_UI + 1,
    });
  }

  private barCenter(side: 'enemy' | 'player'): { x: number; y: number } {
    const { height } = this.scene.scale;
    const top = side === 'enemy' ? 56 : height - 374;
    return {
      x: JuiceManager.BAR_X + JuiceManager.BAR_W / 2,
      y: top + JuiceManager.BAR_H / 2,
    };
  }

  // ────────────────────────────── 低血量警示 ──────────────────────────────

  /**
   * 低血量警示：任一方气数比例 ≤ 25% 且 > 0 时，在血条后方亮起克制的红色呼吸光；
   * 比例恢复或归零（已阵亡不再警示）时自动销毁。每方最多 1 个常驻 Image + 1 条 tween。
   */
  updateLowHpAuras(playerRatio: number, enemyRatio: number): void {
    if (this.destroyed) return;
    this.setLowHpAura('enemy', enemyRatio);
    this.setLowHpAura('player', playerRatio);
  }

  private setLowHpAura(side: 'enemy' | 'player', ratio: number): void {
    const shouldShow = Number.isFinite(ratio) && ratio > 0 && ratio <= LOW_HP_WARNING_RATIO;
    const existing = this.lowHpAuras.get(side);
    if (!shouldShow) {
      if (existing) {
        existing.tween.stop();
        if (existing.image.scene) existing.image.destroy();
        this.lowHpAuras.delete(side);
      }
      return;
    }
    if (existing) return;

    ensureVfxTextures(this.scene);
    const { x, y } = this.barCenter(side);
    const image = this.scene.add.image(x, y, VFX_TEX.softGlow)
      .setDepth(DEPTH_UI - 1)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xff3a24)
      .setAlpha(0.24)
      .setScale(4.9, 1.2);
    const tween = this.scene.tweens.add({
      targets: image,
      alpha: { from: 0.24, to: 0.56 },
      scaleX: { from: 4.8, to: 5.35 },
      scaleY: { from: 1.12, to: 1.42 },
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.lowHpAuras.set(side, { image, tween });
  }

  // ────────────────────────────── 清理 ──────────────────────────────

  /** 仅清理一次性临时特效（结算取消时用；低血呼吸光保留） */
  clearTransientEffects(): void {
    this.vfx.clearTransient();
  }

  /** 场景 shutdown/destroy：取消顿帧（恢复动画速度）、清理低血光晕与全部 VFX/对象池 */
  destroy(): void {
    if (this.destroyed) return;
    this.hitstopToken += 1;
    this.clearHitstopTimer();
    const wasHitstop = this.hitstopActive;
    this.hitstopActive = false;
    for (const aura of this.lowHpAuras.values()) {
      try {
        aura.tween.stop();
      } catch {
        // 场景销毁中忽略
      }
      if (aura.image.scene) aura.image.destroy();
    }
    this.lowHpAuras.clear();
    this.vfx.destroy();
    this.destroyed = true;
    if (wasHitstop) {
      try {
        this.scene.tweens.timeScale = getAnimationSpeed();
      } catch {
        // 场景销毁中忽略
      }
    }
  }
}
