# 天下牌 UI/UX 第二轮精修 — 执行计划

- 对应规格：`docs/superpowers/specs/2026-12-28-ui-polish-round2-design.md`
- 工作目录：`/Users/kuangshensheng/codes/UnderTheHeaven`
- 执行方式：主代理统筹 → 6 个 DeepSeek 子代理并行完成 A–F → 主代理逐项复核/邮件 → 全量验证 → commit/push → 最终邮件。

## 子任务清单

- [x] **A 全局控件与主菜单**（owner: `ui-foundation`）
  - 自适应 `UIFactory.panel` 标题牌；新增禁用按钮样式/工具；主菜单“继续游戏”禁用态统一；标题/副标题/按钮间距与安全区复核。
  - 验收：无存档时继续按钮深色不透明、文字可读；有存档时按钮可点且防连点；`UIFactory.panel` 在 RunEnd/TestSelect 标题牌不裁字；无新增 TS/lint 错误。
- [x] **B 战斗气泡与右上控件**（owner: `battle-polish`）
  - `bubbleLayout.ts` 增加均衡换行/边界纯函数与单测；`CharacterBarManager.showDialog` 使用实测宽高、避免孤行和压边；`ModalManager` 设置下拉图标/悬停/分隔线，保留热区与模态守卫。
  - 验收：16 字示例与 3–4 行长台词气泡无溢出、不遮头像、在安全区；顶部“牌型/设置”按钮与菜单交互正常且不重叠。
- [x] **C 地图与阵容**（owner: `map-polish`）
  - MapScene 古卷/水墨氛围、当前层横带/可前往提示、已走路径与当前连线高亮、26px 节点标签、拖拽提示；阵容弹窗动态高度、人数进度、头像金框/卡片化布局。
  - 验收：1 人/10 人阵容均无空白塌陷或溢出；地图首层/中段/无尽轮次截图层级清楚；节点点击热区不缩小、不受装饰遮挡。
- [x] **D 结算与名人堂**（owner: `result-polish`）
  - RunEndScene 结果徽章、统计卡片、氛围装饰、按钮区；HallOfFameScene 文字返回键、收录统计、滚动进度条、滚动提示。
  - 验收：胜利/失败/无尽三种结算均布局稳定；名人堂 2400×1080 首屏与滚动后截图，返回键 66px+ 热区且文字清晰。
- [x] **E 开局与教程**（owner: `onboarding-polish`）
  - ModeSelect 模式主题徽标与层级；StartSelect 26px 描述、卡面 hover/选中反馈、操作提示；Tutorial 圆点热区 ≥66px、关键说明字号 ≥26px、1280×600 复测。
  - 验收：三卡不重叠、最长技能描述不压价格；教程 8 页/圆点点击/键盘/返回正常；1280×600 无溢出。
- [x] **F 黄金台文案与细节**（owner: `shop-polish`）
  - 负价语义、商品类型动词按钮、长正文标点换行治理、卡面 hover 反馈、滚动提示/渐隐。
  - 验收：角色/卜辞/扑克牌/回复/负价/已购/余额不足/长文详情截图正常；点击一次只扣款一次；滚动/ESC/关闭正常。

## 验证门

| 阶段 | 命令 | 预期 |
|---|---|---|
| 子代理自测 | `npx tsc --noEmit`；`npx vitest run <targeted>` | 0 error；新增用例通过 |
| 合并后静态 | `npx tsc --noEmit`；`npm run lint` | 0 error；warnings ≤ 50（不超过既有门限） |
| 全量单测 | `npx vitest run` | 84+ 文件 / 1042+ 用例全部通过 |
| 构建 | `npm run build` | 成功（允许既有 Vite chunk 提示） |
| 实机冒烟 | 5173 + CDP 9224 场景脚本 | 菜单→模式→开局→地图→战斗→商店→结算→名人堂→教程；console 0 error/0 exception |
| 交付 | `git add -A && git commit && git push origin main && git push gitee main` | 成功（先检查远端与 LFS/大文件） |

## 邮件节点

1. 每个子任务 A–F 复核通过后立即发一封进展邮件至 `kuangthree@qq.com`（主题 `[天下牌 UI精修 R2] <编号> <名称> 完成`，正文含改动/验证/截图，附 ≤3 张压缩 jpg）。
2. 全部完成并 push 后发最终汇总邮件（含提交哈希、验证数字、报告路径、全部子任务摘要）。

## 风险与回退

- 并行文件冲突：文件所有权表隔离；若 helper 被多人需要，主代理统一合并。
- Vite HMR 并发刷新：子代理截图前等待稳定，失败重试一次；最终由主代理重新采集关键截图。
- 长文本/小屏溢出：以 2400×1080 与 1280×600 双视口验收；所有坐标留区间注释。
- 不受理/超出范围改动：拒绝并回退无关文件，保持现有玩法与数值不变。

## 执行结果（2026-12-28）

- 6 个子代理 A–F 全部完成，逐项复核通过后已分别向 `kuangthree@qq.com` 发送 6 封进展邮件（每封附 3 张压缩实机截图）。
- 合并后主代理补充修复：
  1. `MapScene` 顶栏改为完全不透明，避免卷轴上方楼层节点/标签透到标题后方；
  2. `HallOfFameScene` 概览 pill 的文字层级提升到 pill 底板之上（修复原文字被半透明底板压暗的问题）；
  3. 地图节点确认按钮 64→72px、战斗测试结果按钮 64→72px、选牌翻页按钮 60→68px，统一满足 ≥66px 触控热区。
- 验证结果：
  - `npx tsc --noEmit`：0 error
  - `npx vitest run`：89 个测试文件 / 1163 条用例全部通过
  - `npm run lint`：0 error / 21 个既有 warning（≤50 门限）
  - `npm run build`：成功（169 modules，仅既有 Phaser chunk 体积提示）
  - 实机真实点击冒烟（2400×1080）：菜单→模式选择→标准局→开局三选一→地图点击普通节点→确认前往→战斗提示选牌→出牌（phase `player_init`→`player_respond`，turnCount=1）→黄金台开详情→名人堂滚动→教程圆点翻页→结算页；console 0 error / exception 0。
  - 1280×600 小视口：菜单、战斗、地图、阵容、开局三选一、教程、黄金台、结算、名人堂均正常（FIT 缩放，无溢出/无交互错位）。
  - 最终审查截图：`artifacts/qa/round2/final-*.png`（本地 QA 产物，按 `.gitignore` 不入库）；审查/规格文档见 `docs/superpowers/specs/2026-12-28-ui-polish-round2-design.md`。
