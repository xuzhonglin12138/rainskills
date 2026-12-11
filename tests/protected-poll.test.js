"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const poll = require("../bin/protected-poll.js");
const { parseCommand } = require("../bin/rainskills-tools.js");

const root = path.resolve(__dirname, "..");

function input(overrides = {}) {
  return {
    arguments: { instance_id: "instance-1" },
    status_path: "status",
    terminal_values: ["Running", "Failed"],
    failure_values: ["Failed"],
    retryable_values: ["Creating"],
    max_attempts: 5,
    interval_ms: 0,
    timeout_ms: 60_000,
    ...overrides,
  };
}

test("poll input is bounded and read-only", () => {
  assert.throws(() => poll.validatePollInput("rainbond_create_instance", input()), /read-only/i);
  assert.throws(() => poll.validatePollInput("rainbond_get_instance", input({ max_attempts: 13 })), /max_attempts/i);
  assert.throws(() => poll.validatePollInput("rainbond_get_instance", input({ interval_ms: 10_001 })), /interval/i);
  assert.throws(() => poll.validatePollInput("rainbond_get_instance", input({ timeout_ms: 60_001 })), /timeout/i);
  assert.throws(() => poll.validatePollInput("rainbond_get_instance", input({ status_path: "__proto__.x" })), /status_path/i);
  assert.doesNotThrow(() => poll.validatePollInput("rainbond_get_instance", input()));
});

test("component convergence preserves each sixty-second read and delegates continuation to the current Gate", () => {
  for (const relativePath of [
    "rainbond-app-assistant/references/mainline.md",
    "rainbond-fullstack-bootstrap/modules/44-source-build-rules.md",
    "rainbond-fullstack-bootstrap/modules/45-package-rules.md",
    "rainbond-opensource-app-deploy/references/deployment-workflow.md",
  ]) {
    const content = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(content, /rainbond_wait_for_build_completion\(timeout=60\)/, relativePath);
    assert.match(content, /status=running/, relativePath);
    assert.match(content, /当前 Runtime Gate.*同一 event.*累计预算/, relativePath);
    assert.match(content, /禁止重放构建.*手工 sleep.*后台日志采集/, relativePath);
    assert.match(content, /预算、取消、结果未知或平台故障时停止/, relativePath);
    assert.doesNotMatch(content, /status=running[^\n]*(?:立即结束当前回复|end the current turn)/i, relativePath);
    assert.doesNotMatch(content, /running[^\n]*never authorizes another wait in the current turn/i, relativePath);
  }
});

test("CLI Gate allows only a protected same-event watch without resetting or replaying work", () => {
  const content = fs.readFileSync(path.join(root, "contracts/runtime/cli-base.md"), "utf8");
  assert.match(content, /overlay.*只读 `watch`.*原 event\/service.*身份/);
  assert.match(content, /保持同一宿主句柄至终态或有界暂停/);
  assert.match(content, /rainbond_wait_for_build_completion\(timeout=60\)/);
  assert.match(content, /`poll`.*最多 60 秒的一次观察/);
  assert.match(content, /receipt 恢复不重置预算、不重放写/);
  assert.match(content, /禁止自己写 sleep\/后台采集循环/);
  assert.match(content, /取消观察不证明远端已停/);
  assert.doesNotMatch(content, /status=running[^\n]*(?:立即结束当前回复|end the current turn)/i);
});

test("open-source deployment and image-pull guidance use the declared protected watch", () => {
  const id = "rainbond-opensource-app-deploy";
  const YAML = require("yaml");
  const overlay = YAML.parse(fs.readFileSync(path.join(root, "contracts/runtime/skills", `${id}.yaml`), "utf8"));
  assert(overlay.command_set.includes("watch"));
  assert(overlay.cli_only_commands.includes("watch"));
  const commands = fs.readFileSync(path.join(root, id, "references/generated/runtime-commands.md"), "utf8");
  const contract = JSON.parse(commands.match(/```json\n([\s\S]*?)\n```/)[1]);
  assert.equal(contract.input_commands.watch.stdin_schema_source, "schemas/generated/watch.schema.yaml");
  assert(fs.existsSync(path.join(root, id, contract.input_commands.watch.stdin_schema_source)));
  for (const name of ["deployment-workflow.md", "failure-mode-playbook.md"]) {
    const content = fs.readFileSync(path.join(root, id, "references", name), "utf8");
    assert.match(content, /same protected watch handle/);
    assert.match(content, /same anchored event/);
    assert.doesNotMatch(content, /running[^\n]*(?:end the turn|end the current turn|never authorizes another wait)/i);
  }
});

test("embedded observation remains limited to real server capabilities, never a claimed client watch", () => {
  const content = fs.readFileSync(path.join(root, "contracts/runtime/embedded-base.md"), "utf8");
  assert.match(content, /长任务只使用服务端明确提供的跟踪能力/);
  assert.match(content, /不提供客户端 watch/);
  assert.match(content, /缺能力时保留 event.*恢复方式/);
  assert.match(content, /不运行 shell\/Node\/curl\/本机 CLI/);
  assert.match(content, /未知写先查询.*禁止重放或换传输/);
});

test("poll keeps unchanged states inside CLI and emits only transitions", async () => {
  const statuses = ["Creating", "Creating", "Creating", "Running"];
  let index = 0;
  const result = await poll.executeProtectedPoll("rainbond_get_instance", input(), {
    callTool: async () => ({ status: statuses[index++] }),
    sleep: async () => {},
    now: (() => { let value = 0; return () => value += 10; })(),
  });
  assert.equal(index, 4);
  assert.deepEqual(result.transitions.map(({ state }) => state), ["Creating", "Running"]);
  assert.equal(result.unchanged_omitted, 2);
  assert.equal(result.final_state, "Running");
  assert.equal(result.completed, true);
  assert.equal(result.blocker, null);
});

test("failure terminal state preserves blocker and retryability", async () => {
  const result = await poll.executeProtectedPoll("rainbond_get_instance", input({
    retryable_values: ["Failed"],
  }), {
    callTool: async () => ({ status: "Failed", blocker: "image-pull" }),
    sleep: async () => {},
    now: (() => { let value = 0; return () => value += 5; })(),
  });
  assert.equal(result.completed, false);
  assert.equal(result.final_state, "Failed");
  assert.equal(result.blocker, "image-pull");
  assert.equal(result.retryable, true);
});

test("read failure, timeout, and cancellation stop without hidden retries", async () => {
  let calls = 0;
  const failed = await poll.executeProtectedPoll("rainbond_get_instance", input(), {
    callTool: async () => { calls += 1; throw new Error("network"); },
    sleep: async () => {},
    now: () => 1,
  });
  assert.equal(calls, 1);
  assert.equal(failed.blocker, "read-failed");

  const timedOut = await poll.executeProtectedPoll("rainbond_get_instance", input({ timeout_ms: 1 }), {
    callTool: async () => ({ status: "Creating" }),
    sleep: async () => {},
    now: (() => { let value = 0; return () => value += 2; })(),
  });
  assert.equal(timedOut.blocker, "timeout");

  const controller = new AbortController();
  controller.abort();
  const cancelled = await poll.executeProtectedPoll("rainbond_get_instance", input(), {
    callTool: async () => ({ status: "Creating" }),
    sleep: async () => {},
    now: () => 0,
    signal: controller.signal,
  });
  assert.equal(cancelled.blocker, "cancelled");
});

test("CLI parser exposes one stdin-only poll invocation", () => {
  assert.deepEqual(parseCommand([
    "poll", "rainbond_get_ai_engine_instance", "--input", "-", "--skill-id", "rainbond-ai-assistant",
  ]), {
    command: "poll",
    toolName: "rainbond_get_ai_engine_instance",
    input: "-",
    skillId: "rainbond-ai-assistant",
  });
});

test("poll aborts a hung in-flight read at its deadline", async () => {
  let aborted = false;
  const start = Date.now();
  const result = await poll.executeProtectedPoll("rainbond_get_instance", input({ timeout_ms: 25 }), {
    callTool: (_tool, _args, { signal, timeoutMs }) => {
      assert(timeoutMs <= 25);
      signal.addEventListener("abort", () => { aborted = true; }, { once: true });
      return new Promise(() => {});
    },
  });
  assert.equal(result.blocker, "timeout");
  assert.equal(aborted, true);
  assert(Date.now() - start < 1000);
});

test("cancelling an in-flight read does not start another request", async () => {
  const controller = new AbortController();
  let calls = 0;
  const result = await poll.executeProtectedPoll("rainbond_get_instance", input(), {
    signal: controller.signal,
    callTool: () => { calls += 1; controller.abort(); return new Promise(() => {}); },
  });
  assert.equal(result.blocker, "cancelled");
  assert.equal(calls, 1);
});
