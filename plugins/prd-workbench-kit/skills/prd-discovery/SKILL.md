---
name: prd-discovery
description: 当用户提出产品想法、新建 PRD 项目、梳理问题与目标/用户场景/备选方向/事实与假设，或填写《需求报告工作台》前 4 项检查时使用。通过 prd-workbench MCP 直连本机工作台写入事实与方向，并引导用户在网页确认。
---

# PRD 阶段 1：需求挖掘与方向取舍

> **字段契约**：完整类型与校验阈值见 [workbench-schema.md](../../references/workbench-schema.md)。

## 1. 连接与绑定项目
1. 调用 `workbench_health` 确认本机工作台（默认 `http://127.0.0.1:8765`）在线。
2. 当前目录未绑定项目时，调用 `workbench_list_projects` 询问要接管哪个已有项目，或调用 `workbench_create_project`（携带 `workspace_dir` 自动写入 `.prd-workbench/link.json`）新建项目。
3. 所有状态直接通过 `workbench_mutate_project` 写入工作台，保证网页端与状态机单一数据源一致。

## 2. 写入映射（覆盖十项检查 #1–#4）

| 检查项 | 操作 | 精确路径 / 集合 | 最小合法结构与约束 |
| :--- | :--- | :--- | :--- |
| #1 问题与改变 | `set_field` | `2_product_overview.one_liner` | 一句话目标（>= 6 字） |
| #1 问题与改变 | `set_field` | `2_product_overview.prd.problem` / `outcome` | 具体困难与可观察改变（各 >= 3 字） |
| #2 用户与场景 | `set_field` | `2_product_overview.prd.scenario` | 触发场景与现状（>= 3 字） |
| #2 用户与场景 | `set_field` | `project_meta.project_profile` | `{"commercial_nature":"commercial\|internal_tool\|personal_script","interaction_form":"gui_app\|cli_tool\|library_or_pipeline"}` |
| #2 用户与场景 | `upsert_item` | `3_stakeholders_and_personas` | `{"id":"PER-01","name":"...","held_roles":["end_user"],"pain_points":["..."],"goals":["..."]}`（`commercial` 项目须含 `payer` 角色） |
| #3 方向与取舍 | `set_field` | `2_product_overview.prd.directions` | 数组，每项严格 5 键：`name, approach, benefit, cost, risk`（仅 1 条时同步填 `single_reason` >= 4 字） |
| #3 方向与取舍 | `set_field` | `2_product_overview.prd.selected_direction` / `selection_reason` | 须待用户选定方向后再填；`selected_direction` 与候选 `name` 一致，`selection_reason` >= 4 字 |
| #4 事实与假设 | `set_field` | `2_product_overview.prd.evidence` | 仅记录核实过的事实与来源（>= 3 字） |
| #4 事实与假设 | `upsert_item` | `open_questions_and_assumptions` | `{"id":"OQ-01","item":"...","status":"confirmed\|assumed_with_risk","impact":"...","blocks_p0":false}`（键名必须为 `item`，保留假设必填 `impact` >= 4 字） |

## 3. 访谈与范围边界
- 信息不足时，每次只问 1 个最影响方向判断的问题；用户已有明确结论时直接写入并推进。
- 严格区分事实与推断：用户确认过的事实写入 `evidence`，未证实推断写入 `open_questions_and_assumptions` 并标 `assumed_with_risk`。
- 本阶段聚焦问题、用户、方向与事实，暂不展开页面细节、技术栈或接口字段。

## 4. 阶段收口：人工网页确认
1. 调用 `workbench_get_project(summary_only: true)` 核对前 4 项是否存在字段缺口；有缺口先补齐。
2. 向用户输出精简「事实与方向确认卡」（目标 / 困难 / 场景 / 选定方向与代价 / 事实与保留假设）。
3. 引导用户在浏览器打开 `http://127.0.0.1:8765` → **报告 → 事实与方向** 点击「确认事实与方向」（拍板接口仅在网页端开放，MCP 不代为确认）。
4. 待 `workbench_get_project(summary_only: true)` 返回 `human_confirmed === true` 后，再转入 `prd-compiler`。
