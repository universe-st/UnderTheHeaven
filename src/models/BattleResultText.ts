/**
 * 战斗结算展示的纯函数：区分「未结算（fallback）」与「已结算且实际值为 0」。
 * 不能用 `consumed || raw` 判断，否则天水讼/山雷颐等免扣时会把原始扣血误显示出来。
 */
export function settledAmount(settled: boolean, actual: number, fallback: number): number {
  return settled ? actual : fallback;
}

export function formatDestinyLossText(actualLoss: number, plunderNotice: string | null = ''): string {
  const base = actualLoss <= 0 ? '天命未扣减（卦象减免）' : `天命 -${actualLoss}`;
  return plunderNotice ? `${base} · ${plunderNotice}` : base;
}
