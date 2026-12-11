"use strict";

const { createHash } = require("node:crypto");

const SCHEMA = "rainskills.handoff-context.v1";
const PROFILE = new Set(["cli", "embedded"]);
const SOURCE_KIND = new Set(["source", "image", "package", "template", null]);
const RUNTIME_STATE = new Set([
  "topology_missing", "topology_building", "runtime_unhealthy", "runtime_healthy",
  "capacity_blocked", "code_or_build_handoff_needed",
]);
const NEXT_PHASE = new Set(["init", "bootstrap", "troubleshoot", "verify", "stop"]);
const CONTEXT_KEYS = Object.freeze([
  "schema", "producer", "profile", "observed_at", "enterprise_id", "team_id",
  "team_name", "region_name", "app_id", "app_name", "runtime_fingerprint",
  "identity_fingerprint", "snapshot_revision", "source_kind", "runtime_state",
  "next_phase", "invalidation_reason",
]);
const CREATE_KEYS = new Set([
  "producer", "profile", "observed_at", "enterprise_id", "team_id", "team_name",
  "region_name", "app_id", "app_name", "endpoint", "runtime_revision",
  "snapshot_revision", "source_kind", "runtime_state", "next_phase", "invalidation_reason",
]);
const SENSITIVE_KEY = /(?:jwt|token|password|secret|credential|confirmation|raw.?log|tool.?output)/i;
const SHA256 = /^[a-f0-9]{64}$/;
const SKILL_ID = /^rainbond-[a-z0-9-]+$/;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function fingerprint(value) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

function assertString(value, label, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label} must be a non-empty string`);
}

function runtimeIdentity(value) {
  return {
    profile: value.profile,
    endpoint: value.endpoint,
    runtime_revision: value.runtime_revision,
  };
}

function workspaceIdentity(value) {
  return {
    enterprise_id: value.enterprise_id,
    team_id: value.team_id,
    region_name: value.region_name,
    app_id: value.app_id,
  };
}

function validateCreationInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("handoff input must be an object");
  for (const key of Object.keys(value)) {
    if (SENSITIVE_KEY.test(key)) throw new Error("sensitive handoff fields are forbidden");
    if (!CREATE_KEYS.has(key)) throw new Error(`unknown handoff field: ${key}`);
  }
  if (!SKILL_ID.test(value.producer || "")) throw new Error("producer is invalid");
  if (!PROFILE.has(value.profile)) throw new Error("profile is invalid");
  if (!Number.isFinite(Date.parse(value.observed_at))) throw new Error("observed_at is invalid");
  for (const key of ["enterprise_id", "team_id", "team_name", "region_name", "endpoint", "runtime_revision"]) assertString(value[key], key);
  if (!(value.app_id === null || (Number.isInteger(value.app_id) && value.app_id > 0))) throw new Error("app_id is invalid");
  assertString(value.app_name, "app_name", true);
  assertString(value.snapshot_revision, "snapshot_revision", true);
  if (!SOURCE_KIND.has(value.source_kind)) throw new Error("source_kind is invalid");
  if (!RUNTIME_STATE.has(value.runtime_state)) throw new Error("runtime_state is invalid");
  if (!NEXT_PHASE.has(value.next_phase)) throw new Error("next_phase is invalid");
  assertString(value.invalidation_reason, "invalidation_reason", true);
}

function validateContextShape(context) {
  if (!context || typeof context !== "object" || Array.isArray(context)) throw new Error("context must be an object");
  const keys = Object.keys(context).sort();
  if (JSON.stringify(keys) !== JSON.stringify([...CONTEXT_KEYS].sort())) throw new Error("context fields are invalid");
  if (context.schema !== SCHEMA || !SKILL_ID.test(context.producer || "") || !PROFILE.has(context.profile)) throw new Error("context identity is invalid");
  if (!Number.isFinite(Date.parse(context.observed_at))) throw new Error("context observed_at is invalid");
  for (const key of ["enterprise_id", "team_id", "team_name", "region_name"]) assertString(context[key], key);
  if (!(context.app_id === null || (Number.isInteger(context.app_id) && context.app_id > 0))) throw new Error("context app_id is invalid");
  assertString(context.app_name, "app_name", true);
  if (!SHA256.test(context.runtime_fingerprint) || !SHA256.test(context.identity_fingerprint)) throw new Error("context fingerprint is invalid");
  assertString(context.snapshot_revision, "snapshot_revision", true);
  if (!SOURCE_KIND.has(context.source_kind) || !RUNTIME_STATE.has(context.runtime_state) || !NEXT_PHASE.has(context.next_phase)) throw new Error("context state is invalid");
  assertString(context.invalidation_reason, "invalidation_reason", true);
}

function createHandoffContext(value) {
  validateCreationInput(value);
  return {
    schema: SCHEMA,
    producer: value.producer,
    profile: value.profile,
    observed_at: new Date(value.observed_at).toISOString(),
    enterprise_id: value.enterprise_id,
    team_id: value.team_id,
    team_name: value.team_name,
    region_name: value.region_name,
    app_id: value.app_id,
    app_name: value.app_name,
    runtime_fingerprint: fingerprint(runtimeIdentity(value)),
    identity_fingerprint: fingerprint(workspaceIdentity(value)),
    snapshot_revision: value.snapshot_revision,
    source_kind: value.source_kind,
    runtime_state: value.runtime_state,
    next_phase: value.next_phase,
    invalidation_reason: value.invalidation_reason,
  };
}

function validateHandoffContext(context, { current, signal = null, now = Date.now(), maxAgeMs = 30_000 } = {}) {
  try {
    validateContextShape(context);
    validateCreationInput({
      producer: context.producer,
      observed_at: context.observed_at,
      team_name: context.team_name,
      app_name: context.app_name,
      snapshot_revision: context.snapshot_revision,
      source_kind: context.source_kind,
      runtime_state: context.runtime_state,
      next_phase: context.next_phase,
      invalidation_reason: context.invalidation_reason,
      ...current,
    });
  } catch (_error) {
    return { valid: false, reason: "invalid-context" };
  }
  const signalReasons = new Set(["runtime-reconnect", "unauthorized-401", "forbidden-403", "not-found", "revision-conflict"]);
  if (signal && signalReasons.has(signal)) return { valid: false, reason: signal };
  if (fingerprint(runtimeIdentity(current)) !== context.runtime_fingerprint) return { valid: false, reason: "runtime-identity-changed" };
  if (fingerprint(workspaceIdentity(current)) !== context.identity_fingerprint) return { valid: false, reason: "workspace-identity-changed" };
  if (current.source_kind !== context.source_kind) return { valid: false, reason: "source-strategy-changed" };
  if (current.snapshot_revision !== context.snapshot_revision) return { valid: false, reason: "snapshot-revision-changed" };
  if (now - Date.parse(context.observed_at) > maxAgeMs) return { valid: false, reason: "mutable-state-stale" };
  if (context.invalidation_reason) return { valid: false, reason: context.invalidation_reason };
  return { valid: true, reason: null };
}


/** Opt-in richer inspection; legacy validate output remains stable. */
function inspectHandoffContext(context, options = {}) {
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? 30_000;
  if (!Number.isFinite(now) || !Number.isInteger(maxAgeMs) || maxAgeMs < 0 || maxAgeMs > 30_000 || !Number.isFinite(Date.parse(context?.observed_at)) || Date.parse(context.observed_at) > now) {
    return { schema: "rainskills.handoff-inspection.v1", valid: false, reason: "invalid-observation-time", identity_reusable: false, refresh_required: ["runtime_identity", "workspace_identity", "mutable_state"] };
  }
  const result = validateHandoffContext(context, { ...options, now, maxAgeMs });
  const refresh = {
    "mutable-state-stale": ["mutable_state"],
    "snapshot-revision-changed": ["mutable_state"],
    "revision-conflict": ["mutable_state"],
    "source-strategy-changed": ["source", "mutable_state"],
    "workspace-identity-changed": ["workspace_identity", "mutable_state"],
    "not-found": ["workspace_identity", "mutable_state"],
  };
  const refreshRequired = result.valid ? [] : refresh[result.reason] || ["runtime_identity", "workspace_identity", "mutable_state"];
  return { schema: "rainskills.handoff-inspection.v1", ...result, identity_reusable: !refreshRequired.includes("runtime_identity") && !refreshRequired.includes("workspace_identity"), refresh_required: refreshRequired };
}

function redactHandoffUri(uri, prefix, rest) {
  // URI userinfo is credential-bearing regardless of scheme (including jdbc:).
  const withoutUserinfo = rest.replace(/^[^/?#]*@/, "[REDACTED]@");
  const sanitizedQuery = withoutUserinfo.replace(/([?&;])([^=?&;#]+)=([^&#;]*)/g,
    (field, separator, encodedName) => {
      let name;
      try {
        name = encodedName.replace(/\+/g, " ");
        for (let pass = 0; pass < 3; pass += 1) {
          const decoded = decodeURIComponent(name);
          if (decoded === name) break;
          name = decoded;
        }
      } catch { return `${separator}[REDACTED]`; }
      return /^(?:user|username|user_name)$|password|passwd|pwd|secret|token|credential|api.?key|access.?key|auth|cookie|signature|session/i.test(name)
        ? `${separator}${encodedName}=[REDACTED]` : field;
    });
  return prefix + sanitizedQuery;
}

function decodeDiagnosticUris(value) {
  // Decode only outer diagnostic encoding; keep URI components encoded until
  // userinfo/query redaction, so encoded whitespace cannot split a credential.
  const uriShape = /\b(?:[a-z][a-z0-9+.-]*:)+\/\//i;
  return value.replace(/[^\s"'<>]*%[0-9a-f]{2}[^\s"'<>]*/gi, token => {
    if (uriShape.test(token)) return token;
    let decoded = token;
    for (let pass = 0; pass < 3; pass += 1) {
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
        if (uriShape.test(decoded)) break;
      } catch {
        return token.replace(/\b[a-z][a-z0-9+.-]*%(?:25)*3a[^\s]*/gi,
          "[connection URI omitted]");
      }
    }
    if (uriShape.test(decoded)) {
      const start = decoded.search(uriShape);
      if (/\s/.test(decoded.slice(start))) {
        return decoded.slice(0, start) + "[connection URI omitted]";
      }
      return decoded;
    }
    const looksLikeHeader = /(?:proxy[-_])?authorization["']?\s*[:=]/i.test(decoded);
    return looksLikeHeader ? decoded.replace(/[\r\n\t]/g, " ") : token;
  });
}

function redactAuthorizationHeaders(value) {
  const header = /(?:\\?["'])?(?:proxy[-_])?authorization(?:\\?["'])?\s*[:=]\s*/gi;
  let cursor = 0;
  let result = "";
  let match;
  while ((match = header.exec(value)) !== null) {
    const valueStart = header.lastIndex;
    const quote = value[valueStart];
    let end = value.length;
    if (quote === '"' || quote === "'") {
      // JSON/dict values may contain escaped quotes and Digest comma parameters.
      for (let index = valueStart + 1; index < value.length; index += 1) {
        if (value[index] === "\\") index += 1;
        else if (value[index] === quote) {
          end = index + 1;
          break;
        }
      }
    }
    // Unquoted header values have no safe delimiter in a one-line diagnostic.
    // Retain the useful prefix, but remove the whole remaining value, not a token.
    result += value.slice(cursor, match.index) + "[authorization REDACTED]";
    cursor = end;
    header.lastIndex = end;
  }
  return result + value.slice(cursor);
}

function redactHandoffText(value) {
  return redactAuthorizationHeaders(decodeDiagnosticUris(value))
    .replace(/\b((?:[a-z][a-z0-9+.-]*:)+\/\/)([^\s"'<>]+)/gi, redactHandoffUri)
    // Go/MySQL DSNs commonly omit a URI scheme: user:pass@tcp(host)/db.
    .replace(/\b[^\s;=]+:[^\s@]+@((?:tcp|unix)\([^)]*\))/gi, "[REDACTED]@$1")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:[\w.-]*(?:password|passwd|pwd|secret|token|credential|api[_-]?key|authorization|cookie)[\w.-]*)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, "[credential REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[JWT REDACTED]")
    .replace(/-----BEGIN[\s\S]*?-----END[^\n]*-----/g, "[KEY REDACTED]");
}

function createCodeHandoff(value) {
  const allowed = new Set(["schema", "repository", "ref", "service_id", "event_id", "summary", "checks"]);
  if (!value || typeof value !== "object" || Array.isArray(value) || value.schema !== "rainskills.code-handoff.v1.request" || Object.keys(value).some(k => !allowed.has(k))) throw new Error("invalid code handoff input");
  const limits = { repository: 2048, ref: 256, service_id: 128, event_id: 128, summary: 2000 };
  for (const [key, limit] of Object.entries(limits)) {
    if (typeof value[key] !== "string" || !value[key].trim() || value[key].length > limit || /[\u0000-\u001f\u007f]/.test(value[key])) throw new Error("invalid code handoff field");
  }
  const repository = new URL(value.repository);
  if (!["https:", "http:"].includes(repository.protocol) || repository.username || repository.password || repository.search || repository.hash) throw new Error("code handoff repository must not contain credentials or URL parameters");
  if (!Array.isArray(value.checks) || value.checks.length < 1 || value.checks.length > 8 || value.checks.some(v => typeof v !== "string" || !v.trim() || v.length > 240 || /[\u0000-\u001f\u007f]/.test(v))) throw new Error("invalid code handoff checks");
  return {
    schema: "rainskills.code-handoff.v1.result", repository: value.repository, ref: value.ref,
    service_id: value.service_id, event_id: value.event_id,
    summary: redactHandoffText(value.summary), checks: value.checks.map(redactHandoffText),
    next_action: "repair_source_then_revalidate", publish_authorized: false,
    evidence_scope: "caller_supplied_unverified",
  };
}

module.exports = {
  inspectHandoffContext,
  createCodeHandoff,
  createHandoffContext,
  validateHandoffContext,
};
