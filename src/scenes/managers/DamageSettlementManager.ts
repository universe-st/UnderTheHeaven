import Phaser from 'phaser';
import type { BattleState, HandPattern } from '../../models/BattleTypes';
import { HAND_TYPE_LABELS, HandType } from '../../models/BattleTypes';
import { getCoefficient } from '../../engine/DamageCalculator';
import {
  collectSeals,
  countSeal,
  QINGLONG_SCORE_BONUS,
  ZHUQUE_COEFFICIENT_BONUS,
} from '../../engine/FourSealEffects';
import type { FourSeal } from '../../models/FourSeal';
import { GameAudioManager } from '../../utils/GameAudioManager';
import { waitForDelay, waitForTween, waitForCounterTween, animateCoefficientUpdate } from '../../utils/AnimationUtils';
import { ensureVfxTextures, VFX_TEX } from '../../utils/VfxTextures';
import { getAnimationSpeed } from '../../settings/GameSettings';
import {
  FINAL_DAMAGE_HOLD_REAL_MS,
  bigPlayCallout,
  finalDamageHoldSceneMs,
  shakeProfileFor,
} from '../../utils/damageFeel';
import { JuiceManager } from './JuiceManager';
import { FONT_FAMILY, DEPTH_DAMAGE, DEPTH_CENTER_BASE, DEPTH_UI } from '../../constants/Layout';
import { SkillTiming, type SkillContext, type SkillEventBus } from '../../skills';
import type { PlayerCharacterId } from '../../models/Character';
import type { BattleConfig } from '../../models/BattleTypes';

type GamePhase = 'player_init' | 'player_respond' | 'ai_init' | 'ai_respond' | 'animating' | 'game_over';

/**
 * 最终伤害数字形成后的定格显示时长（ms，真实时间）：在结算原有节奏之上额外停留约 500ms。
 * 场景 time.timeScale = tweens.timeScale = 动画速度（1×/1.5×/2×/3×），
 * 因此等待延迟取 `FINAL_DAMAGE_HOLD_MS × time.timeScale`（500/750/1000/1500 场景毫秒），
 * 真实停留恒约 500ms（见 utils/damageFeel.ts 与单测）。
 */
const FINAL_DAMAGE_HOLD_MS = FINAL_DAMAGE_HOLD_REAL_MS;

interface DamageSettlementHost {
  readonly scale: Phaser.Scale.ScaleManager;
  readonly tweens: Phaser.Tweens.TweenManager;
  readonly add: Phaser.GameObjects.GameObjectFactory;
  readonly battleConfig: BattleConfig | null;
  battle: BattleState;
  phase: GamePhase;
  damageSettlementCancelled: boolean;
  centerCards: Phaser.GameObjects.Container[];
  centerCardsOwner: 'player' | 'enemy' | null;
  centerDepthCounter: number;
  respondChainDepth: number;
  playerCharacterIds: PlayerCharacterId[];
  skillEventBus: SkillEventBus;
  initActiveSkills(): void;
  resetActiveSkillUses(mode?: 'all' | 'gain-turn'): void;
  updateUIForPhase(): void;
  updateVitalityBars(): void;
  animateHealthBarDepletionAsync(target: 'enemy' | 'player', newVitality: number, duration: number): Promise<void>;
}

export class DamageSettlementManager {
  private host: DamageSettlementHost;
  private scene: Phaser.Scene;
  /** 战斗打击感/特效管理器（只读公开：供 GameScene / 其他 Manager 复用 healAtBar、healBurst、updateLowHpAuras、cardTrail 等通用反馈） */
  readonly juice: JuiceManager;
  private destroyed = false;
  private holdTimer: Phaser.Time.TimerEvent | null = null;
  private holdResolve: (() => void) | null = null;
  private counterBumpTween: Phaser.Tweens.Tween | Phaser.Tweens.TweenChain | null = null;

  constructor(host: DamageSettlementHost & Phaser.Scene) {
    this.host = host;
    this.scene = host;
    this.juice = new JuiceManager(host);
    this.scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleSceneShutdown, this);
    this.scene.events.once(Phaser.Scenes.Events.DESTROY, this.handleSceneShutdown, this);
  }

  /** 场景切换/重启：停止定格计时并清理特效，同时把未完成的异步结算标记为已取消 */
  private handleSceneShutdown(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.host.damageSettlementCancelled = true;
    this.cancelFinalDamageHold();
    this.counterBumpTween = null;
    this.juice.destroy();
  }

  /** 当前场景时钟的真实缩放倍率（未接入 applyAnimationSpeed 时回退为设置值） */
  private currentClockScale(): number {
    const ts = this.scene.time?.timeScale;
    return typeof ts === 'number' && ts > 0 ? ts : getAnimationSpeed();
  }

  /**
   * 最终伤害定格：真实 500ms（不受全局动画速度吞掉）。
   * 场景 time.timeScale = speed 时，Clock 的真实时长 = delay / speed，
   * 所以 sceneDelay = 500 × speed（1×=500、1.5×=750、2×=1000、3×=1500），实际停留 ≈ 500ms。
   */
  private waitFinalDamageHold(): Promise<void> {
    return new Promise(resolve => {
      if (this.destroyed) {
        resolve();
        return;
      }
      const sceneMs = finalDamageHoldSceneMs(this.currentClockScale(), FINAL_DAMAGE_HOLD_MS);
      this.holdResolve = resolve;
      this.holdTimer = this.scene.time.delayedCall(sceneMs, () => {
        this.holdTimer = null;
        this.holdResolve = null;
        resolve();
      });
    });
  }

  /** 取消未完成的定格计时，并立即唤醒等待方（调用方随后会检查 damageSettlementCancelled 退出） */
  private cancelFinalDamageHold(): void {
    if (this.holdTimer) {
      this.holdTimer.remove(false);
      this.holdTimer = null;
    }
    const resolve = this.holdResolve;
    this.holdResolve = null;
    resolve?.();
  }

  /** 按当前双方气数刷新低血量警示（≤25% 亮起克制的红色呼吸光，恢复/阵亡熄灭） */
  private refreshLowHpAuras(): void {
    if (this.destroyed) return;
    const playerMax = Math.max(1, this.host.battle.player.vitalityMax);
    const enemyMax = Math.max(1, this.host.battle.enemy.vitalityMax);
    this.juice.updateLowHpAuras(
      this.host.battle.player.vitality / playerMax,
      this.host.battle.enemy.vitality / enemyMax,
    );
  }

  /**
   * 公开钩子：当 GameScene / 技能通过伤害结算之外的路径直接改动气数（如技能回血、直接扣血）时，
   * 调用本方法按当前 battle 双方气数刷新低血量警示（≤25% 亮起红色呼吸光，恢复/阵亡熄灭）。
   */
  refreshLowHpWarnings(): void {
    this.refreshLowHpAuras();
  }

  /** 单牌计分累加时的数字回弹（连击感） */
  private bumpCounter(counterText: Phaser.GameObjects.Text): void {
    if (!counterText.scene) return;
    this.counterBumpTween?.stop();
    this.counterBumpTween = null;
    counterText.setScale(1);
    const tween = this.scene.tweens.add({
      targets: counterText,
      scaleX: 1.14,
      scaleY: 1.14,
      duration: 90,
      yoyo: true,
      ease: 'Sine.easeOut',
      onComplete: () => {
        if (this.counterBumpTween === tween) this.counterBumpTween = null;
        if (counterText.scene) counterText.setScale(1);
      },
    });
    this.counterBumpTween = tween;
  }

  /** 最终伤害数字强化：放大字号 + 金/红描边 + 放大回弹（大牌型附加短促横向抖动，制造暴击感） */
  private emphasizeFinalDamage(
    counterText: Phaser.GameObjects.Text,
    opts: { big: boolean; color: string; glow: string },
  ): void {
    if (!counterText.scene) return;
    this.counterBumpTween?.stop();
    this.counterBumpTween = null;
    counterText
      .setFontSize(opts.big ? 132 : 104)
      .setColor(opts.color)
      .setStroke('#1a0500', opts.big ? 10 : 8)
      .setShadow(0, 6, opts.glow, opts.big ? 28 : 22, true, true)
      .setAlpha(1)
      .setScale(0.68);

    const chain = this.scene.tweens.chain({
      targets: counterText,
      tweens: [
        { scaleX: 1.24, scaleY: 1.24, duration: 150, ease: 'Back.easeOut' },
        { scaleX: 1, scaleY: 1, duration: 150, ease: 'Sine.easeInOut' },
      ],
      onComplete: () => {
        if (this.counterBumpTween === chain) this.counterBumpTween = null;
        if (counterText.scene) counterText.setScale(1);
      },
    });
    this.counterBumpTween = chain;

    if (opts.big) {
      const baseX = counterText.x;
      this.scene.tweens.add({
        targets: counterText,
        x: baseX + 9,
        duration: 34,
        yoyo: true,
        repeat: 3,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          if (counterText.scene) counterText.x = baseX;
        },
      });
    }
  }

  async playDamageSettlement(
    pattern: HandPattern,
    target: 'enemy' | 'player',
    isEmptyHand: boolean,
  ): Promise<void> {
    if (this.destroyed) return;
    this.host.phase = 'animating';
    this.host.damageSettlementCancelled = false;
    // 结算开始即隐藏回合提示与出牌/不出按钮（「出完手牌」「不出」等路径在结算前不会刷新 UI），
    // 避免旧的「轮到你出牌 / 跟牌或不出」与最终伤害数字、大牌型横幅重叠；
    // 结算结束（或取消）后由 BattleFlowManager / cancelDamageSettlement 统一恢复界面。
    this.host.updateUIForPhase();
    this.refreshLowHpAuras();

    const cards = [...this.host.centerCards];
    // 伤害得分基准为牌面分数 score（视为牌用视为点数；无视为时取 score，旧数据兜底 rank）
    const sumRanks = pattern.cards.reduce((sum, c) => sum + (c.consideredAs?.rank ?? c.score ?? c.rank), 0);
    // 火雷噬嗑：本场战斗牌型系数 +N
    const coefficient = getCoefficient(pattern.type, pattern.length) + (this.host.battle.coefficientBoost ?? 0);
    const baseCoefficient = coefficient;
    const damageMultiplier = isEmptyHand ? 5 : 1;
    const finalDamage = Math.round(sumRanks * coefficient * damageMultiplier);

    const damageInfo = { sumRanks, coefficient, baseCoefficient, damageMultiplier, finalDamage };

    // 四象印：按牌面判定，敌我双方打出的带印牌都生效（敌方牌库常规无印，
    // 测试模式可给敌方塞印验证）。各印在各自时机触发（不再预先加成）：
    //   - 青龙：单牌伤害得分计算时（stage1），该牌数字 +10；
    //   - 朱雀：系数亮出时（stage2），系数 +1/张（先于技能事件，保证章邯「绝守」等重算不丢失）；
    //   - 玄武：单牌伤害结算动画完成后（stage1），回复打出方等同该牌得分的气数；
    //   - 白虎：单牌伤害结算后（stage1），额外完整结算一次该牌（该牌伤害 ×2）——
    //     经 settleSingleCard 的 extraSettlements 循环实现，额外结算会再次触发单牌结算技能。
    const seals: FourSeal[] = collectSeals(pattern.cards);

    const sourceCharId = target === 'enemy'
      ? (this.host.battle.player.characterId ?? this.host.playerCharacterIds[0]!)
      : (this.host.battle.enemyCharacterId ?? 'unknown');

    const { width, height } = this.host.scale;
    const centerX = width / 2;
    const centerY = height / 2;

    const isBombPattern = pattern.type === HandType.Bomb || pattern.type === HandType.Rocket;
    const counterText = this.host.add.text(centerX, centerY, '0', {
      fontSize: isBombPattern ? '112px' : '76px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: isBombPattern ? '#ff2200' : '#e85030',
      stroke: '#1a0500',
      strokeThickness: 7,
    }).setOrigin(0.5).setDepth(DEPTH_DAMAGE).setShadow(0, 4, '#ff8800', 18, true, true);


    await this.stage1RevealCards(
      cards, counterText, damageInfo, pattern, target, sourceCharId,
    );
    if (this.host.damageSettlementCancelled) return;
    await waitForDelay(this.scene, 180);

    // 所有牌伤害累加完成后、系数亮出之前：广播 ON_DAMAGE_ACCUMULATED
    // （孙膑「减灶」在此增加 sumRanks 与计数器显示，随后 finalDamage 重算自然包含加成）
    const onAccumulatedCtx: SkillContext = {
      gameScene: this.scene,
      battle: this.host.battle,
      sourceCharacterId: sourceCharId,
      pattern,
      target,
      damageInfo,
      playerCharacterIds: this.host.playerCharacterIds,
      enemyCharacterId: this.host.battle.enemyCharacterId,
      centerCardContainers: this.host.centerCards,
      damageCounterText: counterText,
    };
    await this.host.skillEventBus.emit(SkillTiming.ON_DAMAGE_ACCUMULATED, onAccumulatedCtx);
    if (this.host.damageSettlementCancelled) return;

    damageInfo.finalDamage = Math.round(
      damageInfo.sumRanks * damageInfo.coefficient * damageInfo.damageMultiplier,
    );

    await this.stage2ShowCoefficient(
      counterText, pattern, damageInfo, damageInfo.baseCoefficient, isEmptyHand, target, sourceCharId, seals,
    );
    if (this.host.damageSettlementCancelled) return;
    this.refreshLowHpAuras();
  }

  private async stage1RevealCards(
    cards: Phaser.GameObjects.Container[],
    counterText: Phaser.GameObjects.Text,
    damageInfo: NonNullable<SkillContext['damageInfo']>,
    pattern: HandPattern,
    target: 'enemy' | 'player',
    sourceCharId: string,
  ): Promise<void> {
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i]!;
      if (this.host.damageSettlementCancelled) break;
      await this.settleSingleCard(
        card, i, cards.length, counterText, damageInfo, pattern, target, sourceCharId,
      );
    }
  }

  /**
   * 单张牌的伤害结算循环（放大 → 技能/青龙 → 累加 → 后续技能/白虎/玄武 → 缩小）。
   *
   * 「单牌伤害额外结算一次」类效果（白虎印、李清照「豪放」、戚继光「荡寇」等）通过
   * singleCard.extraSettlements 声明次数：在**本轮放大动画结束、分数已累加**之后，
   * 再完整播放一轮结算（重新触发 ON_SINGLE_CARD_SETTLEMENT / AFTER_SINGLE_CARD_SETTLEMENT
   * 技能），因此额外结算同样会触发罗成「舞枪」、薛万彻「骁锐」等单牌结算技能；
   * 多个效果叠加 = 额外结算多次。
   */
  private async settleSingleCard(
    card: Phaser.GameObjects.Container,
    index: number,
    totalCards: number,
    counterText: Phaser.GameObjects.Text,
    damageInfo: NonNullable<SkillContext['damageInfo']>,
    pattern: HandPattern,
    target: 'enemy' | 'player',
    sourceCharId: string,
  ): Promise<void> {
    const consideredAsRank = card.getData('consideredAsRank') as number | undefined;
    const baseRank = card.getData('rank') as number ?? 0;
    // 牌面分数基准：视为牌沿用视为点数；无视为时用卡牌 score（初始=点数，技能可单独修改）
    const score = consideredAsRank ?? (card.getData('score') as number ?? baseRank);
    const cardSeal = card.getData('seal') as FourSeal | undefined;

    // 白虎印：带白虎印的牌在基础轮结算完成后，总是再额外结算一次该牌。
    // 由本地 remainingExtra 控制（额外轮不再叠加白虎，避免无限递归）。
    const baihuExtra = cardSeal === 'baihu' ? 1 : 0;

    // 待执行的额外结算轮数（白虎 + 豪放/荡寇等技能声明的次数，可叠加）
    let remainingExtra = 0;
    // 当前轮是否为额外结算轮
    let isExtraRound = false;
    let round = 0;

    do {
      if (this.host.damageSettlementCancelled) return;

      GameAudioManager.playSfx(this.scene, 'sfx_card_reveal');

      const floatText = this.host.add.text(card.x, card.y, `+${score}`, {
        fontSize: '40px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#e09030',
        stroke: '#1a0800',
        strokeThickness: 4,
      }).setOrigin(0.5).setDepth(DEPTH_DAMAGE + 1).setAlpha(0).setScale(0.5);

      await Promise.all([
        waitForTween(this.scene, {
          targets: floatText,
          alpha: 1,
          scaleX: 1.15,
          scaleY: 1.15,
          y: floatText.y - 40,
          duration: 180,
          ease: 'Back.easeOut',
        }),
        waitForTween(this.scene, {
          targets: card,
          scaleX: 1.25,
          scaleY: 1.25,
          duration: 180,
          ease: 'Sine.easeIn',
        }),
      ]);

      const singleCard = {
        card,
        scoreText: floatText,
        baseScore: score,
        scoreBonus: 0,
        // 是否为本手牌最后一张：荆轲「匕现」等结算末张触发的技能据此判定。
        // 额外结算轮保持与基础轮一致的 isLastCard，保证末张技能在额外结算同样触发。
        isLastCard: index === totalCards - 1,
        // 本次结算中的序号（0 起）：程咬金「猛斧」等"前三张牌"技能据此判定
        index,
        // 额外结算次数：本轮技能（豪放/荡寇）可累加声明需要额外结算的轮数
        extraSettlements: 0,
        // 当前轮是否为额外结算（基础轮 false，额外轮 true）
        isExtraSettlement: isExtraRound,
      };
      const singleCardCtx: SkillContext = {
        gameScene: this.scene,
        battle: this.host.battle,
        sourceCharacterId: sourceCharId,
        pattern,
        target,
        damageInfo,
        playerCharacterIds: this.host.playerCharacterIds,
        enemyCharacterId: this.host.battle.enemyCharacterId,
        centerCardContainers: this.host.centerCards,
        singleCard,
        // 中央累计伤害计数器：结算类技能（如周处「励心」）可读取/改写
        damageCounterText: counterText,
      };
      await this.host.skillEventBus.emit(SkillTiming.ON_SINGLE_CARD_SETTLEMENT, singleCardCtx);
      if (this.host.damageSettlementCancelled) return;

      // 李离「伏剑」永久禁分（管线兜底，脱离李离在场）：敌方打出的该花色牌
      // 结算伤害永不计分。李离已离队的后续对局中 LiLiFuJianBan 技能不再注册，
      // 故在技能 emit 之后覆盖式强制归零（幂等：李离在场时技能 priority 200
      // 已归零，此处数值一致，不重复播动画）。
      const suitBans = this.host.battle.permanentSuitBans;
      if (target === 'player' && suitBans && suitBans.length > 0) {
        const cardSuit = card.getData('suit') as string | undefined;
        if (cardSuit && (suitBans as string[]).includes(cardSuit)) {
          singleCard.scoreBonus = -singleCard.baseScore;
        }
      }

      // 技能声明的额外结算次数累加进剩余轮数（豪放/荡寇等"额外结算一次"类技能；
      // 它们在额外轮（isExtraSettlement）中 filter 返回 false，不会递归叠加）
      remainingExtra += singleCard.extraSettlements ?? 0;

      // 青龙印：单牌伤害得分计算时触发（技能之后无条件 +10），
      // 印金光闪烁一下（伴金光音效），然后弹出的单牌伤害数字增加 10。
      if (cardSeal === 'qinglong') {
        GameAudioManager.playSfx(this.scene, 'sfx_seal_trigger');
        await this.flashSealGlow(card);
        singleCard.scoreBonus += QINGLONG_SCORE_BONUS;
        const shownNow = parseInt(floatText.text.replace('+', ''), 10) || score;
        await waitForCounterTween(this.scene, {
          from: shownNow,
          to: score + singleCard.scoreBonus,
          duration: 300,
          ease: 'Cubic.easeOut',
          onUpdate: (val) => floatText.setText(`+${Math.round(val)}`),
        });
      }

      const cardScore = score + singleCard.scoreBonus;
      // 以中央计数器当前显示值为基准继续累加：AFTER 类技能（如周处「励心」）
      // 可能已放大显示值（含 delta），直接基于显示值累加才能保持后续一致；
      // damageInfo.sumRanks 由各技能与下方 scoreBonus 累加同步到同一终值。
      const newSum = (parseInt(counterText.text, 10) || 0) + cardScore;
      counterText.setText(`${newSum}`);
      damageInfo.sumRanks += singleCard.scoreBonus;

      // 每张牌命中/累加：轻量爆点（3-4 个粒子，弧线/刀光不生成大环）+ 计分数字回弹 + 极短点震。
      // 一张牌型最多 17 张，这里刻意控制粒子数量，配合对象池避免叠加几十个纹理/对象。
      this.juice.impactBurst(card.x, card.y, {
        color: isExtraRound ? 0xffe08a : 0xffc86b,
        accent: 0xfff1c8,
        scale: isExtraRound ? 0.56 : 0.5,
        sparkCount: isExtraRound ? 4 : 3,
        ring: false,
        glow: true,
      });
      this.bumpCounter(counterText);
      if (!isExtraRound) this.juice.microShake(0.0024, 70);

      await this.host.skillEventBus.emit(SkillTiming.AFTER_SINGLE_CARD_SETTLEMENT, singleCardCtx);
      if (this.host.damageSettlementCancelled) return;

      // 白虎印：本张牌带白虎印时，在基础轮结算完成后额外结算一次该牌。
      // 印金光闪烁一下作提示（基础轮触发一次，额外轮不再叠加）。
      if (round === 0 && baihuExtra > 0) {
        GameAudioManager.playSfx(this.scene, 'sfx_seal_trigger');
        await this.flashSealGlow(card);
        remainingExtra += baihuExtra;
      }

      // 玄武印：单牌伤害结算动画播放完成后触发。
      // 印金光闪烁一下（伴金光音效），然后跳出与刚才分数相同的绿色数字（前面带加号），回复打出方等量气数。
      if (cardSeal === 'xuanwu') {
        GameAudioManager.playSfx(this.scene, 'sfx_seal_trigger');
        await this.flashSealGlow(card);
        await this.healFromCard(card, cardScore, target);
      }

      this.host.tweens.add({
        targets: floatText,
        alpha: 0,
        y: floatText.y - 100,
        duration: 400,
        ease: 'Sine.easeIn',
        onComplete: () => floatText.destroy(),
      });

      // 放大动画结束、分数累加后，缩小动画（额外结算在该缩小动画之后开始）
      await waitForTween(this.scene, {
        targets: card,
        scaleX: 1,
        scaleY: 1,
        duration: 180,
        ease: 'Sine.easeOut',
      });

      // 本轮结束：若还有剩余额外结算轮，进入下一轮（重新放大 → 技能 → 累加）
      round += 1;
      if (remainingExtra > 0) {
        remainingExtra -= 1;
        isExtraRound = true;
        continue;
      }
      break;
    } while (!this.host.damageSettlementCancelled);
  }

  private async stage2ShowCoefficient(
    counterText: Phaser.GameObjects.Text,
    pattern: HandPattern,
    damageInfo: NonNullable<SkillContext['damageInfo']>,
    baseCoefficient: number,
    isEmptyHand: boolean,
    target: 'enemy' | 'player',
    sourceCharId: string,
    seals: readonly FourSeal[],
  ): Promise<void> {
    if (this.host.damageSettlementCancelled) return;
    const { width, height } = this.host.scale;
    const centerX = width / 2;
    const centerY = height / 2;
    const typeLabel = HAND_TYPE_LABELS[pattern.type];

    await waitForTween(this.scene, {
      targets: counterText,
      x: centerX - 50,
      duration: 600,
      ease: 'Sine.easeOut',
    });

    const coeffText = this.host.add.text(centerX + 60, centerY,
      `✖️ ${baseCoefficient}（${typeLabel}）`,
      {
        fontSize: '40px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#b06a10',
        stroke: '#1a0800',
        strokeThickness: 4,
      },
    ).setOrigin(0, 0.5).setDepth(DEPTH_DAMAGE).setAlpha(0)
      .setShadow(0, 2, '#ff8800', 16, true, true);

    await waitForTween(this.scene, {
      targets: coeffText,
      alpha: 1,
      duration: 600,
      ease: 'Sine.easeOut',
    });

    // 朱雀印：系数亮出时机触发，优先级高于技能 ——
    // 所有牌上朱雀印的金光闪一下，然后系数增加（每张 +1，同时抬 baseCoefficient）。
    // 先于 ON_COEFFICIENT_REVEALED 技能事件应用，保证章邯「绝守」等以 baseCoefficient
    // 为基准重算的技能不丢失朱雀加成。
    const zhuqueCount = countSeal(seals, 'zhuque');
    if (zhuqueCount > 0) {
      GameAudioManager.playSfx(this.scene, 'sfx_seal_trigger');
      await this.flashAllZhuqueSeals();
      const zhuqueBonus = ZHUQUE_COEFFICIENT_BONUS * zhuqueCount;
      const fromCoeff = damageInfo.baseCoefficient;
      damageInfo.baseCoefficient += zhuqueBonus;
      damageInfo.coefficient += zhuqueBonus;
      damageInfo.finalDamage = Math.round(
        damageInfo.sumRanks * damageInfo.coefficient * damageInfo.damageMultiplier,
      );
      await animateCoefficientUpdate(
        this.scene, coeffText, typeLabel, fromCoeff, damageInfo.baseCoefficient, 500,
      );
    }

    const multiplierText = this.host.add.text(
      coeffText.x + coeffText.width + 16,
      centerY,
      `✖️ ${damageInfo.damageMultiplier}（伤害倍数）`,
      {
        fontSize: '40px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#e09030',
        stroke: '#1a0800',
        strokeThickness: 4,
      },
    ).setOrigin(0, 0.5).setDepth(DEPTH_DAMAGE).setAlpha(0)
      .setShadow(0, 2, '#ffaa00', 16, true, true);

    await waitForTween(this.scene, {
      targets: multiplierText,
      alpha: 1,
      duration: 600,
      ease: 'Sine.easeOut',
    });

    const onCoeffCtx: SkillContext = {
      gameScene: this.scene,
      battle: this.host.battle,
      sourceCharacterId: sourceCharId,
      pattern,
      target,
      damageInfo,
      playerCharacterIds: this.host.playerCharacterIds,
      enemyCharacterId: this.host.battle.enemyCharacterId,
      centerCardContainers: this.host.centerCards,
      coefficientLabel: coeffText,
    };
    await this.host.skillEventBus.emit(SkillTiming.ON_COEFFICIENT_REVEALED, onCoeffCtx);

    const multiplierCtx: SkillContext = {
      gameScene: this.scene,
      battle: this.host.battle,
      sourceCharacterId: sourceCharId,
      pattern,
      target,
      isEmptyHand,
      damageInfo,
      playerCharacterIds: this.host.playerCharacterIds,
      enemyCharacterId: this.host.battle.enemyCharacterId,
      centerCardContainers: this.host.centerCards,
      multiplierLabel: multiplierText,
    };
    await this.host.skillEventBus.emit(SkillTiming.ON_DAMAGE_MULTIPLIER_REVEALED, multiplierCtx);

    damageInfo.finalDamage = Math.round(
      damageInfo.sumRanks * damageInfo.coefficient * damageInfo.damageMultiplier,
    );

    await this.stage3ApplyDamage(
      counterText, coeffText, multiplierText, damageInfo, target, pattern, sourceCharId,
      { emitEvents: true, fadeLabels: true, isEmptyHand },
    );
    if (this.host.damageSettlementCancelled) return;
  }

  private async stage3ApplyDamage(
    counterText: Phaser.GameObjects.Text,
    coeffText: Phaser.GameObjects.Text,
    multiplierText: Phaser.GameObjects.Text,
    damageInfo: NonNullable<SkillContext['damageInfo']>,
    target: 'enemy' | 'player',
    pattern: HandPattern,
    sourceCharId: string,
    opts: { emitEvents: boolean; fadeLabels: boolean; isEmptyHand: boolean },
  ): Promise<void> {
    if (this.host.damageSettlementCancelled || this.destroyed) return;
    const { height } = this.host.scale;

    const labelsToFade: Phaser.GameObjects.Text[] = opts.fadeLabels ? [coeffText, multiplierText] : [];

    const currentDisplay = parseInt(counterText.text, 10) || damageInfo.sumRanks;

    // ① 系数/倍数标签淡出 + 累计数字滚动到最终伤害
    await Promise.all([
      Promise.all(labelsToFade.map(t =>
        waitForTween(this.scene, {
          targets: t,
          alpha: 0,
          duration: 600,
          ease: 'Sine.easeOut',
        }).then(() => t.destroy()),
      )),
      waitForCounterTween(this.scene, {
        from: currentDisplay,
        to: damageInfo.finalDamage,
        duration: 600,
        ease: 'Cubic.easeOut',
        onUpdate: (val) => counterText.setText(`${Math.round(val)}`),
      }),
    ]);
    if (this.host.damageSettlementCancelled || this.destroyed) return;

    if (damageInfo.finalDamage <= 0) {
      await waitForTween(this.scene, {
        targets: counterText,
        alpha: 0,
        duration: 1200,
        ease: 'Sine.easeOut',
      });
      if (counterText.scene) counterText.destroy();
      return;
    }

    // ② 最终伤害数值形成：强化描边/字号 + 放大回弹 + 中心冲击环；
    //    大牌型/清空手牌另加专属横幅 + 全屏轻闪 + 暗角冲击（特效位于数字与血条之下/之外，不遮挡数值）
    const isBomb = pattern.type === HandType.Bomb || pattern.type === HandType.Rocket;
    const isEmptyHand = opts.isEmptyHand;
    const isBigPlay = isBomb || isEmptyHand;
    const profile = shakeProfileFor(damageInfo.finalDamage, isBomb, isEmptyHand);
    const callout = bigPlayCallout(isBomb, isEmptyHand, pattern.type === HandType.Rocket ? '王炸' : '炸弹');
    const finalColor = isBigPlay ? '#ffe45c' : profile.tier === 'heavy' ? '#ffb03a' : '#ff5a36';
    const finalGlow = isBigPlay ? '#ffb000' : '#ff7a2e';

    this.emphasizeFinalDamage(counterText, { big: isBigPlay, color: finalColor, glow: finalGlow });
    this.juice.impactBurst(counterText.x, counterText.y, {
      color: isBigPlay ? 0xffb23e : 0xff7a3a,
      accent: isBigPlay ? 0xfff3cf : 0xffd7a0,
      big: isBigPlay,
      scale: isBigPlay ? 1.02 : 0.68,
      sparkCount: isBigPlay ? 14 : 5,
      ring: true,
      glow: true,
      depth: DEPTH_DAMAGE - 3,
    });

    if (callout) {
      // 横幅固定于顶部中央（避开最终伤害数字/回合提示/按钮/血条）
      this.juice.banner(callout.title, callout.sub, { accent: 0xffc45c });
      this.juice.screenFlash(0xffd18a, 0.18, 240);
      this.juice.vignettePulse(0.46, 520);
      // 蓄力微震（真正的强震与顿帧在命中扣血瞬间触发，避免与定格互相干扰）
      this.juice.shake(170, 0.0045);
    }

    // ③ 最终伤害定格：在数值形成后额外停留约 500ms 真实时间（延迟 = 500 × time.timeScale）
    await this.waitFinalDamageHold();
    if (this.host.damageSettlementCancelled || this.destroyed) return;

    GameAudioManager.playSfx(this.scene, 'sfx_hurt');

    const barX = 120;
    const barW = 420;
    const barH = 34;
    const barTargetY = target === 'enemy' ? 56 : height - 374;
    const barCenterX = barX + barW / 2;
    const barCenterY = barTargetY + barH / 2;

    // ④ 最终伤害数字携带速度线轨迹飞向受击方血条
    //    （字号强化后按比例调整飞行缩放，落点显示大小与旧版观感一致）
    const flyScale = isBigPlay ? 1.45 : 1.55;
    this.juice.cardTrail(counterText.x, counterText.y, barCenterX, barCenterY, {
      color: isBigPlay ? 0xffc35a : 0xff8a4a,
      count: isBigPlay ? 6 : 4,
      duration: 290,
    });
    await waitForTween(this.scene, {
      targets: counterText,
      x: barCenterX,
      y: barCenterY,
      scaleX: flyScale,
      scaleY: flyScale,
      duration: 300,
      ease: 'Cubic.easeIn',
    });
    if (counterText.scene) counterText.destroy();
    if (this.host.damageSettlementCancelled || this.destroyed) return;

    // ⑤ 命中瞬间：分级顿帧 + 震屏 + 血条爆点 + 伤害弹字 + 侧边彩色闪光 + 血条扣减
    const battleObj = target === 'enemy' ? this.host.battle.enemy : this.host.battle.player;
    const newVitality = Math.max(0, battleObj.vitality - damageInfo.finalDamage);
    this.juice.hitstop(profile.hitstopMs);
    this.juice.shake(profile.durationMs, profile.intensity);
    this.juice.impactBurst(barCenterX, barCenterY, {
      color: target === 'enemy' ? 0xff7a3a : 0xff4a3a,
      accent: 0xffe2a8,
      big: isBigPlay,
      scale: 0.88,
      sparkCount: profile.sparkCount,
      depth: DEPTH_UI + 2,
    });
    this.juice.damagePop(
      `-${damageInfo.finalDamage}`,
      barCenterX,
      barCenterY + (target === 'enemy' ? 98 : -98),
      {
        color: finalColor,
        stroke: '#260600',
        glow: finalGlow,
        big: profile.tier === 'heavy' || isBigPlay,
        depth: DEPTH_DAMAGE + 6,
      },
    );
    await Promise.all([
      this.juice.flashVictimSide(target, {
        color: target === 'enemy' ? 0xff5a36 : 0xff3a2e,
        alpha: profile.flashAlpha,
        duration: 200,
      }),
      this.host.animateHealthBarDepletionAsync(target, newVitality, 300),
    ]);
    if (this.host.damageSettlementCancelled || this.destroyed) return;

    // 扣血后立即刷新低血警示：≤25% 亮起克制的红色呼吸光，恢复/阵亡则熄灭
    this.refreshLowHpAuras();

    const healthDecreaseCtx: SkillContext = {
      gameScene: this.scene,
      battle: this.host.battle,
      sourceCharacterId: sourceCharId,
      pattern,
      target,
      playerCharacterIds: this.host.playerCharacterIds,
      damageInfo,
    };
    if (opts.emitEvents) {
      await this.host.skillEventBus.emit(SkillTiming.AFTER_HEALTH_DECREASE, healthDecreaseCtx);
    }

    if (battleObj.vitality <= 0) return;

    const afterDmgCtx: SkillContext = {
      gameScene: this.scene,
      battle: this.host.battle,
      sourceCharacterId: sourceCharId,
      pattern,
      target,
      playerCharacterIds: this.host.playerCharacterIds,
      enemyCharacterId: this.host.battle.enemyCharacterId,
      // AFTER_DAMAGE 技能可读取本次伤害信息（如青州兵「精悍」按 finalDamage 回血）
      damageInfo,
    };
    if (opts.emitEvents) {
      await this.host.skillEventBus.emit(SkillTiming.AFTER_DAMAGE, afterDmgCtx);
    }
  }

  /**
   * 四象印金光闪烁：金色光晕自印下亮起 + 冲击环扩散 + 星形火花迸溅，
   * 印徽标 tint 金色并做带回弹的放大脉冲，模拟「金光一闪」。
   * 卡面印徽标引用在 CardVisual.createPokerCardVisual 中存入 card.getData('sealImg')。
   */
  private async flashSealGlow(card: Phaser.GameObjects.Container): Promise<void> {
    const sealImg = card.getData('sealImg') as Phaser.GameObjects.Image | undefined;
    if (!sealImg) return;
    ensureVfxTextures(this.scene);
    const depth = card.depth + 60;

    // 1) 金色光晕：自印下亮起后缓缓消散
    const glow = this.host.add.image(card.x, card.y, VFX_TEX.softGlow)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffc94d)
      .setScale(0.3)
      .setAlpha(0);
    this.host.tweens.add({
      targets: glow,
      alpha: 0.95,
      scaleX: 1.5,
      scaleY: 1.5,
      duration: 130,
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.host.tweens.add({
          targets: glow,
          alpha: 0,
          scaleX: 2.1,
          scaleY: 2.1,
          duration: 380,
          ease: 'Sine.easeIn',
          onComplete: () => glow.destroy(),
        });
      },
    });

    // 2) 冲击环：金色圆环向外扩散
    const ring = this.host.add.image(card.x, card.y, VFX_TEX.ring)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffd45c)
      .setScale(0.3)
      .setAlpha(0.9);
    this.host.tweens.add({
      targets: ring,
      scaleX: 2.0,
      scaleY: 2.0,
      alpha: 0,
      duration: 420,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });

    // 3) 星形火花：金光迸溅
    const emitter = this.host.add.particles(card.x, card.y, VFX_TEX.spark, {
      speed: { min: 60, max: 260 },
      angle: { min: 0, max: 360 },
      gravityY: 40,
      lifespan: { min: 300, max: 520 },
      scale: { start: 0.9, end: 0 },
      alpha: { start: 1, end: 0 },
      rotate: { min: 0, max: 180 },
      tint: [0xffe08a, 0xffc94d, 0xfff3c4],
      blendMode: Phaser.BlendModes.ADD,
      quantity: 10,
      emitting: false,
    });
    emitter.setDepth(depth + 1);
    emitter.explode(10);
    emitter.once('complete', () => emitter.destroy());

    // 4) 印徽标本体：金光染色 + 带回弹的放大脉冲
    const baseScale = sealImg.scaleX;
    sealImg.setTint(0xffd45c);
    sealImg.setAlpha(1);
    await waitForTween(this.scene, {
      targets: sealImg,
      scaleX: baseScale * 1.85,
      scaleY: baseScale * 1.85,
      duration: 120,
      ease: 'Back.easeOut',
    });
    await waitForTween(this.scene, {
      targets: sealImg,
      scaleX: baseScale,
      scaleY: baseScale,
      alpha: 0.92,
      duration: 300,
      ease: 'Sine.easeInOut',
      onComplete: () => sealImg.clearTint(),
    });
  }

  /** 朱雀印触发：当前打出的所有带朱雀印的牌同时金光闪烁。 */
  private async flashAllZhuqueSeals(): Promise<void> {
    const flashTasks: Promise<void>[] = [];
    for (const card of this.host.centerCards) {
      if (card.getData('seal') === 'zhuque') {
        flashTasks.push(this.flashSealGlow(card));
      }
    }
    if (flashTasks.length > 0) {
      await Promise.all(flashTasks);
    }
  }

  /**
   * 玄武印：单牌伤害结算动画播放完成后触发 —— 回复打出方等同该牌得分的气数
   * （上限 vitalityMax，满血不触发），并从该牌位置跳出绿色 +N 数字。
   * target 为本次伤害结算的受伤方；玄武回复的是打出方（玩家打敌方回玩家，敌方打玩家回敌方）。
   */
  private async healFromCard(
    card: Phaser.GameObjects.Container,
    amount: number,
    target: 'enemy' | 'player',
  ): Promise<void> {
    const battleObj = target === 'enemy' ? this.host.battle.player : this.host.battle.enemy;
    const before = battleObj.vitality;
    battleObj.vitality = Math.min(battleObj.vitalityMax, before + amount);
    const actual = battleObj.vitality - before;
    if (actual <= 0) return;

    GameAudioManager.playSfx(this.scene, 'sfx_heal');
    this.host.updateVitalityBars();

    // 治疗反馈：牌位绿色爆点 + 被治疗方血条处的绿色脉冲与 +N 弹字（通用方法 healAtBar，
    // 数字落在血条旁而非中央牌区，避免与橙色计分数字/牌面重叠；VFX 负责自动销毁）
    const healedSide: 'player' | 'enemy' = target === 'enemy' ? 'player' : 'enemy';
    const big = actual >= 30;
    this.juice.healBurst(card.x, card.y, { big });
    this.juice.healAtBar(healedSide, actual);
    this.refreshLowHpAuras();

    // 保留一个短拍让 +N 可读（场景时间，随动画速度加快）
    await waitForDelay(this.scene, 220);
  }

  /**
   * 取消本次伤害结算（清空伤害数字与中央牌，停止后续扣血）。
   * @param gainTurn 是否令玩家获得牌权。张飞「断喝」描述明确「你获得牌权」→ true（默认）；
   *   庄周「逍遥」仅「伤害无效」→ false（牌权维持出牌方，由 BattleFlowManager 走正常结算后流程）。
   */
  cancelDamageSettlement(gainTurn: boolean = true): void {
    this.host.damageSettlementCancelled = true;

    // 清理本次结算的待执行定格计时、顿帧、回弹 tween 与一次性特效
    this.cancelFinalDamageHold();
    this.counterBumpTween?.stop();
    this.counterBumpTween = null;
    this.juice.cancelHitstop();
    this.juice.clearTransientEffects();

    const texts = this.scene.children.list.filter(
      c => c instanceof Phaser.GameObjects.Text &&
        (c.depth === DEPTH_DAMAGE || c.depth === DEPTH_DAMAGE + 1)
    ) as Phaser.GameObjects.Text[];

    for (const t of texts) {
      this.scene.tweens.add({
        targets: t,
        x: t.x + 8,
        duration: 30,
        yoyo: true,
        repeat: 5,
        ease: 'Sine.easeInOut',
      });

      this.scene.tweens.add({
        targets: t,
        scaleX: 0.3,
        scaleY: 0.3,
        alpha: 0,
        duration: 400,
        delay: 50,
        ease: 'Back.easeIn',
        onComplete: () => t.destroy(),
      });
    }

    for (const card of this.host.centerCards) {
      this.scene.tweens.add({
        targets: card,
        alpha: 0,
        scaleX: 0.1,
        scaleY: 0.1,
        duration: 300,
        ease: 'Sine.easeIn',
        onComplete: () => card.destroy(),
      });
    }
    this.host.centerCards = [];
    this.host.centerCardsOwner = null;
    this.host.centerDepthCounter = DEPTH_CENTER_BASE;
    this.refreshLowHpAuras();

    // 仅「获得牌权」型取消（张飞断喝）才转移牌权给玩家；
    // 庄周逍遥只取消伤害，牌权仍归出牌方（调用方走正常结算后流程）
    if (!gainTurn) return;

    this.host.battle.turnHolder = 'player';
    this.host.phase = 'player_init';
    this.host.initActiveSkills();
    // 取消结算后玩家获得牌权：重置「每次获得牌权限一次」类主动技次数
    this.host.resetActiveSkillUses('gain-turn');
    this.host.updateUIForPhase();
    this.host.respondChainDepth = 0;
  }
}
