#!/usr/bin/env node
/**
 * 需求报告工作台 v1.6.0 HTTP 桥接客户端（零第三方依赖）
 * 只暴露读写、盲审发包/暂存和导出能力；人工拍板接口（confirm_prd / finish_prd / confirm_audit_import / sign_risk）
 * 仅在工作台网页端由人操作。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const CLOSED_ISSUE_STATUSES = new Set([
  "verified_fixed",
  "rejected_by_human",
  "deferred_out_of_scope",
]);

export function getWorkbenchBaseUrl() {
  return (process.env.PRD_WORKBENCH_URL || "http://127.0.0.1:8765").replace(/\/+$/, "");
}

export async function wbFetch(path, options = {}) {
  const baseUrl = getWorkbenchBaseUrl();
  const url = `${baseUrl}${path}`;
  const method = options.method || "GET";
  const headers = { Accept: "application/json" };
  let body;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(options.timeoutMs || 15000),
    });
  } catch (err) {
    throw new Error(
      `无法连接本地《需求报告工作台》(${baseUrl})：${err.message}。请先启动本地《需求报告工作台》服务。`
    );
  }

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(
      `端口 ${baseUrl} 返回了非 JSON 页面（HTTP ${res.status}），可能被其他本地服务占用。请关闭冲突服务后再启动《需求报告工作台》。`
    );
  }

  if (!res.ok) {
    const code = json.error_code || `HTTP_${res.status}`;
    const msg = json.message || json.error || text.slice(0, 200);
    const err = new Error(`[${code}] ${msg}`);
    err.status = res.status;
    err.errorCode = code;
    err.detail = json.detail;
    throw err;
  }
  return json;
}

export function readWorkspaceLink(workspaceDir) {
  const linkPath = join(resolve(workspaceDir), ".prd-workbench", "link.json");
  if (!existsSync(linkPath)) return null;
  try {
    const data = JSON.parse(readFileSync(linkPath, "utf8"));
    if (data && typeof data.project_id === "string" && data.project_id.trim()) {
      return { ...data, linkPath };
    }
  } catch {}
  return null;
}

export function writeWorkspaceLink(workspaceDir, projectId, projectName = "") {
  const baseDir = join(resolve(workspaceDir), ".prd-workbench");
  mkdirSync(baseDir, { recursive: true });
  const linkPath = join(baseDir, "link.json");
  const payload = {
    project_id: projectId,
    project_name: projectName,
    workbench_url: getWorkbenchBaseUrl(),
    linked_at: new Date().toISOString(),
  };
  writeFileSync(linkPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  return { ...payload, linkPath };
}

export function compactProjectState(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const copy = structuredClone(doc);
  if (copy.governance_ledgers && typeof copy.governance_ledgers === "object") {
    const idem = copy.governance_ledgers.idempotency_records;
    if (idem && typeof idem === "object") {
      copy.governance_ledgers.idempotency_records_count = Object.keys(idem).length;
      delete copy.governance_ledgers.idempotency_records;
    }
  }
  if (copy.project_meta?.token_ledger && typeof copy.project_meta.token_ledger === "object") {
    const log = copy.project_meta.token_ledger.turn_requests_log;
    if (Array.isArray(log)) {
      copy.project_meta.token_ledger.turn_requests_count = log.length;
      delete copy.project_meta.token_ledger.turn_requests_log;
    }
  }
  return copy;
}

export function summarizeBundle(bundle) {
  const doc = bundle.state || bundle.doc || {};
  const meta = doc.project_meta || {};
  const ev = bundle.evaluation || {};
  const prdChecklist = ev.prd || ev.prd_checklist || ev.checklist || null;

  // 优先读取工作台后端 formal_release_gate 算出的权威未闭环 P0/P1 列表（含复验有效性检查），
  // 缺失时回退到 issue_ledger.lifecycle_status（非已结状态）。
  const gateUnresolved = ev.formal_release_gate?.unresolved_blocking_issues;
  let unresolvedBlockingIssues;
  if (Array.isArray(gateUnresolved)) {
    unresolvedBlockingIssues = gateUnresolved;
  } else {
    unresolvedBlockingIssues = (doc.governance_ledgers?.issue_ledger || [])
      .filter(
        (i) =>
          i &&
          (i.severity === "P0" || i.severity === "P1") &&
          !CLOSED_ISSUE_STATUSES.has(i.lifecycle_status || "open")
      )
      .map((i) => `${i.ledger_issue_uid || i.raw_issue_id || "ISSUE"}(${i.lifecycle_status || "open"})`);
  }

  return {
    project_id: meta.project_id,
    name: meta.name,
    phase: meta.phase,
    spec_revision: meta.spec_revision,
    commit_id: meta.commit_id,
    spec_fingerprint: meta.spec_fingerprint,
    scope_fingerprint: meta.scope_fingerprint,
    prd_checklist_passed: prdChecklist ? `${prdChecklist.passed}/${prdChecklist.rows?.length || 10}` : null,
    prd_ready: prdChecklist ? Boolean(prdChecklist.ready) : null,
    human_confirmed: prdChecklist ? Boolean(prdChecklist.confirmed) : false,
    prd_finished: prdChecklist ? Boolean(prdChecklist.finished) : false,
    open_p0_p1_issues: unresolvedBlockingIssues.length,
    unresolved_blocking_issues: unresolvedBlockingIssues.slice(0, 10),
    blockers: (ev.hard_blockers || ev.blockers || []).slice(0, 15),
    workbench_url: getWorkbenchBaseUrl(),
  };
}
