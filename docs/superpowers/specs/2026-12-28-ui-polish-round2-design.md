# 天下牌 UI/UX 第二轮精修 — 审查与设计规格

- 日期：2026-12-28
- 范围：`src/scenes/`、`src/scenes/managers/`、`src/utils/` 的界面表现与交互细节
- 前置基线：工作区已包含 2026-12-28 上一轮全面优化（模式、教程、设置、安全区、事件、黄金台、打击感、驿站等），未提交；本轮在其上增量精修。
- 证据：`artifacts/qa/audit2-*.png`（2400×1080 实机截图）与 DOM/Phaser 对象几何审计。

## 1. 目标

1. 修复实机可见的视觉缺陷（文字溢出、面板标题牌被裁、禁用态发灰、热区不足等）。
2. 提升高频界面的可读性与引导：战斗、地图、结算、名人堂、开局流程。
3. 保持深浅檀 + 金边 + 米白字 + 宣纸弹窗的既有视觉体系，不引入新美术资源、不改玩法/数值/存档模型。
4. 每个子任务由独立 DeepSeek 子代理完成，改动文件互不重叠，逐项邮件汇报；最终统一验证、提交并推送。

## 2. 非目标

- 不修改 `src/models/`、`src/engine/`、`src/skills/` 规则与数值（纯展示 helper 测试除外）。
- 不改 `src/constants/Layout.ts`、`src/scenes/LoadingScene.ts`、`package.json`、`index.html`。
- 不删除现有入口/功能（包括测试游戏、名人堂、设置、教程等）。
- 不在子代理内 `git commit` / `git push`。

## 3. 审查发现（按优先级）

### P0 — 可见缺陷
1. **战斗台词气泡溢出**：`CharacterBarManager.showDialog()` 以固定 14 字硬切，16 字台词被切成 14+2 的“之。”孤行；`boxH = textH + padY * 2` 实测偏小，第二行文字压过气泡底边（`artifacts/qa/audit2-battle.png`）。
2. **主菜单禁用“继续游戏”发灰突兀**：`MenuScene` 用 0.5 alpha 的深色叠在明亮云雾背景上，实际呈灰白块且文字对比低，与其余深檀按钮不统一（`artifacts/qa/audit2-menu.png`）。
3. **通用面板标题牌被裁**：`UIFactory.panel()` 标题牌高度固定 32px，30px 字号字形上下溢出，结算“战绩”等面板标题顶部被裁（`artifacts/qa/audit2-runend.png`）。
4. **地图当前层引导不足**：节点标签 22px（低于 26px 基线）、无“当前层/可前往”提示、可去节点与未来层差异弱、大面积暗背景缺少古卷氛围（`artifacts/qa/audit2-map.png`）。
5. **结算页层级单薄**：除标题与 6 行列表外大片留白，缺少胜负氛围、统计分组/重点数字；标题牌还被裁（`artifacts/qa/audit2-runend.png`）。
6. **名人堂返回键不可辨识**：仅一个暗色小圆图标（无文字、无标签），且没有收录数量/滚动位置提示（`artifacts/qa/audit2-hall.png`）。
7. **阵容弹窗稀疏**：固定 840 高，仅有 1 名角色时大片空白，缺少“1/10”人数进度与卡片化陈列（`artifacts/qa/audit2-roster.png`）。
8. **教程分页圆点热区 56×56**（<66px 规范）；开始三选一卡面技能描述 24px（<26px）；部分说明文字 20–25px（`artifacts/qa/audit2-tutorial.png` 与几何审计输出）。

### P1 — 体验与一致性
9. 战斗右上设置下拉为纯文字条，无图标/悬停高亮/分组，与右侧“牌型”按钮的质感不统一。
10. 名人堂缺少收藏进度（人数/朝代）与滚动进度条；可滚动区域没有滚动提示。
11. 模式选择三卡缺少模式个性标识与更清晰的上次选择/推荐层级；开始三选一缺少整卡选中反馈与“点击卡面选定”的操作提示。
12. 黄金台负价商品用“倒贴 + 数字”，详情页仍叫“立即购买”，语义不够直白；长正文断行可能出现行首标点，购买按钮动词未按商品类型区分。
13. 地图节点连线的已通过路径、未来层（alpha 0.4）在不同背景下可读性不一致；底部/侧边没有操作说明。

## 4. 子任务与文件所有权

> 并行执行，每个子代理仅可修改自己名下文件 + 新建自己的 helper/test/独占产物。

| 编号 | 名称 | 独占文件 | 主要交付 |
|---|---|---|---|
| A | 全局控件与主菜单精修 | `src/utils/UIFactory.ts`、`src/scenes/MenuScene.ts`（可新增 `src/utils/__tests__/uiPrimitives.test.ts` 及纯函数 helper） | 面板标题牌自适应；`UIFactory.disabledButton` 或等价禁用按钮工具；主菜单禁用继续态统一为深檀+可读说明；主菜单按钮/标题间距复核 |
| B | 战斗气泡与右上控件精修 | `src/scenes/managers/CharacterBarManager.ts`、`src/utils/bubbleLayout.ts`、`src/utils/__tests__/bubbleLayout.test.ts`、`src/scenes/managers/ModalManager.ts` | 气泡按实际测量高度自适应，消除孤行与压边；支持 1–4 行且全部在安全区；设置菜单图标+悬停+分隔线，保留 72px 热区与防连点 |
| C | 地图古卷化与阵容弹窗 | `src/scenes/MapScene.ts`（可新增 `src/utils/mapVisuals.ts` 与对应测试） | 地图中部古卷/水墨层次、当前层横带与“可前往”标记、路径高亮、标签 26px、拖拽提示；阵容弹窗人数进度、卡片化头像、动态高度居中 |
| D | 结算页与名人堂 | `src/scenes/RunEndScene.ts`、`src/scenes/HallOfFameScene.ts`（可新增各自纯 helper/test） | 结算页结果徽章、重点数字、分组统计卡与氛围光效；名人堂“返回主菜单”文字按钮、收录统计、滚动进度条与滚动提示 |
| E | 开局流程与教程可访问性 | `src/scenes/ModeSelectScene.ts`、`src/scenes/StartSelectScene.ts`、`src/scenes/TutorialScene.ts` | 模式卡主题色/徽标、“上次选择/推荐”层级；开局卡 26px 描述、整卡 hover/点选反馈与操作提示；教程圆点热区 ≥66px、关键说明字号 ≥26px、布局无重叠 |
| F | 黄金台信息与文案精修 | `src/scenes/ShopScene.ts`、`src/scenes/managers/ShopDetailModal.ts`（可新增 `src/utils/shopCopy.ts` 与测试） | 负价显示改为“招募即返 +X 通宝”等明确表达（卡面与详情一致）；详情主按钮按商品类型显示“立即招募/请卦/购牌/回复”；长正文行首标点治理；卡面 hover 反馈；滚动渐隐/滚动提示清晰 |

## 5. 统一约束

- **布局**：遵循 `.dsh/skills/ui-layout-spacing/SKILL.md`；用 Layout 常量与画布比例；改动坐标必须写边界区间/交集校验（注释或说明）；相邻元素 gap ≥10px；不遮挡既有热区。
- **字号/触控**：正文与关键提示 ≥26px；可交互区域 ≥66px（主流程按钮尽量 ≥72px）；不得删除现有 72×72/76px 热区。
- **中文换行**：一律 `UIFactory.wrappedText` 或带 `useAdvancedWrap: true`；禁止导致行首标点（可在纯 helper 中将前置标点并入上一行）。
- **视觉**：深檀 `0x2a1407/0x1a0f05`、金边 `0xc8a050/0xd4a843`、米白 `#f2e6c8/#ffe9b0`；宣纸弹窗 `0xf5f0e5` + 棕字；不新增自创高饱和色。
- **性能/生命周期**：新增 Graphics/Text/Container 需随场景/弹窗 destroy；Modal 层遵守 905/915/925 子深度约定；不引入长期 input 监听泄漏。
- **禁止**：修改他人独占文件、`Layout.ts`、`LoadingScene.ts`、`models/`、`engine/`、`skills/`；`npm run build`；`git commit/push`；手写不带 `useAdvancedWrap` 的 `wordWrap`；用 `setDisplaySize` 缩放头像（仍用 `setScale(displaySize / 512)`）。

## 6. 验证与交付

1. 子代理自测：`npx tsc --noEmit`、针对新增纯函数的 `npx vitest run <test>`、`npx eslint <changed files>`（若通过）；在 5173 + CDP 9224 下截取 before/after（2400×1080；涉及教程/小屏需补 1280×600）。截图写入 `artifacts/qa/round2/<id>-before-*.png` / `<id>-after-*.png`。
2. 主代理：逐项复核 diff、跑 `npx vitest run`（全量）、`npx tsc --noEmit`、`npm run lint`、`npm run build`、真实点击冒烟；每项完成后向 `kuangthree@qq.com` 发进展邮件（附压缩截图）。
3. 收尾：提交所有代码/文档并 push；发送最终汇总邮件与报告。
