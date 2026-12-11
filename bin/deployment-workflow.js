"use strict";

const { createHash } = require("node:crypto");
const { BridgeError, EXIT } = require("./bridge-errors.js");
const { prepareRecipe, preflightRecipe } = require("./component-recipe.js");
const { configurationSatisfied } = require("./confirmed-batch.js");
const SCHEMA = "rainskills.deployment-workflow.v1.request";
const CHANGE_FIELDS = {
  image: ["image"],
  source: ["git_url", "code_version", "subdirectories", "server_type", "version_type"],
  package: ["event_id", "expected_current_event_id"],
};
const CHANGE_TOOLS = { image: "rainbond_change_component_image", source: "rainbond_update_component_build_source", package: "rainbond_replace_component_package" };
const plain = value => value && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\x00-\x1f\x7f]/.test(value);
function invalid(message = "invalid deployment workflow; use the fixed schema") { throw new BridgeError(message, EXIT.USAGE, undefined, "E_INPUT_INVALID"); }
function canonical(value) { return Array.isArray(value) ? value.map(canonical) : plain(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value; }
function hash(value) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
function planDigest(input) { const copy = { ...input }; delete copy.receipt; delete copy.observe; return hash(copy); }
function scopeArguments(input, serviceId) { return { ...input.scope, service_id: serviceId }; }
function sourceFingerprint(current) {
  if (!current) return hash(null);
  // Status/update_time/arch_options are live observations, not an update target.
  // In particular Console's list(set(arch_options)) has no stable ordering.
  const fields = ["service_id", "service_cname", "service_alias", "app_id", "team_name", "region_name", "service_region", "enterprise_id", "service_source", "source_kind", "git_url", "code_version", "version_type", "server_type", "subdirectories", "image", "package_event_id", "arch", "cmd", "is_oauth", "oauth_service_id", "full_name", "username", "has_password"];
  return hash(Object.fromEntries(fields.filter(key => Object.hasOwn(current, key)).map(key => [key, current[key]])));
}

function prepareWorkflow(input) {
  if (!plain(input) || input.schema !== SCHEMA || Buffer.byteLength(JSON.stringify(input)) > 128 * 1024) invalid();
  if (Object.keys(input).some(k => !["schema", "action", "scope", "enterprise_id", "kind", "create", "configure", "stateful", "storage", "service_id", "changes", "build_info", "observe", "receipt"].includes(k))) invalid();
  if (!plain(input.scope) || Object.keys(input.scope).some(k => !["team_name", "region_name", "app_id"].includes(k)) || !text(input.scope.team_name) || !text(input.scope.region_name) || !Number.isInteger(input.scope.app_id) || input.scope.app_id < 1 || !text(input.enterprise_id)) invalid();
  if (!["create", "update"].includes(input.action) || !Object.hasOwn(CHANGE_FIELDS, input.kind)) invalid();
  if (input.receipt !== undefined && !/^[a-f0-9]{64}$/.test(input.receipt)) invalid();
  if (input.build_info !== undefined) {
    if (!plain(input.build_info) || Object.keys(input.build_info).some(k => !["repo_url", "branch"].includes(k))) invalid("unsupported workflow build overrides");
    if (Object.keys(input.build_info).length && (input.kind !== "source" || !input.build_info.repo_url || !input.build_info.branch)) invalid("source build override requires both exact repository and branch");
    const source = input.action === "create" ? input.create : input.changes;
    for (const [field, expected] of [["repo_url", input.kind === "source" ? source?.git_url : undefined], ["branch", input.kind === "source" ? source?.code_version : undefined], ["image", input.kind === "image" ? source?.image : undefined]]) {
      if (input.build_info[field] !== undefined && (expected === undefined || input.build_info[field] !== expected)) invalid("build override conflicts with the confirmed source");
    }
  }
  if (input.observe !== undefined && typeof input.observe !== "boolean") invalid();
  let recipe;
  const steps = [];
  if (input.action === "create") {
    if (input.service_id !== undefined || input.changes !== undefined) invalid();
    recipe = { schema: "rainskills.component-recipe.v1.request", scope: input.scope, enterprise_id: input.enterprise_id, kind: input.kind, create: input.create, configure: input.configure || [], ...(input.storage ? { storage: input.storage } : {}), ...(input.stateful !== undefined ? { stateful: input.stateful } : {}) };
    const plan = prepareRecipe(recipe);
    steps.push({ key: "create", tool: plan.tool, arguments: plan.arguments });
    if (input.storage) steps.push({ key: "storage", tool: "rainbond_manage_component_storage", arguments: { ...input.storage, operation: "create_volume" } });
    for (const step of plan.steps) {
      if (["create", "storage", "deploy", "change"].includes(step.key)) invalid("configuration key is reserved by the deployment workflow");
      const args = { ...step.arguments }; delete args.service_id;
      steps.push({ ...step, arguments: args });
    }
  } else {
    if (!text(input.service_id) || ["create", "configure", "storage", "stateful"].some(k => input[k] !== undefined) || !plain(input.changes) || !Object.keys(input.changes).length || Object.keys(input.changes).some(k => !CHANGE_FIELDS[input.kind].includes(k))) invalid();
    if (Object.values(input.changes).some(v => !text(v))) invalid();
    if ((input.kind === "image" && !input.changes.image) || (input.kind === "source" && (!input.changes.git_url || !input.changes.code_version)) || (input.kind === "package" && !input.changes.event_id)) invalid();
    const changes = { ...input.changes, ...(input.kind === "source" ? { service_source: "source_code" } : {}) };
    steps.push({ key: "change", tool: CHANGE_TOOLS[input.kind], arguments: changes });
  }
  // Replacing a package already starts its build. Never trigger a second build.
  if (!(input.action === "update" && input.kind === "package")) {
    steps.push(input.action === "create" && input.kind === "image"
      ? { key: "deploy", tool: "rainbond_operate_app", arguments: { action: "deploy" } }
      : { key: "deploy", tool: "rainbond_build_component", arguments: input.build_info ? { build_info: input.build_info } : {} });
  }
  return { steps, recipe, digest: planDigest(input) };
}

async function target(input, serviceId, read) {
  const response = await read("rainbond_query_components", { enterprise_id: input.enterprise_id, app_id: input.scope.app_id, query: serviceId || input.create.service_cname, page: 1, page_size: 100 });
  const rows = response?.items || response?.list;
  if (!Array.isArray(rows) || (Number.isFinite(response.total) && response.total > rows.length)) invalid("component lookup is incomplete; inspect exact scope first");
  const found = rows.filter(row => serviceId ? row.service_id === serviceId : row.service_cname === input.create.service_cname || row.service_alias === input.create.service_cname);
  if (found.length > 1) invalid("component identity is ambiguous");
  const row = found[0];
  if (row) {
    for (const key of ["team_name", "region_name", "app_id"]) if (row[key] !== undefined && String(row[key]) !== String(input.scope[key])) invalid("component belongs to another scope");
    if ((row.enterprise_id !== undefined && row.enterprise_id !== input.enterprise_id) || (row.service_region && row.service_region !== input.scope.region_name)) invalid("component belongs to another enterprise or region");
    const sourceKind = row.source_kind || row.source?.kind || ({ source_code: "source", docker_image: "image", docker_run: "image", package_build: "package" })[row.service_source];
    if (input.action === "update" && !sourceKind) invalid("component source kind is unavailable; inspect it before updating");
    if (sourceKind && sourceKind !== input.kind) invalid("workflow cannot change the component source kind");
  }
  return row || null;
}

async function preflightWorkflow(input, { read, validate }, journal = null) {
  const plan = prepareWorkflow(input);
  const serviceId = journal?.service_id || input.service_id;
  let current = await target(input, serviceId, read);
  if (input.action === "create" && !journal && current) invalid("component exists; use its verified identity in an update");
  if (serviceId && !current) invalid("verified component no longer exists");
  if (input.action === "update") {
    const args = scopeArguments(input, serviceId);
    await validate("rainbond_get_component_build_source", args);
    const source = await read("rainbond_get_component_build_source", args);
    if (!plain(source?.build_source) || source.service_id !== serviceId || (source.app_id !== undefined && source.app_id !== input.scope.app_id)) invalid("component build source is unavailable or belongs to another target");
    const sourceKind = ({ source_code: "source", docker_image: "image", docker_run: "image", package_build: "package" })[source.build_source.service_source];
    if (sourceKind !== input.kind) invalid("component build source kind differs from the workflow");
    current = { ...current, ...source.build_source };
  }
  if (plan.recipe && !journal) await preflightRecipe(plan.recipe, { read, validate });
  if (input.kind === "package" && input.action === "update") {
    if (!journal && current?.package_event_id === input.changes.event_id) return { ...plan, unchanged: true, before_fingerprint: sourceFingerprint(current), service_id: serviceId, current };
    if (!journal && input.changes.expected_current_event_id && input.changes.expected_current_event_id !== (current?.package_event_id || current?.source?.event_id)) invalid("package source changed or its previous upload is unavailable");
    const args = { team_name: input.scope.team_name, region_name: input.scope.region_name, event_id: input.changes.event_id };
    await validate("rainbond_get_package_upload_status", args);
    const upload = await read("rainbond_get_package_upload_status", args);
    if (!Array.isArray(upload?.uploaded_packages) || !upload.uploaded_packages.length) invalid("package upload must be completed before replacement");
  }
  for (const step of plan.steps) await validate(step.tool, stepArguments(input, step, serviceId || "0".repeat(32)));
  // Hash the observed row; do not persist its potentially sensitive fields.
  return { ...plan, before_fingerprint: sourceFingerprint(current), service_id: serviceId || null, current };
}

function unchangedResult(serviceId, receipt = null) {
  return { schema: "rainskills.deployment-workflow.v1.result", receipt, status: "unchanged", service_id: serviceId, event_id: null, operation_finished: false, delivery_verified: false, next_action: "inspect_build_state", note: "Package source is already selected; this workflow did not trigger a deployment." };
}

function stepArguments(input, step, serviceId) {
  if (step.key === "create") return step.arguments;
  if (step.tool === "rainbond_operate_app") return { ...step.arguments, ...input.scope, service_ids: [serviceId] };
  return { ...step.arguments, ...scopeArguments(input, serviceId) };
}

function finalDeploymentEvent(step, value, serviceId) {
  if (value?.service_id !== undefined && value.service_id !== serviceId) throw new BridgeError("deployment event target differs from the verified component", EXIT.TRANSPORT);
  if (Array.isArray(value?.event_ids)) {
    const matches = value.event_ids.filter(event => plain(event) && event.service_id === serviceId);
    if (matches.length === 1 && text(matches[0].event_id)) return matches[0].event_id;
    throw new BridgeError("deployment event is missing or ambiguous", EXIT.TRANSPORT);
  }
  // operate_app returns per-component event_ids. Build/replacement endpoints
  // address exactly one service and return their event_id directly.
  if (step.tool !== "rainbond_operate_app" && value?.event_ids === undefined && text(value?.event_id)) return value.event_id;
  throw new BridgeError("deployment event is unavailable", EXIT.TRANSPORT);
}

async function executeWorkflow(input, adapters) {
  const plan = prepareWorkflow(input);
  let journal = adapters.load();
  if (journal) validateCheckpoint(journal, plan);
  if (journal && input.receipt && journal.receipt !== input.receipt) invalid("workflow receipt differs from checkpoint");
  if (journal && (journal.plan_digest !== plan.digest || journal.binding !== adapters.binding)) invalid("workflow receipt binding changed");
  if (input.receipt && !journal) invalid("workflow receipt is unavailable");
  if (journal?.phase === "reconciled") return journal.resolution === "package_source_unchanged" ? unchangedResult(journal.service_id, journal.receipt) : { ...output(journal, "reconciled", null), next_action: "prepare_new_plan" };
  if (journal && journal.steps.some(step => ["in_flight", "unknown", "failed", "rejected"].includes(step.status))) {
    // Fresh lookup is evidence, never proof that an uncertain write is safe to replay.
    try { await target(input, journal.service_id, adapters.read); } catch {}
    if (journal.rejection_code && !journal.steps.some(step => ["in_flight", "unknown", "failed"].includes(step.status))) return { ...output(journal, "partial", journal.rejection_code), next_action: "reconcile" };
    return output(journal, "unknown", "E_WRITE_RESULT_UNKNOWN");
  }
  const preflight = await preflightWorkflow(input, adapters, journal);
  if (!journal && preflight.unchanged) return unchangedResult(preflight.service_id);
  if (journal?.phase === "complete") return { ...output(journal, "succeeded", null), observed_at: journal.completed_at || null, verification_scope: "historical_operation_state" };
  if (journal && journal.steps.some(s => s.status === "pending")) {
    for (let i = 0; i < journal.steps.length; i++) {
      if (journal.steps[i].status !== "succeeded") continue;
      const step = plan.steps[i];
      let verified = true;
      if (step.key === "change") verified = Object.entries(step.arguments).every(([key, value]) => (preflight.current?.[key] ?? preflight.current?.source?.[key]) === value);
      else if (step.key === "storage") {
        const observed = await adapters.read(step.tool, { ...scopeArguments(input, journal.service_id), operation: "summary" });
        const volumes = observed?.volumes?.items || observed?.volumes;
        verified = Array.isArray(volumes) && volumes.some(v => ["volume_name", "volume_type", "volume_path"].every(k => v[k] === step.arguments[k]));
      } else if (!["create", "deploy"].includes(step.key)) {
        const observed = await adapters.read(step.tool, { ...scopeArguments(input, journal.service_id), operation: "summary" });
        verified = configurationSatisfied(step.tool, stepArguments(input, step, journal.service_id), observed);
      }
      if (!verified) return output(journal, "partial", "E_POSTCONDITION_UNVERIFIED");
    }
  }
  if (!journal) {
    journal = { schema: "rainskills.deployment-checkpoint.v1", receipt: adapters.receipt, plan_digest: plan.digest, binding: adapters.binding, service_id: input.service_id || null, event_id: null, phase: "prepared", steps: plan.steps.map(s => ({ key: s.key, tool: s.tool, status: "pending" })) };
    adapters.save(journal);
  }
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    const saved = journal.steps[i];
    if (saved.status === "succeeded") continue;
    if (adapters.signal?.aborted) return output(journal, "partial", "E_CANCELLED");
    const args = stepArguments(input, step, journal.service_id);
    await adapters.validate(step.tool, args);
    const finalStage = i === plan.steps.length - 1;
    if (finalStage) {
      // A create/configuration event can never prove deployment completion.
      journal.event_id = null;
      delete journal.event_step;
      delete journal.watch_receipt;
    }
    saved.status = "in_flight";
    journal.phase = "executing";
    adapters.save(journal); // crash/lost-response must never refund a mutation
    try {
      const value = await adapters.call(step.tool, args);
      if (step.key === "create") {
        const id = value?.service_id || value?.component?.service_id || value?.service?.service_id;
        if (!text(id)) throw new BridgeError("creation identity unavailable", EXIT.TRANSPORT);
        journal.service_id = id;
      }
      if (step.key === "change" && input.kind === "package" && value?.replaced === false && value?.build_triggered === false && value?.event_id === null) {
        if (value.service_id !== journal.service_id || value.upload_event_id !== input.changes.event_id || value.previous_upload_event_id !== input.changes.event_id || (value.app_id !== undefined && value.app_id !== input.scope.app_id)) throw new BridgeError("package no-op response target differs from the confirmed update", EXIT.TRANSPORT);
        const fresh = await preflightWorkflow(input, adapters, journal);
        if (fresh.current?.package_event_id !== input.changes.event_id) throw new BridgeError("package no-op postcondition could not be verified", EXIT.TRANSPORT);
        saved.status = "succeeded";
        journal.phase = "reconciled";
        journal.resolution = "package_source_unchanged";
        journal.noop_source_fingerprint = fresh.before_fingerprint;
        journal.noop_verified_at = new Date(adapters.now ? adapters.now() : Date.now()).toISOString();
        adapters.save(journal);
        return unchangedResult(journal.service_id, journal.receipt);
      }
      if (finalStage) {
        journal.event_id = finalDeploymentEvent(step, value, journal.service_id);
        journal.event_step = step.key;
      }
      saved.status = "succeeded";
      adapters.save(journal);
    } catch (error) {
      const rejected = ["E_UNAUTHORIZED", "E_FORBIDDEN", "E_CONFLICT", "E_RATE_LIMIT"].includes(error.code);
      saved.status = rejected ? "rejected" : error.exitCode === EXIT.TRANSPORT ? "unknown" : "failed";
      if (rejected) journal.rejection_code = error.code;
      journal.phase = "blocked";
      adapters.save(journal);
      return { ...output(journal, saved.status === "unknown" ? "unknown" : "partial", rejected ? error.code : saved.status === "unknown" ? "E_WRITE_RESULT_UNKNOWN" : "E_PLATFORM"), ...(rejected ? { next_action: "reconcile" } : {}) };
    }
  }
  journal.phase = "observing";
  adapters.save(journal);
  if (!input.observe || !journal.event_id || typeof adapters.observe !== "function") return output(journal, "accepted", journal.event_id ? null : "E_EVENT_UNAVAILABLE");
  let observation;
  try { observation = await adapters.observe({ ...input.scope, service_id: journal.service_id, event_id: journal.event_id }, journal.watch_receipt); }
  catch { return output(journal, "pending", "E_OBSERVATION_UNAVAILABLE"); }
  if (observation.receipt) journal.watch_receipt = observation.receipt;
  if (observation.completed && ["operation_state_only", "historical_operation_state"].includes(observation.verification_scope)) {
    journal.phase = "complete";
    journal.completed_at = observation.observed_at || null;
  }
  adapters.save(journal);
  return { ...output(journal, journal.phase === "complete" ? "succeeded" : "pending", observation.blocker || null), observation };
}

function validateCheckpoint(value, plan) {
  const keys = ["schema", "receipt", "plan_digest", "binding", "service_id", "event_id", "phase", "steps", "watch_receipt", "scope_key", "endpoint_hash", "target_hash", "completed_at", "event_step", "rejection_code", "resolution", "noop_source_fingerprint", "noop_verified_at"];
  if (!plain(value) || value.schema !== "rainskills.deployment-checkpoint.v1" || Object.keys(value).some(k => !keys.includes(k)) || !/^[a-f0-9]{64}$/.test(value.receipt) || !/^[a-f0-9]{64}$/.test(value.plan_digest) || !/^[a-f0-9]{64}$/.test(value.binding)) invalid("workflow checkpoint is invalid");
  if (!["prepared", "executing", "blocked", "observing", "complete", "reconciled"].includes(value.phase) || !Array.isArray(value.steps) || value.steps.length !== plan.steps.length || value.steps.some((s, i) => !plain(s) || Object.keys(s).some(k => !["key", "tool", "status"].includes(k)) || s.key !== plan.steps[i].key || s.tool !== plan.steps[i].tool || !["pending", "in_flight", "succeeded", "unknown", "failed", "rejected"].includes(s.status))) invalid("workflow checkpoint steps are invalid");
  if ([value.service_id, value.event_id].some(v => v !== null && !text(v)) || (value.watch_receipt !== undefined && !/^[a-f0-9]{64}$/.test(value.watch_receipt)) || (value.completed_at !== undefined && value.completed_at !== null && !Number.isFinite(Date.parse(value.completed_at)))) invalid("workflow checkpoint identity is invalid");
  if (value.phase === "complete" && (value.steps.some(s => s.status !== "succeeded") || !value.service_id || !value.event_id || !value.completed_at || value.event_step !== plan.steps.at(-1).key)) invalid("workflow checkpoint lacks completion evidence");
}

function output(journal, status, code) {
  return { schema: "rainskills.deployment-workflow.v1.result", receipt: journal.receipt, status, service_id: journal.service_id, event_id: journal.event_id, steps: journal.steps.map(({ key, status }) => ({ key, status })), delivery_verified: false, operation_finished: journal.phase === "complete", blocker: code ? { code } : null, next_action: status === "succeeded" ? "delivery_verifier" : ["unknown", "partial"].includes(status) ? "query_state" : "observe_same_event" };
}

module.exports = { prepareWorkflow, preflightWorkflow, executeWorkflow, unchangedResult, planDigest, hash };
