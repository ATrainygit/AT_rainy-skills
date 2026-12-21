#!/usr/bin/env node
/**
 * 需求报告工作台 v1.6.0 标准 MCP 服务器（stdio JSON-RPC 2.0，零第三方依赖）
 * - 工具层仅开放读写、盲审签发/暂存和导出，不暴露人工拍板接口
 * - 确定性守卫：upsert_item 防局部覆盖丢字段、4 份盲审结果确定性去重编号并绑定真实存根、state 裁剪内部账本、消息串行队列
 */

import { randomUUID } from "node:crypto";
import {
  compactProjectState,
  getWorkbenchBaseUrl,
  readWorkspaceLink,
  summarizeBundle,
  wbFetch,
  writeWorkspaceLink,
} from "./workbench-client.mjs";

const SERVER_INFO = {
  name: "prd-workbench-bridge",
  version: "2.1.0",
};

const REVIEW_KEYS = new Set([
  "needs_recheck",
  "dirty_upstream_source",
  "dirty_fields",
  "dirty_since_commit_id",
  "dirty_since_revision",
  "rechecked_at_commit_id",
  "rechecked_target_hash",
  "verified_upstream_commit_id",
  "verified_target_hash",
  "recheck_rationale",
]);

const HUMAN_ONLY_OPS = new Set(["mark_rechecked", "enable_prd"]);

const TOOLS = [
  {
    name: "workbench_health",
    description:
      "检查本机《需求报告工作台》(默认 http://127.0.0.1:8765) 连通性，返回版本号及项目列表摘要。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "workbench_list_projects",
    description: "列出工作台中的全部项目及其 project_id、名称和阶段。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "workbench_link_workspace",
    description: "将当前工作目录（写入 .prd-workbench/link.json）绑定到指定 project_id。",
    inputSchema: {
      type: "object",
      properties: {
        workspace_dir: { type: "string", description: "工作目录绝对路径，默认当前工作目录" },
        project_id: { type: "string", description: "工作台 project_id" },
      },
      required: ["project_id"],
      additionalProperties: false,
    },
  },
  {
    name: "workbench_create_project",
    description: "在工作台新建 1.2-prd1 项目；提供 workspace_dir 时同步写入 .prd-workbench/link.json。",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "项目名称" },
        one_liner: { type: "string", description: "一句话目标（可选）" },
        commercial_nature: {
          type: "string",
          enum: ["unknown", "commercial", "internal_tool", "personal_script"],
          description: "项目性质",
        },
        interaction_form: {
          type: "string",
          enum: ["unknown", "gui_app", "cli_tool", "library_or_pipeline"],
          description: "交互形态",
        },
        workspace_dir: { type: "string", description: "可选；提供时自动绑定 .prd-workbench/link.json" },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "workbench_get_project",
    description:
      "读取项目实时状态、十项检查结果与缺口列表。默认裁剪内部幂等账本以节省上下文。",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "工作台项目 ID（当前目录已绑定时可省略）" },
        workspace_dir: { type: "string", description: "可选，用于从 .prd-workbench/link.json 读取 project_id" },
        summary_only: { type: "boolean", description: "为 true 时仅返回精简摘要和十项检查" },
        include_internal_ledgers: {
          type: "boolean",
          description: "为 true 时保留 idempotency_records 等内部日志（默认 false）",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "workbench_mutate_project",
    description:
      "原子更新工作台业务字段或集合（自动携带 base_spec_revision 与 op_id）。支持 set_field / upsert_item / delete_item / set_phase；更新已有集合条目时自动拦截遗漏的非空旧字段。",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "工作台项目 ID（已绑定可省略）" },
        workspace_dir: { type: "string", description: "可选，用于读取绑定 project_id" },
        operations: {
          type: "array",
          description:
            "操作数组。set_field: {op, path, value}; upsert_item: {op, collection, item}; delete_item: {op, collection, object_id}; set_phase: {op, phase}。",
          items: { type: "object" },
        },
        note: { type: "string", description: "提交说明" },
      },
      required: ["operations"],
      additionalProperties: false,
    },
  },
  {
    name: "workbench_issue_audit_packet",
    description:
      "从工作台签发脱敏盲审包并登记本地发包存根，返回 audit_packet_id、双指纹与 packet_markdown。",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "工作台项目 ID（已绑定可省略）" },
        workspace_dir: { type: "string", description: "可选" },
        audit_type: {
          type: "string",
          enum: ["scope_review", "final_review"],
          description: "审核类型，默认 final_review",
        },
        covers_scope_review: {
          type: "boolean",
          description: "是否为合并范围审（仅 final_review 可为 true，需配 merge_rationale）",
        },
        merge_rationale: { type: "string", description: "合并范围审的理由（>=4 字）" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "workbench_stage_audit_import",
    description:
      "将盲审结果送入工作台审核暂存核对台。推荐传 expected_packet_id + issues（由服务端确定性去重、编号 AUD-01..N 并精确绑定发包存根），也兼容直接传完整 audit_reply_json。",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "工作台项目 ID（已绑定可省略）" },
        workspace_dir: { type: "string", description: "可选" },
        expected_packet_id: { type: "string", description: "对应的 audit_packet_id" },
        issues: {
          type: "array",
          description:
            "（推荐）汇总自多位盲审代理的原始缺陷对象数组，每项含 severity(P0|P1|P2)、location、linked_feature_id(string|null)、critique、suggestion。",
          items: { type: "object" },
        },
        zero_issues_confirmed: {
          type: "boolean",
          description: "当 issues 为空数组时，必须显式设为 true 才允许零缺陷暂存。",
        },
        audit_reply_json: {
          type: "object",
          description: "（兼容模式）已手工构造好的完整 audit_reply_v1.3 JSON 对象",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "workbench_export_package",
    description: "触发工作台导出四件套 Markdown 与 SHA-256 MANIFEST.json（DRAFT 或 FORMAL_RELEASE）。",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "工作台项目 ID（已绑定可省略）" },
        workspace_dir: { type: "string", description: "可选" },
        release_grade: {
          type: "string",
          enum: ["DRAFT", "FORMAL_RELEASE"],
          description: "导出等级：DRAFT 或 FORMAL_RELEASE",
        },
      },
      additionalProperties: false,
    },
  },
];

function resolveProjectId(args) {
  if (args?.project_id && String(args.project_id).trim()) {
    return String(args.project_id).trim();
  }
  const link = readWorkspaceLink(args?.workspace_dir || process.cwd());
  if (link?.project_id) return link.project_id;
  throw new Error(
    "未提供 project_id，且当前目录无 .prd-workbench/link.json。请先调用 workbench_list_projects 或 workbench_create_project。"
  );
}

function getByDotPath(obj, dotPath) {
  let cur = obj;
  for (const key of String(dotPath || "").split(".")) {
    if (!key) continue;
    if (!cur || typeof cur !== "object" || !(key in cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

function isNonEmptyValue(v) {
  if (v === null || v === undefined || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

function findOmittedKeys(before, after, prefix = "") {
  const omitted = [];
  if (!before || typeof before !== "object" || Array.isArray(before)) return omitted;
  if (!after || typeof after !== "object" || Array.isArray(after)) return omitted;
  for (const [k, v] of Object.entries(before)) {
    if (REVIEW_KEYS.has(k)) continue;
    const keyPath = prefix ? `${prefix}.${k}` : k;
    if (!(k in after)) {
      if (isNonEmptyValue(v)) omitted.push(keyPath);
    } else if (v && typeof v === "object" && !Array.isArray(v) && after[k] && typeof after[k] === "object" && !Array.isArray(after[k])) {
      omitted.push(...findOmittedKeys(v, after[k], keyPath));
    }
  }
  return omitted;
}

function guardMutations(currentDoc, operations) {
  if (!Array.isArray(operations)) {
    const err = new Error("operations 必须是数组。");
    err.errorCode = "ERR_INVALID_OPERATIONS";
    throw err;
  }
  for (const op of operations) {
    if (!op || typeof op !== "object") continue;
    if (HUMAN_ONLY_OPS.has(op.op)) {
      const err = new Error(`操作 ${op.op} 仅允许在工作台网页由人工提交。`);
      err.errorCode = "ERR_HUMAN_ONLY_OPERATION";
      throw err;
    }
    if (op.op === "upsert_item" && op.collection && op.item && typeof op.item === "object" && op.item.id) {
      const arr = getByDotPath(currentDoc, op.collection);
      if (Array.isArray(arr)) {
        const existing = arr.find((x) => x && typeof x === "object" && x.id === op.item.id);
        if (existing) {
          const omitted = findOmittedKeys(existing, op.item);
          if (omitted.length > 0) {
            const err = new Error(
              `upsert_item ${op.collection}[${op.item.id}] 遗漏了已有非空字段 [${omitted.join(", ")}]。为防静默清空，请合并保留原字段；若需清空请显式传 "" 或 []。`
            );
            err.errorCode = "ERR_PARTIAL_REPLACEMENT";
            throw err;
          }
        }
      }
    }
  }
}

function assembleAuditReply(doc, pid, args) {
  if (args.audit_reply_json && typeof args.audit_reply_json === "object") {
    return args.audit_reply_json;
  }
  if (!Array.isArray(args.issues)) {
    const err = new Error("请提供 issues 数组（配 expected_packet_id），或提供完整 audit_reply_json。");
    err.errorCode = "ERR_MISSING_AUDIT_ISSUES";
    throw err;
  }
  const pktId = String(args.expected_packet_id || "").trim();
  if (!pktId) {
    const err = new Error("使用 issues 模式时必须提供 expected_packet_id。");
    err.errorCode = "ERR_MISSING_PACKET_ID";
    throw err;
  }
  const stubs = doc?.governance_ledgers?.issued_audit_packets || [];
  const stub = stubs.find((s) => s && s.audit_packet_id === pktId);
  if (!stub) {
    const err = new Error(`未在当前项目找到发包存根 ${pktId}，请先调用 workbench_issue_audit_packet。`);
    err.errorCode = "ERR_UNKNOWN_AUDIT_PACKET_STUB";
    throw err;
  }

  const seenKeys = new Set();
  const normalized = [];
  for (let i = 0; i < args.issues.length; i++) {
    const raw = args.issues[i];
    if (!raw || typeof raw !== "object") {
      const err = new Error(`第 ${i + 1} 条缺陷不是合法对象。`);
      err.errorCode = "ERR_INVALID_AUDIT_ISSUE";
      throw err;
    }
    const severity = String(raw.severity || "").trim().toUpperCase();
    const critique = String(raw.critique || "").trim();
    const location = String(raw.location || "").trim() || "未注明位置";
    const suggestion = String(raw.suggestion || "").trim();
    const linked = raw.linked_feature_id === undefined || raw.linked_feature_id === "" ? null : raw.linked_feature_id;

    if (!["P0", "P1", "P2"].includes(severity) || !critique) {
      const err = new Error(`第 ${i + 1} 条缺陷缺少合法 severity(P0|P1|P2) 或 critique。`);
      err.errorCode = "ERR_INVALID_AUDIT_ISSUE";
      throw err;
    }
    if (linked !== null && typeof linked !== "string") {
      const err = new Error(`第 ${i + 1} 条缺陷的 linked_feature_id 必须是字符串或 null。`);
      err.errorCode = "ERR_INVALID_AUDIT_ISSUE";
      throw err;
    }

    const dedupKey = `${severity}|${location.toLowerCase()}|${critique.replace(/\s+/g, "").toLowerCase()}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    normalized.push({
      issue_id: `AUD-${String(normalized.length + 1).padStart(2, "0")}`,
      severity,
      location,
      linked_feature_id: linked,
      critique,
      suggestion,
    });
  }

  const zeroConfirmed = normalized.length === 0 ? args.zero_issues_confirmed === true : false;
  if (normalized.length === 0 && !zeroConfirmed) {
    const err = new Error("issues 为空时必须显式传 zero_issues_confirmed: true。");
    err.errorCode = "ERR_UNCONFIRMED_ZERO_ISSUES";
    throw err;
  }

  return {
    schema_version: "audit_reply_v1.3",
    project_id: stub.project_id || pid,
    audit_packet_id: stub.audit_packet_id,
    audit_type: stub.audit_type,
    target_scope_fingerprint: stub.target_scope_fingerprint,
    target_spec_fingerprint: stub.target_spec_fingerprint,
    zero_issues_confirmed: zeroConfirmed,
    issues: normalized,
  };
}

async function handleToolCall(name, args = {}) {
  switch (name) {
    case "workbench_health": {
      const policy = await wbFetch("/api/policy");
      const list = await wbFetch("/api/projects");
      return {
        ok: true,
        url: getWorkbenchBaseUrl(),
        version: policy.version,
        project_count: (list.projects || []).length,
        projects: (list.projects || []).map((p) => ({
          project_id: p.project_id,
          name: p.name,
          phase: p.phase,
        })),
      };
    }
    case "workbench_list_projects": {
      return await wbFetch("/api/projects");
    }
    case "workbench_link_workspace": {
      const pid = String(args.project_id).trim();
      const bundle = await wbFetch(`/api/projects/${encodeURIComponent(pid)}`);
      const summary = summarizeBundle(bundle);
      const link = writeWorkspaceLink(args.workspace_dir || process.cwd(), pid, summary.name || "");
      return { linked: true, link, summary };
    }
    case "workbench_create_project": {
      const bundle = await wbFetch("/api/projects", {
        method: "POST",
        body: {
          name: args.name,
          one_liner: args.one_liner || "",
          commercial_nature: args.commercial_nature || "unknown",
          interaction_form: args.interaction_form || "unknown",
        },
      });
      const summary = summarizeBundle(bundle);
      let link = null;
      if (args.workspace_dir) {
        link = writeWorkspaceLink(args.workspace_dir, summary.project_id, summary.name);
      }
      return { created: true, summary, link };
    }
    case "workbench_get_project": {
      const pid = resolveProjectId(args);
      const bundle = await wbFetch(`/api/projects/${encodeURIComponent(pid)}`);
      const summary = summarizeBundle(bundle);
      if (args.summary_only) {
        return { summary, prd_checklist: bundle.evaluation?.prd || null };
      }
      const rawState = bundle.state || bundle.doc;
      return {
        summary,
        prd_checklist: bundle.evaluation?.prd || null,
        state: args.include_internal_ledgers ? rawState : compactProjectState(rawState),
      };
    }
    case "workbench_mutate_project": {
      const pid = resolveProjectId(args);
      const current = await wbFetch(`/api/projects/${encodeURIComponent(pid)}`);
      const currentDoc = current.state || current.doc;
      guardMutations(currentDoc, args.operations);
      const rev = currentDoc?.project_meta?.spec_revision;
      const res = await wbFetch(`/api/projects/${encodeURIComponent(pid)}/mutate`, {
        method: "POST",
        body: {
          base_spec_revision: rev,
          op_id: `mcp_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
          operations: args.operations,
          note: args.note || "PRD 插件通过 MCP 同步写入",
        },
      });
      return {
        receipt: res.receipt,
        summary: summarizeBundle(res.bundle),
      };
    }
    case "workbench_issue_audit_packet": {
      const pid = resolveProjectId(args);
      const current = await wbFetch(`/api/projects/${encodeURIComponent(pid)}`);
      const rev = (current.state || current.doc)?.project_meta?.spec_revision;
      const res = await wbFetch(`/api/projects/${encodeURIComponent(pid)}/issue_audit_packet`, {
        method: "POST",
        body: {
          base_spec_revision: rev,
          op_id: `mcp_pkt_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
          audit_type: args.audit_type || "final_review",
          covers_scope_review: Boolean(args.covers_scope_review),
          merge_rationale: args.merge_rationale || "",
        },
      });
      const p = res.packet || {};
      const stub = p.stub || {};
      return {
        packet: {
          ...p,
          project_id: stub.project_id || pid,
          audit_type: stub.audit_type || args.audit_type || "final_review",
          target_scope_fingerprint: stub.target_scope_fingerprint,
          target_spec_fingerprint: stub.target_spec_fingerprint,
        },
        summary: summarizeBundle(res.bundle),
      };
    }
    case "workbench_stage_audit_import": {
      const pid = resolveProjectId(args);
      const current = await wbFetch(`/api/projects/${encodeURIComponent(pid)}`);
      const doc = current.state || current.doc;
      const replyObj = assembleAuditReply(doc, pid, args);
      const rawReplyText = "```json\n" + JSON.stringify(replyObj, null, 2) + "\n```";
      const res = await wbFetch(`/api/projects/${encodeURIComponent(pid)}/stage_audit_import`, {
        method: "POST",
        body: {
          raw_reply_text: rawReplyText,
          expected_packet_id: args.expected_packet_id || replyObj.audit_packet_id,
        },
      });
      return {
        staged: res.staged,
        assembled_issue_count: Array.isArray(replyObj.issues) ? replyObj.issues.length : 0,
        workbench_url: getWorkbenchBaseUrl(),
      };
    }
    case "workbench_export_package": {
      const pid = resolveProjectId(args);
      const current = await wbFetch(`/api/projects/${encodeURIComponent(pid)}`);
      const rev = (current.state || current.doc)?.project_meta?.spec_revision;
      const res = await wbFetch(`/api/projects/${encodeURIComponent(pid)}/export`, {
        method: "POST",
        body: {
          base_spec_revision: rev,
          op_id: `mcp_exp_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
          release_grade: args.release_grade || "DRAFT",
        },
      });
      return {
        export: res.export,
        summary: summarizeBundle(res.bundle),
      };
    }
    default:
      throw new Error(`未知工具: ${name}`);
  }
}

// --- 标准 MCP stdio JSON-RPC 2.0 传输（串行队列，兼容 NDJSON 与 Content-Length 帧） ---
let mode = "ndjson";

function sendJsonRpc(msg) {
  const payload = JSON.stringify(msg);
  if (mode === "lsp") {
    const len = Buffer.byteLength(payload, "utf8");
    process.stdout.write(`Content-Length: ${len}\r\n\r\n${payload}`);
  } else {
    process.stdout.write(payload + "\n");
  }
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== "object") return;
  const { id, method, params } = msg;

  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === "initialize") {
      sendJsonRpc({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
      return;
    }
    if (method === "ping") {
      sendJsonRpc({ jsonrpc: "2.0", id, result: {} });
      return;
    }
    if (method === "tools/list") {
      sendJsonRpc({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }
    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await handleToolCall(toolName, toolArgs);
        sendJsonRpc({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            isError: false,
          },
        });
      } catch (toolErr) {
        sendJsonRpc({
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  { error: toolErr.message, code: toolErr.errorCode || "ERR_TOOL" },
                  null,
                  2
                ),
              },
            ],
            isError: true,
          },
        });
      }
      return;
    }
    sendJsonRpc({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    sendJsonRpc({
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: err.message },
    });
  }
}

let queue = Promise.resolve();
function enqueueMessage(rawStr) {
  let parsed;
  try {
    parsed = JSON.parse(rawStr);
  } catch {
    return;
  }
  queue = queue.then(() => handleMessage(parsed)).catch(() => {});
}

let buffer = Buffer.alloc(0);

function drainBuffer() {
  while (buffer.length > 0) {
    const str = buffer.toString("utf8");
    if (str.startsWith("Content-Length:")) {
      mode = "lsp";
      const sep = buffer.indexOf("\r\n\r\n");
      if (sep === -1) return;
      const header = buffer.slice(0, sep).toString("utf8");
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        buffer = buffer.slice(sep + 4);
        continue;
      }
      const len = Number(m[1]);
      if (buffer.length < sep + 4 + len) return;
      const bodyStr = buffer.slice(sep + 4, sep + 4 + len).toString("utf8");
      buffer = buffer.slice(sep + 4 + len);
      enqueueMessage(bodyStr);
    } else {
      const nl = buffer.indexOf("\n");
      if (nl === -1) return;
      const line = buffer.slice(0, nl).toString("utf8").trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      enqueueMessage(line);
    }
  }
}

process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  drainBuffer();
});
process.stdin.resume();
