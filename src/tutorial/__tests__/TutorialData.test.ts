import { describe, expect, it } from 'vitest';
import {
  TUTORIAL_ILLUSTRATIONS,
  TUTORIAL_PAGES,
  TUTORIAL_PAGE_COUNT,
  clampTutorialPage,
  getTutorialPage,
  tutorialSlideDirection,
} from '../TutorialData';
import type { TutorialIllustration } from '../TutorialData';

/** 文案全文（用于规则关键词断言） */
function allCopy(): string {
  return TUTORIAL_PAGES.map((p) => [p.kicker, p.title, p.subtitle ?? '', p.tip ?? '', ...p.bullets.map((b) => b.text)].join('\n')).join('\n');
}

describe('TutorialData', () => {
  it('教程为 8 页（7-9 页范围），且页数常量与数据一致', () => {
    expect(TUTORIAL_PAGES.length).toBe(8);
    expect(TUTORIAL_PAGE_COUNT).toBe(TUTORIAL_PAGES.length);
    expect(TUTORIAL_PAGES.length).toBeGreaterThanOrEqual(7);
    expect(TUTORIAL_PAGES.length).toBeLessThanOrEqual(9);
  });

  it('每页 id 唯一、必填字段完整、kicker 带两位序号', () => {
    const ids = TUTORIAL_PAGES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    TUTORIAL_PAGES.forEach((page, index) => {
      expect(page.id.trim().length).toBeGreaterThan(0);
      expect(page.title.trim().length).toBeGreaterThan(0);
      expect(page.kicker).toContain(String(index + 1).padStart(2, '0'));
      expect(page.subtitle?.trim().length ?? 0).toBeGreaterThan(0);
      expect(page.tip?.trim().length ?? 0).toBeGreaterThan(0);
    });
  });

  it('每页 3-5 条要点，每条不超过 40 字，tone 只取合法值', () => {
    for (const page of TUTORIAL_PAGES) {
      expect(page.bullets.length).toBeGreaterThanOrEqual(3);
      expect(page.bullets.length).toBeLessThanOrEqual(5);
      for (const bullet of page.bullets) {
        const text = bullet.text.trim();
        expect(text.length).toBeGreaterThan(0);
        expect(Array.from(text).length).toBeLessThanOrEqual(40);
        if (bullet.tone !== undefined) {
          expect(['normal', 'good', 'warn']).toContain(bullet.tone);
        }
      }
    }
  });

  it('插图覆盖全部 8 个关键主题，且每页都有合法插图', () => {
    const used = TUTORIAL_PAGES.map((p) => p.illustration);
    const expected: TutorialIllustration[] = ['modes', 'patterns', 'damage', 'characters', 'shop', 'buci', 'map', 'controls'];
    expect([...TUTORIAL_ILLUSTRATIONS].sort()).toEqual([...expected].sort());
    expect([...used].sort()).toEqual([...expected].sort());
  });

  it('文案覆盖完整核心循环与规则关键词', () => {
    const copy = allCopy();
    for (const keyword of [
      '最终 Boss', '天命', '气数', '快速局', '标准局', '无尽模式',
      '牌型', '牌权', '单张', '对子', '三张', '三带一', '顺子', '连对', '飞机', '炸弹', '王炸', '不出',
      '手牌分数', '牌型系数', '清空', '×5', '最后一手',
      '人杰', '自动', '主动技', '头像',
      '黄金台', '通宝', '四象印', '详情', '刷新', '利息', '100', '每过一个节点',
      '卜辞', '六十四卦', '一次性', '堆叠', '凡、良、珍、传',
      '每 9 层', '旷古罕见', '凤毛麟角', '可遇难求', '稀松平常', '收益', '风险', '纯回血',
      '动画速度', '1.5×', '1×', '2×', '3×', '音量', '安全边距', '玩法说明',
    ]) {
      expect(copy, `缺少关键词：${keyword}`).toContain(keyword);
    }
  });

  it('数值示例与最终公式一致', () => {
    const copy = allCopy();
    // 对子 8+8 = 16，×1.2 ≈ 19
    expect(copy).toContain('8+8=16');
    expect(copy).toContain('×1.2');
    expect(copy).toContain('19');
    // 王炸 25+30 = 55，×4 = 220，清空 ×5 = 1100
    expect(copy).toContain('55×4=220');
    expect(copy).toContain('1100');
    // 模式层数与 Boss 数
    expect(copy).toContain('9 层 1 Boss');
    expect(copy).toContain('36 层 4 Boss');
    expect(copy).toContain('每 9 层一轮 Boss');
  });

  it('不使用夸大或误导性表达', () => {
    const copy = allCopy();
    for (const banned of ['必出', '秒杀', '无敌', '稳赢', '百分百', '保证通关']) {
      expect(copy).not.toContain(banned);
    }
  });

  it('clampTutorialPage / getTutorialPage 对越界与非法值安全', () => {
    expect(clampTutorialPage(-5)).toBe(0);
    expect(clampTutorialPage(0)).toBe(0);
    expect(clampTutorialPage(3)).toBe(3);
    expect(clampTutorialPage(999)).toBe(TUTORIAL_PAGES.length - 1);
    expect(clampTutorialPage(2.9)).toBe(2);
    expect(clampTutorialPage(Number.NaN)).toBe(0);
    expect(clampTutorialPage(Number.POSITIVE_INFINITY)).toBe(0);
    expect(getTutorialPage(999).id).toBe(TUTORIAL_PAGES[TUTORIAL_PAGES.length - 1]!.id);
    expect(getTutorialPage(-1).id).toBe(TUTORIAL_PAGES[0]!.id);
  });

  it('tutorialSlideDirection 给出正确的滑入方向', () => {
    expect(tutorialSlideDirection(0, 1)).toBe(1);
    expect(tutorialSlideDirection(3, 2)).toBe(-1);
    expect(tutorialSlideDirection(2, 2)).toBe(0);
    // 越界输入先夹取：第 0 页往前翻仍停在第 0 页
    expect(tutorialSlideDirection(0, -1)).toBe(0);
    expect(tutorialSlideDirection(TUTORIAL_PAGES.length - 1, TUTORIAL_PAGES.length + 3)).toBe(0);
  });
});
