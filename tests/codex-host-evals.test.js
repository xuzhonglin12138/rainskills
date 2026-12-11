"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

test("Codex host events normalize usage and overlapping tool timing", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-host-metrics-"));
  const reference = path.join(workspace, ".codex", "skills", "demo", "references", "workflow.md");
  fs.mkdirSync(path.dirname(reference), { recursive: true });
  fs.writeFileSync(reference, "alpha\nbeta\ngamma\n");
  const timedEvents = [
    { received_ms: 5, event: { type: "thread.started", thread_id: "thread-1" } },
    { received_ms: 10, event: { type: "turn.started" } },
    { received_ms: 15, event: { type: "item.completed", item: { id: "progress-1", type: "agent_message", text: "进展" } } },
    { received_ms: 20, event: { type: "item.started", item: { id: "tool-1", type: "command_execution", command: "sed -n '1,2p' .codex/skills/demo/references/workflow.md" } } },
    { received_ms: 30, event: { type: "item.started", item: { id: "tool-2", type: "mcp_tool_call" } } },
    { received_ms: 50, event: { type: "item.completed", item: { id: "tool-1", type: "command_execution", command: "sed -n '1,2p' .codex/skills/demo/references/workflow.md", aggregated_output: "alpha\nbeta\n" } } },
    { received_ms: 60, event: { type: "item.completed", item: { id: "tool-2", type: "mcp_tool_call" } } },
    { received_ms: 70, event: { type: "item.completed", item: { id: "msg-1", type: "agent_message", text: "done" } } },
    { received_ms: 80, event: { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20, reasoning_output_tokens: 5 } } },
  ];
  const normalized = normalizeCodexRun({ timedEvents, processExitMs: 90, exitCode: 0, workspace });
  assert.equal(normalized.timing.first_event_ms, 15);
  assert.equal(normalized.timing.first_tool_ms, 20);
  assert.equal(normalized.timing.tool_wall_time_ms, 40);
  assert.equal(normalized.timing.turn_completed_ms, 80);
  assert.equal(normalized.usage.uncached_input_tokens, 60);
  assert.equal(normalized.usage.total_tokens, 120);
  assert.equal(normalized.tool_calls, 2);
  assert.equal(normalized.host_turns, 1);
  assert.equal(normalized.model_roundtrips, "unavailable");
  assert.equal(normalized.model_calls, undefined);
  assert.equal(normalized.messages.final_answer_chars, 4);
  assert.equal(normalized.messages.visible_progress_chars, 2);
  assert.equal(normalized.messages.per_message_tokens, "unavailable");
  assert.deepEqual(normalized.tool_calls_by_category, {
    command_execution: 1,
    mcp_tool_call: 1,
  });
  assert.deepEqual(normalized.reference_reads, {
    status: "observed",
    measurement_basis: "completed direct sed/cat reads of references or modules",
    total: 1,
    repeated: 0,
    bytes: 11,
    unique_paths: [".codex/skills/demo/references/workflow.md"],
    unresolved: 0,
  });
  assert.equal(normalized.result, "success");
  fs.rmSync(workspace, { recursive: true, force: true });
});

test("reference metrics count repeated direct reads and exact selected bytes", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-reference-metrics-"));
  const reference = path.join(workspace, ".codex", "skills", "demo", "modules", "rules.md");
  fs.mkdirSync(path.dirname(reference), { recursive: true });
  fs.writeFileSync(reference, "one\ntwo\nthree\n");
  const command = "sed -n '1,1p' .codex/skills/demo/modules/rules.md";
  const timedEvents = [1, 2].flatMap((index) => [
    { received_ms: index * 10, event: { type: "item.started", item: { id: `tool-${index}`, type: "command_execution", command } } },
    { received_ms: index * 10 + 1, event: { type: "item.completed", item: { id: `tool-${index}`, type: "command_execution", command, aggregated_output: "one\n" } } },
  ]);
  const normalized = normalizeCodexRun({ timedEvents, processExitMs: 30, exitCode: 0, workspace });
  assert.equal(normalized.reference_reads.total, 2);
  assert.equal(normalized.reference_reads.repeated, 1);
  assert.equal(normalized.reference_reads.bytes, 8);
  fs.rmSync(workspace, { recursive: true, force: true });
});

test("host metrics deduplicate per-response usage and recognize composed CLI commands", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const response = (id, input) => ({ type: "token_usage_record", payload: { response_id: id, usage: { input_tokens: input, cached_input_tokens: 40, output_tokens: 10, reasoning_output_tokens: 5, cache_write_input_tokens: 0 } } });
  const timedEvents = [
    { received_ms: 1, event: response("one", 100) },
    { received_ms: 2, event: response("one", 100) },
    { received_ms: 3, event: response("two", 120) },
    { received_ms: 4, event: { type: "item.started", item: { id: "batch", type: "command_execution", command: "node /installed/bin/rainskills.js tools batch --input -" } } },
    { received_ms: 5, event: { type: "item.started", item: { id: "recipe", type: "command_execution", command: "node /installed/bin/rainskills-tools.js recipe --input -" } } },
    { received_ms: 6, event: { type: "turn.completed", usage: { input_tokens: 220, cached_input_tokens: 80, output_tokens: 20 } } },
  ];
  const result = normalizeCodexRun({ timedEvents, processExitMs: 7, exitCode: 0 });
  assert.equal(result.model_roundtrips, 2);
  assert.equal(result.usage.total_tokens, 240);
  assert.equal(result.usage.cached_input_tokens, 80);
  assert.equal(result.tool_calls_by_operation.rainskills_batch, 1);
  assert.equal(result.tool_calls_by_operation.rainskills_recipe, 1);
});

test("unavailable host scenarios are explicit instead of using proxy metrics", async () => {
  const { unavailableScenario } = await import("../scripts/run-codex-host-evals.mjs");
  const result = unavailableScenario({
    scenarioId: "deploy-current-project",
    reason: "controlled Rainbond test environment unavailable",
  });
  assert.equal(result.result, "unavailable");
  assert.equal(result.usage.status, "unavailable");
  assert.equal(result.usage.input_tokens, null);
  assert.equal(result.timing.process_exit_ms, "unavailable");
});

test("Codex host runner can preserve a non-sensitive custom provider while isolating user config", async () => {
  const { buildCodexArgs } = await import("../scripts/run-codex-host-evals.mjs");
  const args = buildCodexArgs({
    workspace: "/tmp/workspace",
    prompt: "fixture prompt",
    options: {
      model: "gpt-5.6-sol",
      reasoningEffort: "high",
      providerName: "OpenAI",
      providerBaseUrl: "https://code.agent-app.ai",
      providerWireApi: "responses",
      providerRequiresOpenAIAuth: true,
      providerSupportsWebsockets: false,
    },
  });
  assert(args.includes("--ignore-user-config"));
  assert.deepEqual(args.filter((value) => ["plugins", "remote_plugin", "plugin_sharing"].includes(value)), [
    "plugins", "remote_plugin", "plugin_sharing",
  ]);
  assert(args.includes('model_provider="OpenAI"'));
  assert(args.includes('model_providers.OpenAI.base_url="https://code.agent-app.ai"'));
  assert(args.includes("model_providers.OpenAI.supports_websockets=false"));
  assert.doesNotMatch(JSON.stringify(args), /api[_-]?key|token|secret/i);
});

test("Codex host runner isolates user skills and plugins while copying only auth", async () => {
  const { prepareIsolatedCodexEnvironment } = await import("../scripts/run-codex-host-evals.mjs");
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-host-isolation-"));
  const authSource = path.join(workspace, "source-auth.json");
  fs.writeFileSync(authSource, '{"OPENAI_API_KEY":"test-only"}\n', { mode: 0o600 });
  const result = prepareIsolatedCodexEnvironment({
    workspace,
    authSource,
    baseEnvironment: {
      PATH: process.env.PATH,
      HOME: "/user/home",
      CODEX_APP_TOOLS_PIPE_PATH: "/user/plugin.sock",
      CODEX_THREAD_ID: "thread-id",
      OPENAI_API_KEY: "must-not-leak",
    },
  });
  assert.equal(result.childEnvironment.CODEX_HOME, result.isolatedCodexHome);
  assert.equal(result.childEnvironment.HOME, result.isolatedHome);
  assert.equal(result.childEnvironment.CODEX_APP_TOOLS_PIPE_PATH, undefined);
  assert.equal(result.childEnvironment.CODEX_THREAD_ID, undefined);
  assert.equal(result.childEnvironment.OPENAI_API_KEY, undefined);
  assert.equal(result.authCopied, true);
  const copiedAuth = path.join(result.isolatedCodexHome, "auth.json");
  assert.equal(fs.readFileSync(copiedAuth, "utf8"), fs.readFileSync(authSource, "utf8"));
  assert.equal(fs.statSync(copiedAuth).mode & 0o777, 0o600);
  fs.rmSync(workspace, { recursive: true, force: true });
});

test("controlled live host runs use fixed non-interactive execution without credential argv", async () => {
  const { buildCodexArgs } = await import("../scripts/run-codex-host-evals.mjs");
  const args = buildCodexArgs({
    workspace: "/tmp/workspace",
    prompt: "controlled prompt",
    options: {
      model: "gpt-5.6-sol",
      reasoningEffort: "high",
      controlledLive: true,
      providerName: "OpenAI",
      providerBaseUrl: "https://code.agent-app.ai",
      providerWireApi: "responses",
      providerRequiresOpenAIAuth: true,
      providerSupportsWebsockets: false,
    },
  });
  assert(args.includes("danger-full-access"));
  assert(args.includes('approval_policy="never"'));
  assert.doesNotMatch(JSON.stringify(args), /RAINBOND_JWT|OPENAI_API_KEY|Bearer\s/i);
});

test("AB/BA plan is deterministic and balanced", async () => {
  const { buildPairPlan } = await import("../scripts/run-codex-host-abba.mjs");
  const first = buildPairPlan({ primaryPairs: 20, exploratoryPairs: 1, seed: "fixed-seed" });
  const second = buildPairPlan({ primaryPairs: 20, exploratoryPairs: 1, seed: "fixed-seed" });
  assert.deepEqual(first, second);
  const primary = first.filter((pair) => pair.primary);
  assert.equal(primary.length, 20);
  assert.equal(primary.filter((pair) => pair.order === "AB").length, 10);
  assert.equal(primary.filter((pair) => pair.order === "BA").length, 10);
  assert.equal(first.length, 27);
  const pilot = buildPairPlan({ primaryPairs: 5, exploratoryPairs: 0, seed: "pilot-seed" });
  assert.equal(pilot.length, 5);
  assert.equal(Math.abs(
    pilot.filter((pair) => pair.order === "AB").length
      - pilot.filter((pair) => pair.order === "BA").length,
  ), 1);
  const alternate = buildPairPlan({
    primaryPairs: 2,
    exploratoryPairs: 0,
    seed: "fixed-seed",
    primaryScenario: "initialize-monorepo",
  });
  assert.equal(alternate.length, 2);
  assert(alternate.every((pair) => pair.scenario_id === "initialize-monorepo"));
});

test("AB/BA summary reports paired relative changes and order effects", async () => {
  const { summarizePairs } = await import("../scripts/run-codex-host-abba.mjs");
  const plan = [
    { scenario_id: "deploy-current-project", pair_index: 1, order: "AB", primary: true },
    { scenario_id: "deploy-current-project", pair_index: 2, order: "BA", primary: true },
  ];
  const makeRecord = (pairIndex, runRole, input, milliseconds) => ({
    scenario_id: "deploy-current-project",
    pair_index: pairIndex,
    run_role: runRole,
    result: "success",
    timed_out: false,
    outcome_signature: `fixture-${pairIndex}`,
    environment: { cleanup_result: "success" },
    usage: {
      input_tokens: input,
      uncached_input_tokens: input,
      cached_input_tokens: 0,
      output_tokens: 10,
      total_tokens: input + 10,
    },
    timing: { process_exit_ms: milliseconds, turn_completed_ms: milliseconds - 1 },
  });
  const records = [
    makeRecord(1, "base", 100, 1000),
    makeRecord(1, "candidate", 50, 800),
    makeRecord(2, "candidate", 60, 900),
    makeRecord(2, "base", 100, 1000),
  ];
  const summary = summarizePairs(records, plan);
  assert.equal(summary.complete_pairs, 2);
  assert.equal(summary.scheduled_pairs, 2);
  assert.equal(summary.eligible_pairs, 2);
  assert.equal(summary.eligible_ratio, 1);
  assert.equal(summary.invalid_outcome_pairs, 0);
  assert.equal(summary.primary.input_tokens.pairwise_relative_change_median, -0.45);
  assert.equal(summary.primary.input_tokens.improved_pairs, 2);
  assert.equal(summary.primary.input_tokens.ab_relative_change_median, -0.5);
  assert.equal(summary.primary.input_tokens.ba_relative_change_median, -0.4);
});

test("AB/BA summary excludes mismatched outcomes from performance effects", async () => {
  const { summarizePairs } = await import("../scripts/run-codex-host-abba.mjs");
  const plan = [{ scenario_id: "deploy-current-project", pair_index: 1, order: "AB", primary: true }];
  const common = {
    scenario_id: "deploy-current-project",
    pair_index: 1,
    result: "success",
    timed_out: false,
    environment: { cleanup_result: "success" },
    usage: { input_tokens: 100 },
    timing: { process_exit_ms: 1000 },
  };
  const summary = summarizePairs([
    { ...common, run_role: "base", outcome_signature: "running" },
    { ...common, run_role: "candidate", outcome_signature: "blocked" },
  ], plan);
  assert.equal(summary.scheduled_pairs, 1);
  assert.equal(summary.eligible_pairs, 0);
  assert.equal(summary.eligible_ratio, 0);
  assert.equal(summary.invalid_outcome_pairs, 1);
  assert.equal(summary.primary.input_tokens.observed_pairs, 0);
});


test("document metrics count successful reads including SKILL but ignore mentions and failed reads", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-all-reads-"));
  const folder = path.join(workspace, ".codex/skills/demo");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "SKILL.md"), "# Demo\n");
  const command = "cat .codex/skills/demo/SKILL.md";
  const timedEvents = [
    { received_ms: 1, event: { type: "item.completed", item: { type: "agent_message", text: "Maybe read references/never.md or other/SKILL.md" } } },
    { received_ms: 2, event: { type: "item.completed", item: { id: "failed", type: "command_execution", command, exit_code: 1 } } },
    { received_ms: 3, event: { type: "item.completed", item: { id: "ok", type: "command_execution", command, exit_code: 0 } } },
  ];
  try {
    const value = normalizeCodexRun({ timedEvents, processExitMs: 4, exitCode: 0, workspace });
    assert.equal(value.document_reads.total, 1);
    assert.equal(value.document_reads.bytes, 7);
    assert.deepEqual(value.skills_opened, [".codex/skills/demo/SKILL.md"]);
    assert.deepEqual(value.references_opened, []);
    assert.equal(value.deployment_metrics.user_continuations, "unavailable");
    assert.equal(value.deployment_metrics.backend_requests, "unavailable");
  } finally { fs.rmSync(workspace, { recursive: true, force: true }); }
});

test("interaction telemetry counts actual user and skill events without guessing from assistant text", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const event = (id, item) => ({ received_ms: id, event: { type: "item.completed", item: { id: String(id), ...item } } });
  const timedEvents = [
    event(1, { type: "user_message", text: "部署项目" }),
    event(2, { type: "user_message", text: "继续" }),
    event(3, { type: "agent_message", text: "请继续不是新的用户消息" }),
    event(4, { type: "mcp_tool_call", tool: "select_skill_rainbond-app-assistant", arguments: {}, is_error: false }),
    event(5, { type: "mcp_tool_call", tool: "select_skill_rainbond-delivery-verifier", arguments: {}, is_error: false }),
    event(6, { type: "command_execution", command: "node /x/rainskills-tools.js watch rainbond_get_component_events --input - --skill-id rainbond-app-assistant", exit_code: 0 }),
  ];
  const value = normalizeCodexRun({ timedEvents, processExitMs: 7, exitCode: 0 });
  assert.equal(value.deployment_metrics.user_continuations, 1);
  assert.equal(value.deployment_metrics.skill_switches, 1);
  assert.equal(value.deployment_metrics.watch_invocations, 1);
});

test("read metrics reject echoed commands, masked pipeline failures and symlink escapes", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-metric-path-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-metric-outside-"));
  const file = path.join(workspace, "demo/references/out.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(outside, "out.md"), "private text\n");
  fs.symlinkSync(path.join(outside, "out.md"), file);
  const commands = [
    "echo \"sed -n '1,2p' demo/references/not-read.md\"",
    "cat demo/references/not-read.md | true",
    "cat demo/references/out.md",
  ];
  try {
    const value = normalizeCodexRun({ timedEvents: commands.map((command, id) => ({ received_ms: id, event: { type: "item.completed", item: { id: String(id), type: "command_execution", command, exit_code: 0 } } })), processExitMs: 4, exitCode: 0, workspace });
    assert.equal(value.document_reads.total, 1);
    assert.equal(value.document_reads.bytes, null);
    assert.equal(value.document_reads.known_bytes, 0);
    assert.equal(value.document_reads.unresolved, 1);
  } finally { fs.rmSync(workspace, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});

test("missing or unsupported read telemetry stays unavailable instead of measured zero", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const streams = [
    [],
    [{ received_ms: 1, event: { type: "item.completed", item: { type: "agent_message", text: "SKILL was injected" } } }],
    [{ received_ms: 1, event: { type: "item.completed", item: { type: "mcp_tool_call", tool: "read_file", result: { content: "# skill" } } } }],
    [{ received_ms: 1, event: { type: "item.completed", item: { type: "command_execution", command: "cat .codex/skills/demo/SKILL.md", exit_code: 1 } } }],
  ];
  for (const timedEvents of streams) {
    const value = normalizeCodexRun({ timedEvents, processExitMs: 2, exitCode: 0 });
    assert.equal(value.document_reads.status, "unavailable");
    for (const metric of ["total", "repeated", "bytes"]) assert.equal(value.document_reads[metric], null);
  }
});

test("successful quoted document paths are measured and unresolved reads exclude comparisons", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-quoted-reads-"));
  const file = path.join(workspace, ".codex/skills/demo space/SKILL.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "# skill\n");
  const completed = (id, command) => ({ received_ms: id, event: { type: "item.completed", item: { id: String(id), type: "command_execution", command, exit_code: 0 } } });
  try {
    const success = normalizeCodexRun({ timedEvents: [completed(1, 'cat ".codex/skills/demo space/SKILL.md"')], workspace, processExitMs: 2, exitCode: 0 });
    assert.equal(success.document_reads.status, "observed");
    assert.equal(success.document_reads.bytes, 8);
    const partial = normalizeCodexRun({ timedEvents: [completed(1, 'cat ".codex/skills/demo space/SKILL.md"'), completed(2, "cat .codex/skills/missing/SKILL.md")], workspace, processExitMs: 3, exitCode: 0 });
    assert.equal(partial.document_reads.status, "partially_observed");
    assert.equal(partial.document_reads.bytes, null);
    assert.equal(partial.document_reads.known_bytes, 8);
  } finally { fs.rmSync(workspace, { recursive: true, force: true }); }
});

test("operation metrics recognize direct CLI invocations and distinguish failed or unknown outcomes", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const watch = '"/usr/local/bin/node" "/path with spaces/rainskills-tools.js" watch rainbond_get_instance --input - --skill-id rainbond-ai-assistant';
  const normalize = (command, exitCode) => normalizeCodexRun({ timedEvents: [{ received_ms: 1, event: { type: "item.completed", item: { id: "cmd", type: "command_execution", command, ...(exitCode === undefined ? {} : { exit_code: exitCode }) } } }], processExitMs: 2, exitCode: 0 });
  const success = normalize(watch, 0).deployment_metrics;
  assert.equal(success.watch_attempts, 1);
  assert.equal(success.watch_completed, 1);
  assert.equal(success.watch_invocations, 1);
  assert.equal(success.watch_failures, 0);
  const failed = normalize(watch, 1).deployment_metrics;
  assert.equal(failed.watch_attempts, 1);
  assert.equal(failed.watch_invocations, 0);
  assert.equal(failed.watch_failures, 1);
  assert.equal(normalize(watch, undefined).deployment_metrics.watch_invocations, "unavailable");
  for (const command of [
    `echo '${watch}'`, `printf '%s' '${watch}'`, `${watch} | true`, `true && ${watch}`,
    `false; ${watch}`, `sh -c '${watch}'`, `node /x/rainskills-tools.js update --input -`,
  ]) assert.equal(normalize(command, 0).deployment_metrics.watch_invocations, "unavailable", command);
  const workflow = 'node "/path with spaces/rainskills.js" tools workflow --input - --skill-id rainbond-app-assistant';
  const event = { type: "command_execution", id: "workflow", command: workflow };
  const value = normalizeCodexRun({ timedEvents: [{ received_ms: 1, event: { type: "item.started", item: event } }, { received_ms: 2, event: { type: "item.completed", item: { ...event, exit_code: 0 } } }], processExitMs: 3, exitCode: 0 });
  assert.equal(value.tool_calls_by_operation.rainskills_workflow, 1);
});

test("failed context calls and unknown stdin do not become successful duplicate queries", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const command = "node /x/rainskills-tools.js context resolve --input - --skill-id rainbond-app-assistant";
  const item = (id, exit_code, stdin) => ({ received_ms: id, event: { type: "item.completed", item: { id: String(id), type: "command_execution", command, exit_code, ...(stdin === undefined ? {} : { stdin }) } } });
  const value = normalizeCodexRun({ timedEvents: [item(1, 1), item(2, 0, '{"required":["enterprise","workspace"]}'), item(3, 0, '{"required":["enterprise","workspace"]}')], processExitMs: 4, exitCode: 0 });
  assert.equal(value.deployment_metrics.context_query_attempts, 3);
  assert.equal(value.deployment_metrics.context_queries, 2);
  assert.equal(value.deployment_metrics.repeated_context_queries, 1);
  const unknown = normalizeCodexRun({ timedEvents: [item(1, 0), item(2, 0)], processExitMs: 3, exitCode: 0 });
  assert.equal(unknown.deployment_metrics.context_queries, 2);
  assert.equal(unknown.deployment_metrics.repeated_context_queries, "unavailable");
});

test("AB/BA excludes absent and partial document telemetry even if stale numeric values exist", async () => {
  const { summarizePairs } = await import("../scripts/run-codex-host-abba.mjs");
  const plan = [{ scenario_id: "deploy-current-project", pair_index: 1, order: "AB", primary: true }];
  const common = { scenario_id: "deploy-current-project", pair_index: 1, result: "success", outcome_signature: "same", environment: { cleanup_result: "success" } };
  for (const status of ["unavailable", "partially_observed"]) {
    const report = summarizePairs([
      { ...common, run_role: "base", document_reads: { status: "observed", bytes: 100, total: 2 } },
      { ...common, run_role: "candidate", document_reads: { status, bytes: 0, total: 0 } },
    ], plan);
    assert.equal(report.primary.document_read_bytes.observed_pairs, 0);
    assert.equal(report.primary.document_read_bytes.pairwise_relative_change_median, "unavailable");
    assert.equal(report.primary.document_read_count.observed_pairs, 0);
  }
});

test("started watches are attempts and completion records do not double-count them", async () => {
  const { normalizeCodexRun } = await import("../scripts/run-codex-host-evals.mjs");
  const item = { id: "watch", type: "command_execution", command: "node /x/rainskills-tools.js watch rainbond_get_instance --input - --skill-id rainbond-ai-assistant" };
  const started = { received_ms: 1, event: { type: "item.started", item } };
  const pending = normalizeCodexRun({ timedEvents: [started], processExitMs: 2, exitCode: 0 }).deployment_metrics;
  assert.equal(pending.watch_attempts, 1);
  assert.equal(pending.watch_completed, 0);
  assert.equal(pending.watch_invocations, "unavailable");
  const completed = { received_ms: 3, event: { type: "item.completed", item: { ...item, exit_code: 0 } } };
  const finished = normalizeCodexRun({ timedEvents: [started, completed, completed], processExitMs: 4, exitCode: 0 }).deployment_metrics;
  assert.equal(finished.watch_attempts, 1);
  assert.equal(finished.watch_completed, 1);
  assert.equal(finished.watch_invocations, 1);
});
