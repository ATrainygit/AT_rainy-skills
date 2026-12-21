---
name: prd-compiler
description: 当《需求报告工作台》项目的事实与方向已由用户确认，需要补齐首版范围、P0 功能、核心业务流与异常恢复、可行性与数据边界、风险验证、验收用例和阶段交接，或将十项检查补齐至 10/10 并导出草稿四件套时使用。
---

# PRD 阶段 2：规格编译与草稿导出

> **字段契约**：提交集合条目（尤其是 `5_functional_requirements`、`6_structure_and_pages`、`7_user_flows_and_edge_cases`）前，先查阅 [workbench-schema.md](../../references/workbench-schema.md) 获取精确键名与校验阈值。

## 1. 准入校验
1. 调用 `workbench_get_project(summary_only: true)` 检查状态。
2. 若 `human_confirmed !== true`，暂停编译并提示用户先在浏览器（`http://127.0.0.1:8765`）点击「确认事实与方向」。

## 2. 写入映射（覆盖十项检查 #5–#10）

| 检查项 | 操作 | 精确路径 / 集合 | 必填要点 |
| :--- | :--- | :--- | :--- |
| #5 首版范围 | `set_field` | `4_scope_and_negative_boundaries.mvp_core_loop` | 首版最小闭环（>= 6 字） |
| #5 首版范围 | `set_field` | `4_scope_and_negative_boundaries.out_of_scope_redlines` | 至少 1 条负向边界（每条 >= 4 字） |
| #5 & #6 功能 | `upsert_item` | `5_functional_requirements` | 含 `id`、`name`、`priority: "P0"`、`actor_persona_ids`、`flow_ids`、`page_ids`（`gui_app` 必填）、`io_signature`、`failure_handling`、`acceptance_assertions`（正常 `normal` + 异常 `exception` 各 >= 1 条）。P0 控制在 1–5 个，>= 6 个须用户在网页签字放行 |
| #6 核心流程 | `upsert_item` | `7_user_flows_and_edge_cases` | 含 `id`、`name`、`happy_path_steps`（字符串数组）、`edge_cases`（`[{trigger, system_response}]`） |
| #6 界面结构 | `upsert_item` | `6_structure_and_pages` | 仅 `interaction_form === "gui_app"` 时必填：含 `id`、`name`、`purpose`、`key_elements` |
| #7 可行与数据 | `set_field` | `2_product_overview.prd.feasibility` / `data_boundary` | 最短可行路径（>= 6 字）；凡涉及文件/外部/个人数据读写或外发，必填 `data_boundary`（>= 6 字）；如引用 `data_contract_ids`，同步补 `8_data_schema_and_contracts.entities` |
| #8 风险与退路 | `set_field` | `2_product_overview.prd.risk_item` / `risk_plan` | 关键待验证风险（>= 3 字）+ 验证办法与失败退路（>= 6 字） |
| #9 验收标准 | `set_field` | `1_delivery_contract.success_criteria` | 可观察成功标准（>= 4 字，避免无数值/无状态谓词的模糊词） |
| #10 阶段交接 | `set_field` | `12_milestones_and_verification.next_action` / `handoff_to` / `milestone` / `stage_check` | 写清下一步前提、接手方、阶段成果、继续/暂停判据（不虚构工期） |

## 3. 闭环校验与草稿导出
1. 每次写入后调用 `workbench_get_project(summary_only: true)` 读取工作台返回的实时 `prd_checklist_passed` 与 `blockers`。
2. 逐条消除 `blockers`，直至 **`prd_checklist_passed === "10/10"`**。
3. 如用户需要预览交付物，调用 `workbench_export_package(release_grade: "DRAFT")` 生成草稿四件套；正式发布前转入 `prd-blind-audit` 完成独立盲审。
