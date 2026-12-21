---
name: prd-blind-audit
description: 当用户要求对《需求报告工作台》项目执行盲审、独立评审、挑刺审查、回填审核暂存台，或在正式导出四件套（FORMAL_RELEASE）前完成多维度审查时使用。签发脱敏盲审包，并行调度 4 位独立盲审代理，汇总结果自动推回工作台审核暂存台。
---

# PRD 阶段 3：四专家并行盲审与暂存回填

> **分级与定位契约**：`P0/P1/P2` 定义与 `location` 路径格式见 [workbench-schema.md](../../references/workbench-schema.md)。

## 执行流程

### Step 1：从工作台签发盲审包
1. 调用 `workbench_issue_audit_packet`：
   - 传 `audit_type`（`"scope_review"` 或 `"final_review"`；合并范围审时传 `covers_scope_review: true` 与用户批准的 `merge_rationale` >= 4 字）。
   - 若返回 `ERR_OUTBOUND_NOT_AUTHORIZED`：引导用户在浏览器工作台审核页点击一次「批准外发通道」，批准后重试。
2. 从返回结果提取 `packet.audit_packet_id` 与 `packet.packet_markdown`。

### Step 2：同一轮并行派发 4 位独立盲审代理
仅将 `packet.packet_markdown` 中的待审规格快照（不附带主对话历史、辩护解释或内部评分，以保持盲审独立性）同时派发给以下 4 位子代理：
1. `prd-logic-auditor`：核查问题定义、方向取舍、未选方案冲突与事实假设混淆。
2. `prd-edge-auditor`：核查 P0 主路径断链、引用失效与异常恢复漏洞。
3. `prd-feasibility-auditor`：核查可行路径支撑度、隐形数据外发与风险验证缺口。
4. `prd-acceptance-auditor`：核查成功标准可观测性、正常/异常用例与交接完整性。

### Step 3：推回工作台审核暂存台（确定性拼装）
1. 收集 4 位子代理返回的 JSON 数组，合并为一个扁平 `issues` 数组（每项保留 `severity`、`location`、`linked_feature_id`、`critique`、`suggestion`）。
2. 调用 `workbench_stage_audit_import`：
   - 传 `expected_packet_id: packet.audit_packet_id` 与 `issues`（若 4 位均无缺陷返回空数组，同时显式传 `zero_issues_confirmed: true`）。
   - MCP 服务端会自动完成去重、顺序编号 `AUD-01..N` 并从本地发包存根精确填入 5 个防篡改字段，避免手抄指纹出错。

### Step 4：人工核对入库与正式导出
1. 向用户输出精简缺陷汇总表（编号 / 级别 / 位置 / 问题 / 建议）。
2. 引导用户在浏览器工作台（`http://127.0.0.1:8765`）审核页核对后点击「确认入库」。
3. 若存在 P0/P1 缺陷，逐条修订规格并复审直至全部闭环；全部有效审核齐备且无阻塞项后，调用 `workbench_export_package(release_grade: "FORMAL_RELEASE")` 输出正式四件套。
