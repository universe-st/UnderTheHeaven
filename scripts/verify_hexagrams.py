#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 public/hex_*.png 与上下卦是否一致。

- 56 张程序化卦象（400×400）：读取像素，确认 6 爻的实/虚排列等于「上卦在上、下卦在下」；
- 8 张纯卦（512×512 专属水墨主视觉）：只检查文件存在，画面由人工/另案校验。

退出码 0 = 全部通过，1 = 有缺失或不一致。用法：python3 scripts/verify_hexagrams.py
"""
import glob
import os
import sys

from PIL import Image

CODES = {
    '乾': 'qian', '兑': 'dui', '离': 'li', '震': 'zhen',
    '巽': 'xun', '坎': 'kan', '艮': 'gen', '坤': 'kun',
}
# 三爻（自下而上）实线=1 虚线=0
TRIGRAM = {
    '乾': (1, 1, 1), '兑': (1, 1, 0), '离': (1, 0, 1), '震': (1, 0, 0),
    '巽': (0, 1, 1), '坎': (0, 1, 0), '艮': (0, 0, 1), '坤': (0, 0, 0),
}
PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')


def expected_top_down(upper: str, lower: str) -> list[int]:
    """自上而下的 6 爻：上卦 3 爻在上，下卦 3 爻在下。"""
    return list(reversed(list(TRIGRAM[lower]) + list(TRIGRAM[upper])))


def read_drawn(path: str) -> list[int] | None:
    """读取程序化卦象图：返回自上而下 6 爻（1 实线 / 0 虚线），形态不符返回 None。"""
    im = Image.open(path).convert('RGBA')
    if im.size != (400, 400):
        return None
    p = im.load()
    # 左半段（x=90）虚线也有墨，用来定位 6 条爻的纵向区间
    ys = [y for y in range(im.height) if p[90, y][3] > 128]
    runs: list[list[int]] = []
    for y in ys:
        if runs and y == runs[-1][1] + 1:
            runs[-1][1] = y
        else:
            runs.append([y, y])
    if len(runs) != 6:
        return None
    drawn = []
    for a, b in runs:
        # 中心（x=200）：实线有墨、虚线缺口透明
        drawn.append(1 if p[200, (a + b) // 2][3] > 128 else 0)
    return drawn


def main() -> int:
    failures: list[str] = []
    checked = 0
    pure = 0
    for upper, ucode in CODES.items():
        for lower, lcode in CODES.items():
            name = f'hex_{ucode}_{lcode}.png'
            path = os.path.join(PUBLIC, name)
            if not os.path.isfile(path):
                failures.append(f'{name}: 文件缺失')
                continue
            exp = expected_top_down(upper, lower)
            if upper == lower:
                pure += 1
                if Image.open(path).size != (512, 512):
                    failures.append(f'{name}: 纯卦专属主视觉应为 512×512')
                continue
            drawn = read_drawn(path)
            if drawn is None:
                failures.append(f'{name}: 无法识别为 6 爻 / 400×400 程序化卦象')
            elif drawn != exp:
                failures.append(
                    f'{name}: 画面 {"".join(map(str, drawn))} != 期望 {"".join(map(str, exp))}（上{upper}下{lower}）')
            else:
                checked += 1
    if failures:
        print('\n'.join(failures))
        print(f'FAIL: {len(failures)} 项异常（通过 {checked} 张程序化卦象）')
        return 1
    print(f'OK: {checked} 张程序化卦象爻位全部正确；{pure} 张纯卦专属主视觉存在（画面需人工校验）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
