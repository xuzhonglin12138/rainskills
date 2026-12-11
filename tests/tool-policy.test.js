"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { classifyTool } = require("../bin/tool-policy.js");
const { BridgeError, EXIT, errorResult } = require("../bin/bridge-errors.js");
test("only proven read operations bypass confirmation", () => {
  assert.equal(classifyTool("rainbond_wait_for_build_completion"), "read");
  for (const tool of ["ports", "dependency", "storage", "connection_envs", "envs"]) {
    assert.equal(classifyTool(`rainbond_manage_component_${tool}`, { operation: "summary" }), "read");
    assert.equal(classifyTool(`rainbond_manage_component_${tool}`, { operation: "delete" }), "destructive");
    assert.equal(classifyTool(`rainbond_manage_component_${tool}`, { operation: "unknown" }), "write");
  }
  assert.equal(classifyTool("rainbond_wait_and_deploy"), "write");
  assert.equal(classifyTool("rainbond_get_and_delete_resource"), "destructive");
  for (const tool of [
    "rainbond_check_component",
    "rainbond_check_helm_app",
    "rainbond_check_yaml_app",
    "rainbond_get_component_check_result",
    "rainbond_get_yaml_app_check_result",
  ]) {
    assert.equal(classifyTool(tool), "write");
  }
});

test("409 conflict and 429 rate-limit emit terminal stop_and_report_blocker guidance", () => {
  for (const code of ["E_CONFLICT", "E_RATE_LIMIT"]) {
    const out = errorResult(new BridgeError("blocked", EXIT.TOOL, { status_code: code === "E_CONFLICT" ? 409 : 429 }, code));
    assert.equal(out.next_action, "stop_and_report_blocker");
    assert.equal(out.retryable, false);
    assert.match(out.guidance, /STOP mutating immediately/);
  }
});
