# 《需求报告工作台 v1.6.0》1.2-prd1 字段契约与强模板

所有写入均通过 `workbench_mutate_project` 提交。更新已有集合条目（`upsert_item`）时，MCP 会拦截遗漏的已有非空字段；如需清空某字段请显式传 `""` 或 `[]`。

> 通用约束：文本字段不得使用占位词（`待定`、`待补`、`待确认`、`未知`、`无`、`暂无`、`TBD`、`TODO`、`N/A`、`needs_clarification`、`unknown`、`none`）。

---

## 一、阶段 1 字段模板（十项检查 #1–#4）

### 1. 标量与对象字段（`set_field`）

| 检查项 | 精确 `path` | 类型与最小长度 / 校验规则 |
| :--- | :--- | :--- |
| #1 问题与改变 | `2_product_overview.one_liner` | 字符串，>= 6 字 |
| #1 问题与改变 | `2_product_overview.prd.problem` | 字符串，>= 3 字 |
| #1 问题与改变 | `2_product_overview.prd.outcome` | 字符串，>= 3 字 |
| #2 用户与场景 | `2_product_overview.prd.scenario` | 字符串，>= 3 字 |
| #2 用户与场景 | `project_meta.project_profile` | 仅含 2 键：`{"commercial_nature": "commercial"\|"internal_tool"\|"personal_script", "interaction_form": "gui_app"\|"cli_tool"\|"library_or_pipeline"}` |
| #3 方向与取舍 | `2_product_overview.prd.directions` | 数组；每项仅含 5 个文本键：`name, approach, benefit, cost, risk`（`name`、`approach` 各自唯一） |
| #3 方向与取舍 | `2_product_overview.prd.selected_direction` | 字符串，与某候选的 `name` 一致（须待用户选定后填） |
| #3 方向与取舍 | `2_product_overview.prd.selection_reason` | 字符串，>= 4 字 |
| #3 方向与取舍 | `2_product_overview.prd.single_reason` | 字符串，>= 4 字（仅 1 个候选方向时必填） |
| #4 事实与假设 | `2_product_overview.prd.evidence` | 字符串，>= 3 字（仅写经核实的事实及来源） |

### 2. 集合条目（`upsert_item`）

**使用者画像**（`collection: "3_stakeholders_and_personas"`）：
```json
{
  "id": "PER-01",
  "name": "具体使用者名称",
  "held_roles": ["end_user"],
  "pain_points": ["具体痛点"],
  "goals": ["具体目标"]
}
```
- 至少 1 位角色包含 `"end_user"`；当 `commercial_nature === "commercial"` 时，至少 1 位角色包含 `"payer"`。

**未决事项与假设**（`collection: "open_questions_and_assumptions"`）：
```json
{
  "id": "OQ-01",
  "item": "具体假设或已确认事项正文（键名必须为 item，>= 2 字）",
  "status": "confirmed",
  "impact": "若 status 为 assumed_with_risk 时必填（>= 4 字）",
  "blocks_p0": false
}
```
- `status` 仅允许 `"confirmed"` 或 `"assumed_with_risk"`。
- `blocks_p0` 必须澄清至 `false`，否则阻塞人工确认。

---

## 二、阶段 2 字段模板（十项检查 #5–#10）

### 1. 标量与数组字段（`set_field`）

| 检查项 | 精确 `path` | 类型与最小长度 / 校验规则 |
| :--- | :--- | :--- |
| #5 首版范围 | `4_scope_and_negative_boundaries.mvp_core_loop` | 字符串，>= 6 字 |
| #5 首版范围 | `4_scope_and_negative_boundaries.out_of_scope_redlines` | 字符串数组，>= 1 条，每条 >= 4 字 |
| #7 可行与数据 | `2_product_overview.prd.feasibility` | 字符串，>= 6 字 |
| #7 可行与数据 | `2_product_overview.prd.data_boundary` | 字符串，>= 6 字（涉及文件/外部/个人数据读写、上传或传输时必填） |
| #8 风险与退路 | `2_product_overview.prd.risk_item` | 字符串，>= 3 字 |
| #8 风险与退路 | `2_product_overview.prd.risk_plan` | 字符串，>= 6 字（验证办法 + 失败退路） |
| #9 验收标准 | `1_delivery_contract.success_criteria` | 字符串，>= 4 字（避免无数值/无状态谓词的模糊词，如“体验友好”“响应迅速”） |
| #10 阶段交接 | `12_milestones_and_verification.next_action` | 字符串，>= 4 字 |
| #10 阶段交接 | `12_milestones_and_verification.handoff_to` | 字符串，>= 2 字 |
| #10 阶段交接 | `12_milestones_and_verification.milestone` | 字符串，>= 4 字 |
| #10 阶段交接 | `12_milestones_and_verification.stage_check` | 字符串，>= 4 字 |

### 2. 集合条目（`upsert_item`）

**P0 功能需求**（`collection: "5_functional_requirements"`）：
```json
{
  "id": "FEAT-01",
  "name": "功能名称",
  "priority": "P0",
  "actor_persona_ids": ["PER-01"],
  "page_ids": ["PAGE-01"],
  "flow_ids": ["FLOW-01"],
  "data_contract_ids": [],
  "io_signature": {
    "entrypoint": "触发入口",
    "inputs": "输入数据或操作",
    "normal_output": "正常可见结果",
    "error_returns": "失败时的错误返回"
  },
  "failure_handling": "失败时原数据保护与恢复步骤（>= 4 字）",
  "acceptance_assertions": [
    {
      "case_id": "AC-01",
      "kind": "normal",
      "given_input": "具体输入条件（>= 3 字）",
      "expected_result": "可观察预期结果（>= 3 字）",
      "verify_command_or_method": "复测检查方法（>= 3 字）"
    },
    {
      "case_id": "AC-02",
      "kind": "exception",
      "given_input": "具体异常触发条件（>= 3 字）",
      "expected_result": "异常后状态与恢复结果（>= 3 字）",
      "verify_command_or_method": "复测检查方法（>= 3 字）"
    }
  ]
}
```
- `priority === "P0"` 建议 1–5 个；达到 6 个会触发范围膨胀风险，须用户在网页签字放行。
- `page_ids`：当 `interaction_form === "gui_app"` 时必填并指向 `6_structure_and_pages`；CLI/库项目留空 `[]`。
- `acceptance_assertions[].kind` 仅允许 `"normal"` 或 `"exception"`（不要写成 `"error"`）；每个 P0 功能必须同时至少包含 1 条 `normal` 和 1 条 `exception`，且 `case_id` 唯一。

**页面/子模块结构**（`collection: "6_structure_and_pages"`，仅 `gui_app` 必填）：
```json
{
  "id": "PAGE-01",
  "name": "页面名称",
  "purpose": "页面用途",
  "key_elements": ["关键控件或信息块"]
}
```

**核心业务流与异常分支**（`collection: "7_user_flows_and_edge_cases"`，必填非空）：
```json
{
  "id": "FLOW-01",
  "name": "核心流程名称",
  "happy_path_steps": ["步骤1（>= 3 字）", "步骤2（>= 3 字）"],
  "edge_cases": [
    {
      "trigger": "异常触发条件（>= 3 字）",
      "system_response": "系统响应与恢复行为（>= 3 字）"
    }
  ]
}
```
- `edge_cases` 至少 1 条（2 条及以上可避免低覆盖提醒）。

**数据实体（按需）**（`collection: "8_data_schema_and_contracts.entities"`，仅当 P0 的 `data_contract_ids` 引用时必填）：
```json
{
  "id": "ENT-01",
  "name": "实体名称",
  "source_boundary": "来源与存储边界（如仅本地 SQLite）",
  "key_fields": ["field_a", "field_b"],
  "validation_rule": "校验、去重或状态流转规则"
}
```

---

## 三、盲审缺陷 `location` 与分级契约（阶段 3）

### 1. `location` 精确格式（用于工作台自动追踪修复提交）
- 集合条目：`5_functional_requirements[FEAT-01].failure_handling`、`7_user_flows_and_edge_cases[FLOW-01].edge_cases`、`open_questions_and_assumptions[OQ-01]`
- 模块字段：`2_product_overview.prd.selected_direction`、`4_scope_and_negative_boundaries.out_of_scope_redlines`、`12_milestones_and_verification.stage_check`

### 2. `severity` 分级定义
- **`P0`（阻断发布）**：核心逻辑自相矛盾、功能或实现路径违反负向边界/隐私红线、P0 引用断链或主路径不可达、失败会损坏原数据且无恢复规则、验收用例完全不可复测。
- **`P1`（阻断发布）**：重要异常分支遗漏、保留假设缺少影响评估、数据来源/去向与限制不清、交接条件不足导致下游无法直接开工。
- **`P2`（非阻断建议）**：表述可更精炼或次要边界可补强，不影响首版正确交付。
