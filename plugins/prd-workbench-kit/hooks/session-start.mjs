#!/usr/bin/env node
/**
 * SessionStart Hook v2.1（直连《需求报告工作台 v1.6.0》）
 * - 未绑定目录（无 .prd-workbench/link.json）：零注入。
 * - 已绑定目录：实时拉取工作台十项检查进度、人工确认态与未闭环 P0/P1 数，仅注入 1 行客观状态。
 */

import { readWorkspaceLink, summarizeBundle, wbFetch } from "../mcp/workbench-client.mjs";

async function readStdinJson() {
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) raw += chunk;
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function isAntigravityPayload(input) {
  return Boolean(input && ("conversationId" in input || "workspacePaths" in input));
}

async function main() {
  const input = await readStdinJson();
  const cwd = input.cwd || (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || process.cwd();
  const link = readWorkspaceLink(cwd);

  if (!link) {
    process.stdout.write("{}\n");
    return;
  }

  let ctx;
  try {
    if (link.workbench_url && !process.env.PRD_WORKBENCH_URL) {
      process.env.PRD_WORKBENCH_URL = link.workbench_url;
    }
    const bundle = await wbFetch(`/api/projects/${encodeURIComponent(link.project_id)}`, { timeoutMs: 2500 });
    const s = summarizeBundle(bundle);
    const confirmLabel = s.human_confirmed ? "已人工确认" : "待用户在网页确认";
    ctx =
      `[PRD 工作台已连接] 项目：${s.name} (${s.project_id})｜十项检查：${s.prd_checklist_passed || "未启用PRD"}｜` +
      `事实方向：${confirmLabel}｜未闭环 P0/P1：${s.open_p0_p1_issues}｜网页：${s.workbench_url}`;
  } catch {
    ctx =
      `[PRD 工作台未连接] 目录已绑定项目 ${link.project_id}，本机服务暂未响应；` +
      `请先启动《需求报告工作台》后再调用 prd-workbench MCP。`;
  }

  if (isAntigravityPayload(input)) {
    process.stdout.write(
      JSON.stringify({
        injectSteps: [{ systemMessage: { systemMessage: ctx } }],
      }) + "\n"
    );
    return;
  }

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: ctx,
      },
    }) + "\n"
  );
}

main().catch(() => {
  process.stdout.write("{}\n");
});
