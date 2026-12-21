# PRD Workbench Kit v2.1

直连本机《需求报告工作台 v1.6.0》（默认 `http://127.0.0.1:8765`）的 Agent 协议插件。采用 **MCP 桥接 + 3 阶段说明书 Skill + 4 位独立盲审代理 + 生命周期门禁 Hooks** 四层结构，零第三方依赖（仅需 Node.js >= 18）。

> **架构与边界说明**：本目录为开源插件协议壳子，负责把 AI 宿主（WorkBuddy / CodeBuddy / Claude Code 等）安全接入本地运行的《需求报告工作台》后端服务，不包含工作台后端源码或任何业务数据。人工拍板接口（`confirm_prd` / `finish_prd` / `confirm_audit_import` / `sign_risk`）仅在工作台网页端开放，MCP 工具层物理屏蔽，防止 AI 越权代人确认。

## 组件一览

| 层级 | 文件 | 职责 |
| :--- | :--- | :--- |
| **MCP 桥接（确定性执行层）** | [mcp/workbench-mcp-server.mjs](./mcp/workbench-mcp-server.mjs)<br>[mcp/workbench-client.mjs](./mcp/workbench-client.mjs)<br>[.mcp.json](./.mcp.json) | 暴露 9 个工具（探活、列项目、目录绑定、建项目、读状态、原子写入、签发盲审包、暂存审核回执、导出四件套）；内置默认账本裁剪、`upsert_item` 防局部覆盖丢字段守卫、多代理盲审缺陷确定性去重编号与发包存根自动绑定、串行消息队列 |
| **强模板契约（渐进式披露）** | [references/workbench-schema.md](./references/workbench-schema.md) | 12 模块精确字段名、最小长度阈值、集合条目 JSON 模板、`location` 路径规范与 `P0/P1/P2` 分级定义 |
| **3 阶段操作说明书（Skills）** | [skills/prd-discovery/SKILL.md](./skills/prd-discovery/SKILL.md)<br>[skills/prd-compiler/SKILL.md](./skills/prd-compiler/SKILL.md)<br>[skills/prd-blind-audit/SKILL.md](./skills/prd-blind-audit/SKILL.md) | 阶段 1 需求挖掘与方向取舍（停在网页人工确认） → 阶段 2 规格编译至原生十项检查 `10/10` → 阶段 3 签发脱敏盲审包并回填暂存台 |
| **4 位独立盲审代理（Agents）** | [agents/prd-logic-auditor.md](./agents/prd-logic-auditor.md)<br>[agents/prd-edge-auditor.md](./agents/prd-edge-auditor.md)<br>[agents/prd-feasibility-auditor.md](./agents/prd-feasibility-auditor.md)<br>[agents/prd-acceptance-auditor.md](./agents/prd-acceptance-auditor.md) | 隔离主对话上下文并行审快照；统一 `model: inherit`、`disallowedTools: Write, Edit, Bash` 与置信度 `>= 80` 硬过滤 |
| **生命周期门禁（Hooks）** | [hooks/hooks.json](./hooks/hooks.json)<br>[hooks/session-start.mjs](./hooks/session-start.mjs)<br>[hooks/post-tool-trace.mjs](./hooks/post-tool-trace.mjs)<br>[hooks/stop-gate.mjs](./hooks/stop-gate.mjs) | 未绑定项目零注入/零拦截；`PostToolUse` 仅在写状态 MCP 调用后同步快照；`Stop` 采用标准 `decision: "block"`（兼容 Antigravity `decision: "continue"`），阻止十项未齐或仍有未闭环 P0/P1 缺陷时提前收工 |

## 安装与使用

1. 启动本地《需求报告工作台 v1.6.0》（确认 `http://127.0.0.1:8765` 可访问；如需自定义地址，设置环境变量 `PRD_WORKBENCH_URL`）。
2. 将本目录下载到本地，在支持 CodeBuddy / WorkBuddy 插件协议的客户端中执行：
   ```text
   /plugin marketplace add <本地 prd-workbench-kit 目录路径>
   /plugin install prd-workbench-kit@prd-workbench-marketplace --scope project
   /reload-plugins
   ```
3. 常用指令示例：
   - 探活：「调用 `workbench_health` 查看本地工作台当前项目。」
   - 阶段 1：「用 `prd-discovery` 在工作台新建一个 PRD 项目，逐步明确需求。」
   - 阶段 3：「对项目 `<project_id>` 执行 `prd-blind-audit`，派 4 位盲审代理并行审查并推回审核暂存台。」

## 许可协议

MIT License · Author: `ATrainygit`
