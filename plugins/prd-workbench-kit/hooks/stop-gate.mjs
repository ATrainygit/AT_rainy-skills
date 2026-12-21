#!/usr/bin/env node
/**
 * Stop Hook v2.1（直连《需求报告工作台 v1.6.0》原生十项检查与审核台账）
 * 协议对齐 CodeBuddy / Claude Code 官方 Stop 规范（decision: "block" + reason）及 Antigravity 规范（decision: "continue" + reason）：
 * 1. 防死循环：stop_hook_active === true 或 continuationActive === true 立即放行（返回 {}）。
 * 2. 零误伤：非绑定目录（无 .prd-workbench/link.json）立即放行。
 * 3. 防卡死提问：人工尚未确认事实与方向（human_confirmed === false）时放行，便于用户在网页点击确认。
 * 4. 真实门禁拦截：已确认后若十项未满 10/10 或存在未闭环 P0/P1 缺陷，返回标准 block 决策并将具体缺口喂回模型继续补齐。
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

function isAntigravityStopPayload(input) {
  return Boolean(
    input &&
      ("continuationActive" in input || "executionNum" in input || "terminationReason" in input)
  );
}

async function main() {
  const input = await readStdinJson();

  if (input.stop_hook_active === true || input.continuationActive === true) {
    process.stdout.write("{}\n");
    return;
  }

  const cwd = input.cwd || (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || process.cwd();
  const link = readWorkspaceLink(cwd);
  if (!link) {
    process.stdout.write("{}\n");
    return;
  }

  if (link.workbench_url && !process.env.PRD_WORKBENCH_URL) {
    process.env.PRD_WORKBENCH_URL = link.workbench_url;
  }

  let s;
  try {
    const bundle = await wbFetch(`/api/projects/${encodeURIComponent(link.project_id)}`, { timeoutMs: 2500 });
    s = summarizeBundle(bundle);
  } catch {
    process.stdout.write("{}\n");
    return;
  }

  // 等待用户在浏览器工作台确认事实与方向时放行
  if (!s.human_confirmed) {
    process.stdout.write("{}\n");
    return;
  }

  const reasons = [];
  if (s.prd_ready === false) {
    const top = (s.blockers || [])
      .slice(0, 5)
      .map((b) => `- [${b.code}] ${b.location}: ${b.message}`)
      .join("\n");
    reasons.push(`工作台十项检查当前 ${s.prd_checklist_passed}，尚有缺口：\n${top}`);
  }
  if (s.open_p0_p1_issues > 0) {
    const list = (s.unresolved_blocking_issues || []).join("、");
    reasons.push(
      `审核台账尚有 ${s.open_p0_p1_issues} 条未闭环 P0/P1 缺陷${list ? `（${list}）` : ""}，请先处理并完成复验。`
    );
  }

  if (reasons.length > 0) {
    const decision = isAntigravityStopPayload(input) ? "continue" : "block";
    process.stdout.write(
      JSON.stringify({
        decision,
        reason: `[PRD 工作台门禁拦截]\n${reasons.join("\n")}`,
      }) + "\n"
    );
    return;
  }

  process.stdout.write("{}\n");
}

main().catch(() => {
  process.stdout.write("{}\n");
});
