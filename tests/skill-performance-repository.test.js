"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");

test("repository performance scenarios produce deterministic diagnostics", async () => {
  const { runRepositoryBenchmark } = await import("../scripts/run-skill-performance-benchmark.mjs");
  const first = runRepositoryBenchmark({ root });
  const second = runRepositoryBenchmark({ root });
  assert.deepEqual(second, first);
  assert.equal(first.schema, "rainskills.repository-performance.v2");
  assert.equal(first.scenarios.length, 8);
  assert.equal(first.summary.scenario_count, 8);
  for (const scenario of first.scenarios) {
    assert.equal(scenario.benchmark_layer, "repository");
    assert.equal(scenario.data_source, "static_bundle_and_mock_trace");
    assert.equal(scenario.result, "diagnostics_complete");
    assert.equal(scenario.routing.status, "not_executed");
    assert.equal(scenario.safety.status, "not_executed");
    assert(Number.isSafeInteger(scenario.markdown_bytes_read));
    assert(Number.isSafeInteger(scenario.mock.backend_requests));
    assert(Number.isSafeInteger(scenario.mock.transport_bytes));
  }
});


test("static measurements include mandatory gates and never present mock calls as real", async () => {
  const fs = require("node:fs");
  const { runRepositoryBenchmark } = await import("../scripts/run-skill-performance-benchmark.mjs");
  const report = runRepositoryBenchmark({ root });
  const deploy = report.scenarios.find((s) => s.scenario_id === "deploy-current-project");
  const gate = "rainbond-app-assistant/references/generated/runtime-gate.md";
  assert(deploy.references_opened.some((ref) => ref.path === gate));
  assert.equal(deploy.references_opened.filter((ref) => ref.path === gate).length, 1);
  assert.equal(deploy.markdown_bytes_read, deploy.entry_bytes + deploy.references_opened.reduce((n, ref) => n + fs.statSync(path.join(root, ref.path)).size, 0));
  assert.equal(deploy.tool_calls, "unavailable");
  assert.equal(deploy.poll_calls, "unavailable");
  assert.equal(deploy.safety.status, "not_executed");
  assert.equal(report.provenance.profile, "cli");
  assert.match(report.provenance.content_sha256, /^[a-f0-9]{64}$/);
  assert.equal(report.summary.total_tool_calls, "unavailable");
  assert.equal(report.summary.mock.total_tool_calls, 8);
});

test("selected profile reads exclude CLI-only documents and report unsupported entrypoints", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const { spawnSync } = require("node:child_process");
  const { runRepositoryBenchmark } = await import("../scripts/run-skill-performance-benchmark.mjs");
  const generated = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-benchmark-embedded-"));
  try {
    const built = spawnSync(process.execPath, [path.join(root, "scripts/build-skill-profile.mjs"), "--profile", "embedded", "--source-root", root, "--revision", "test-pinned-sha", "--output", generated], { encoding: "utf8" });
    assert.equal(built.status, 0, built.stderr);
    const report = runRepositoryBenchmark({ root, skillsRoot: generated });
    assert.equal(report.provenance.profile, "embedded");
    assert.equal(report.provenance.source_revision, "test-pinned-sha");
    assert.equal(report.scenarios.find((s) => s.scenario_id === "initialize-monorepo").result, "unavailable");
    assert(report.scenarios.filter((s) => s.result !== "unavailable").every((s) => s.references_opened.some((f) => f.path.endsWith("/runtime-gate.md"))));
    assert(report.scenarios.every((s) => !(s.references_opened || []).some((f) => /runtime-(commands|hosts)\.md$/.test(f.path))));
  } finally { fs.rmSync(generated, { recursive: true, force: true }); }
});


test("benchmark CLI accepts explicit profile paths and rejects ambiguous arguments", async () => {
  const { parseBenchmarkArgs } = await import("../scripts/run-skill-performance-benchmark.mjs");
  assert.deepEqual(parseBenchmarkArgs(["--skills-root", "/tmp/profile", "--output", "/tmp/report.json"]), { skillsRoot: "/tmp/profile", output: "/tmp/report.json" });
  for (const args of [["--output"], ["--other", "/tmp"], ["--output", "/tmp/a", "--output", "/tmp/b"]]) assert.throws(() => parseBenchmarkArgs(args), /Usage:/);
});
