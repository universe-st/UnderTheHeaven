/**
 * 新手教程页数据（纯数据、无 Phaser 依赖，可单测）。
 *
 * 文案与最终玩法保持一致：
 * - 模式：快速局 9 层 1 Boss / 标准局 36 层 4 Boss / 无尽模式每 9 层一轮 Boss 且越来越难；
 * - 战斗：斗地主式牌型，伤害 = 手牌分数 × 牌型系数，清空手牌 ×5；
 * - 角色：自动触发 / 主动技（每次获得牌权可用 1 次）；
 * - 黄金台：四格货架，卜辞栏 3 格，利息每 100 通宝每节点 +10；
 * - 事件：四档稀有度，选项预览收益与风险，满天命不刷纯回血事件；
 * - 设置：动画速度 1× / 1.5× / 2× / 3×（默认 1.5×）。
 */

export type TutorialIllustration =
  | 'modes'
  | 'patterns'
  | 'damage'
  | 'characters'
  | 'shop'
  | 'buci'
  | 'map'
  | 'controls';

export type TutorialTone = 'normal' | 'good' | 'warn';

export interface TutorialBullet {
  text: string;
  tone?: TutorialTone;
}

export interface TutorialPage {
  /** 稳定 id（测试/埋点用） */
  id: string;
  /** 小标题，如「基础 · 01」 */
  kicker: string;
  title: string;
  subtitle?: string;
  /** 3-5 条要点，每条建议 ≤ 28 个全角字符（硬上限 40） */
  bullets: TutorialBullet[];
  illustration: TutorialIllustration;
  /** 底部小贴士 */
  tip?: string;
}

/** 全部插图类型（每个类型都有对应的程序化插图函数） */
export const TUTORIAL_ILLUSTRATIONS: readonly TutorialIllustration[] = [
  'modes',
  'patterns',
  'damage',
  'characters',
  'shop',
  'buci',
  'map',
  'controls',
];

export const TUTORIAL_PAGES: TutorialPage[] = [
  {
    id: 'overview',
    kicker: '基础 · 01',
    title: '一局定天下',
    subtitle: '斗地主牌型闯关，击败最终 Boss，问鼎天下。',
    bullets: [
      { text: '目标：击败最终 Boss；天命归零，本局即告结束。', tone: 'normal' },
      { text: '气数是单场血量；天命才是整局容错，归零即败。', tone: 'good' },
      { text: '快速局：9 层 1 Boss；标准局：36 层 4 Boss。', tone: 'good' },
      { text: '无尽模式：每 9 层一轮 Boss，越来越难。', tone: 'warn' },
    ],
    illustration: 'modes',
    tip: '首次新局自动进入；之后可在主菜单「玩法说明」重看。',
  },
  {
    id: 'patterns',
    kicker: '对战 · 02',
    title: '牌型与牌权',
    subtitle: '沿用斗地主牌型：同牌型比点数，炸弹与王炸更大。',
    bullets: [
      { text: '单张、对子、三张、三带一/二、顺子、连对、飞机。', tone: 'normal' },
      { text: '飞机可带单张或对子；拿不准就点「牌型」查看。', tone: 'normal' },
      { text: '同牌型必须点数更大；炸弹压一切，王炸最大。', tone: 'good' },
      { text: '牌权方自由出牌；跟牌须同牌型更大，或出炸弹/王炸。', tone: 'normal' },
      { text: '也可以选「不出」，由对方获得牌权。', tone: 'warn' },
    ],
    illustration: 'patterns',
    tip: '敌方拿到牌权后，会先结算最后一手伤害，再继续出牌。',
  },
  {
    id: 'damage',
    kicker: '对战 · 03',
    title: '伤害怎么算',
    subtitle: '伤害 = 手牌分数 × 牌型系数；清空手牌时再 ×5。',
    bullets: [
      { text: '牌面分数默认等于点数，技能与卜辞可以单独加成。', tone: 'normal' },
      { text: '例：对子 8+8=16，×1.2 ≈ 19 点伤害。', tone: 'good' },
      { text: '例：王炸 55×4=220，清空 ×5 后为 1100。', tone: 'good' },
      { text: '清空手牌指打完最后一手牌，该手伤害直接 ×5。', tone: 'normal' },
      { text: '「不出」会承受对方最后一手伤害，残血时更要算清。', tone: 'warn' },
    ],
    illustration: 'damage',
    tip: '常见系数：对子 ×1.2、三张 ×1.5、炸弹 ×3、王炸 ×4。',
  },
  {
    id: 'characters',
    kicker: '构筑 · 04',
    title: '角色与技能',
    subtitle: '人杰各有绝技；技能与牌型、卜辞配合，便是构筑核心。',
    bullets: [
      { text: '阵容最多 10 位人杰；开局三选一，其余靠招募。', tone: 'normal' },
      { text: '技能分自动触发与主动技；点角色头像可查看详情。', tone: 'normal' },
      { text: '主动技每次获得牌权后可用一次，不会自动施放。', tone: 'good' },
      { text: '围绕主力人杰搭配牌型与卜辞，形成自己的流派。', tone: 'normal' },
    ],
    illustration: 'characters',
    tip: '黄金台里长按商品或点「详情」，也能看到完整技能说明。',
  },
  {
    id: 'shop',
    kicker: '构筑 · 05',
    title: '黄金台',
    subtitle: '用通宝补强阵容：四格货架，明码标价，随时可刷新。',
    bullets: [
      { text: '四格商品：人杰、卜辞、带四象印的扑克牌、天命回复。', tone: 'normal' },
      { text: '卡牌与牌型加成已降价，早买早享受。', tone: 'good' },
      { text: '买前点「详情」或长按商品，查看完整技能与效果。', tone: 'normal' },
      { text: '刷新货架要花通宝，刷新次数越多费用越高。', tone: 'normal' },
      { text: '利息：每持有 100 通宝，每过一个节点多 +10。', tone: 'good' },
    ],
    illustration: 'shop',
    tip: '阵容满 10 人后不再出人杰；卜辞栏满 3 格只能叠同卦。',
  },
  {
    id: 'buci',
    kicker: '构筑 · 06',
    title: '卜辞 · 六十四卦',
    subtitle: '把一卦收入卜辞栏：关键回合用一次，就能改变战局。',
    bullets: [
      { text: '卜辞栏最多 3 格；同一种卦可堆叠，不占新格。', tone: 'normal' },
      { text: '每张卦都一次性：主动使用或被动触发后立即消耗。', tone: 'warn' },
      { text: '主动卦手动使用；被动卦满足条件自动触发。', tone: 'normal' },
      { text: '稀有度分凡、良、珍、传四档，以边框颜色区分。', tone: 'good' },
    ],
    illustration: 'buci',
    tip: '别舍不得用：关键战斗前留好主动卦，才能把收益打满。',
  },
  {
    id: 'map',
    kicker: '征程 · 07',
    title: '地图与事件',
    subtitle: '每一层选一条路：战斗、精英、黄金台、事件或驿站，步步为营。',
    bullets: [
      { text: '节点六类：战斗、精英、Boss、黄金台、事件、驿站。', tone: 'normal' },
      { text: '每 9 层必有一名 Boss；无尽模式轮回再战、越来越强。', tone: 'normal' },
      { text: '事件四档：旷古罕见/凤毛麟角/可遇难求/稀松平常。', tone: 'normal' },
      { text: '驿站三选一：歇脚回 25 天命、操练 3 种牌永久 +1 分、或得 20 通宝。', tone: 'good' },
      { text: '选项预览收益与风险；满天命不刷纯回血事件，驿站歇脚禁用。', tone: 'good' },
    ],
    illustration: 'map',
    tip: '每通过一个节点都会结算利息：每 100 通宝 +10 通宝。',
  },
  {
    id: 'controls',
    kicker: '上手 · 08',
    title: '操作与设置',
    subtitle: '记住这几个按钮，三分钟就能打完第一场战斗。',
    bullets: [
      { text: '点击或拖拽选牌；「提示」可自动选出可出的牌。', tone: 'normal' },
      { text: '点「出牌」打出选牌；接不上或想留牌就点「不出」。', tone: 'normal' },
      { text: '「牌型」查看系数与说明；点角色头像看技能。', tone: 'normal' },
      { text: '设置齿轮：动画速度 1×/1.5×/2×/3×，默认 1.5×。', tone: 'good' },
      { text: '同处可调音量；本说明可从主菜单「玩法说明」重看。', tone: 'normal' },
    ],
    illustration: 'controls',
    tip: '键盘：← → 翻页，Enter 下一页，Esc 返回或跳过；曲面屏安全边距已适配。',
  },
];

export const TUTORIAL_PAGE_COUNT: number = TUTORIAL_PAGES.length;

/** 把任意页码夹到合法范围（用于进度恢复 / 键盘翻页 / 圆点跳页） */
export function clampTutorialPage(index: number): number {
  if (!Number.isFinite(index)) return 0;
  const last = Math.max(0, TUTORIAL_PAGES.length - 1);
  return Math.min(last, Math.max(0, Math.floor(index)));
}

/** 按页码安全取页（越界时回退到夹取后的页，永不返回 undefined） */
export function getTutorialPage(index: number): TutorialPage {
  return TUTORIAL_PAGES[clampTutorialPage(index)]!;
}

/** 翻页方向：to > from → 1（新页从右侧滑入），to < from → -1，相同/首次 → 0 */
export function tutorialSlideDirection(from: number, to: number): 1 | -1 | 0 {
  const a = clampTutorialPage(from);
  const b = clampTutorialPage(to);
  if (b > a) return 1;
  if (b < a) return -1;
  return 0;
}
