import { describe, expect, it } from 'vitest';
import { createRng } from '../../engine/MapGenerator';
import { createNewRun } from '../RunState';
import {
  PASS_NODE_PAGE_SIZE,
  paginatePassAnyNodeCandidates,
  rankPassAnyNodeCandidates,
} from '../NodeChoice';

describe('震为雷选节点候选', () => {
  it('当前层节点始终排在候选最前，其次按层差小到大', () => {
    const run = createNewRun(createRng(42), 'hanxin', 'standard');
    // 模拟第 10 层存档：0-9 层大部分未通过，第 10 层 3 个未通过，11+ 层未到达也保持未通过
    run.floor = 10;
    for (const layer of run.layers) {
      for (const node of layer) {
        node.cleared = node.floor < 10 && node.index === 0; // 仅保留 2 个/层的旧节点，模拟一团乱麻
      }
    }
    const ranked = rankPassAnyNodeCandidates(run);
    expect(ranked.length).toBeGreaterThan(8);
    expect(ranked.slice(0, 3).every((n) => n.floor === run.floor)).toBe(true);
    // 低层旧节点不能插到当前层之前
    const firstOld = ranked.findIndex((n) => n.floor < run.floor);
    if (firstOld !== -1) {
      const currentCount = ranked.filter((n) => n.floor === run.floor).length;
      expect(firstOld).toBeGreaterThanOrEqual(currentCount);
    }
  });

  it('分页覆盖全部候选且不重复，共 91 个未通过时第 10 层仍出现在第一页', () => {
    const run = createNewRun(createRng(7), 'hanxin', 'standard');
    run.floor = 10;
    for (const layer of run.layers) {
      for (const node of layer) {
        node.cleared = node.floor !== 10 && node.floor < 10;
      }
    }
    const total = rankPassAnyNodeCandidates(run).length;
    expect(total).toBeGreaterThan(8);
    const seen = new Set<string>();
    let pages = 0;
    let firstPageFloors: number[] = [];
    for (let p = 0; p < 100; p++) {
      const view = paginatePassAnyNodeCandidates(run, p);
      if (p === 0) firstPageFloors = view.items.map((n) => n.floor);
      expect(view.page).toBe(Math.min(p, view.pageCount - 1));
      for (const n of view.items) {
        expect(seen.has(n.id)).toBe(false);
        seen.add(n.id);
      }
      pages = view.pageCount;
      if (p >= view.pageCount - 1) break;
    }
    expect(pages).toBe(Math.ceil(total / PASS_NODE_PAGE_SIZE));
    expect(seen.size).toBe(total);
    expect(firstPageFloors.slice(0, 3).every((f) => f === 10)).toBe(true);
    // 越界与非法页码夹取
    expect(paginatePassAnyNodeCandidates(run, 999).page).toBe(pages - 1);
    expect(paginatePassAnyNodeCandidates(run, -3).page).toBe(0);
    expect(paginatePassAnyNodeCandidates(run, Number.NaN).page).toBe(0);
  });
});
