import type { MapNode, RunState } from './RunState';

/** 震为雷选节点弹窗每页 8 个（2 列 × 4 行） */
export const PASS_NODE_PAGE_SIZE = 8;

export interface PassNodePage {
  items: MapNode[];
  page: number;
  pageCount: number;
  total: number;
}

/**
 * 震为雷候选排序：当前层优先，其次层差小优先，最后按层内列序。
 * 当前层节点必须排在最前，避免中后期只剩低层旧节点显示、消耗一次性卦却无法推进当前层。
 */
export function rankPassAnyNodeCandidates(run: RunState): MapNode[] {
  return run.layers
    .flat()
    .filter((n) => !n.cleared)
    .sort((a, b) =>
      Number(b.floor === run.floor) - Number(a.floor === run.floor)
      || Math.abs(a.floor - run.floor) - Math.abs(b.floor - run.floor)
      || a.floor - b.floor
      || a.index - b.index,
    );
}

/** 分页视图（页码自动夹取到合法范围；不截断候选，全部可翻页到达） */
export function paginatePassAnyNodeCandidates(
  run: RunState,
  page: number,
  pageSize: number = PASS_NODE_PAGE_SIZE,
): PassNodePage {
  const all = rankPassAnyNodeCandidates(run);
  const size = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(all.length / size));
  const safePage = Math.min(Math.max(0, Number.isFinite(page) ? Math.trunc(page) : 0), pageCount - 1);
  return {
    items: all.slice(safePage * size, safePage * size + size),
    page: safePage,
    pageCount,
    total: all.length,
  };
}
