#!/usr/bin/env node
/**
 * PostToolUse Hook v2.1（直连《需求报告工作台 v1.6.0》）
 * 仅在产生状态变更的工作台 MCP 写操作后触发，同步快照至 .prd-workbench/status.json
 * 并追加 .prd-workbench/trace.jsonl 审计日志。
 */

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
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

async function main() {
  const input = await readStdinJson();
  const cwd = input.cwd || (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || process.cwd();
  const link = readWorkspaceLink(cwd);

  if (!link) {
    process.stdout.write("{}\n");
    return;
  }

  if (link.workbench_url && !process.env.PRD_WORKBENCH_URL) {
    process.env.PRD_WORKBENCH_URL = link.workbench_url;
  }

  const baseDir = join(resolve(cwd), ".prd-workbench");
  mkdirSync(baseDir, { recursive: true });
  const now = new Date().toISOString();

  try {
    const bundle = await wbFetch(`/api/projects/${encodeURIComponent(link.project_id)}`, { timeoutMs: 2500 });
    const summary = summarizeBundle(bundle);
    writeFileSync(
      join(baseDir, "status.json"),
      JSON.stringify({ updated_at: now, ...summary }, null, 2) + "\n",
      "utf8"
    );
    appendFileSync(
      join(baseDir, "trace.jsonl"),
      JSON.stringify({
        ts: now,
        event: "PostToolUse",
        tool: input.tool_name || input.toolName || input.toolCall?.name || "unknown",
        project_id: summary.project_id,
        spec_revision: summary.spec_revision,
        passed: summary.prd_checklist_passed,
        human_confirmed: summary.human_confirmed,
        open_p0_p1: summary.open_p0_p1_issues,
      }) + "\n",
      "utf8"
    );
  } catch {
    // 工作台未启动时 fail-open，不阻塞会话
  }

  process.stdout.write("{}\n");
}

main().catch(() => {
  process.stdout.write("{}\n");
});
