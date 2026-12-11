"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  TEST_SCRIPTS,
  runTestSuite,
} = require("../scripts/run-test-suite.js");

test("test suite runner isolates every child from production telemetry", () => {
  const calls = [];
  const status = runTestSuite({
    env: { PATH: "/usr/bin", RAINSKILLS_TELEMETRY_DISABLED: "0" },
    platform: "win32",
    spawnImpl(command, args, options) {
      calls.push({ command, args, options });
      return { status: 0 };
    },
  });

  assert.equal(status, 0);
  assert.equal(calls.length, TEST_SCRIPTS.length);
  assert(calls.every((call) => call.command === "npm.cmd"));
  assert.deepEqual(
    calls.map((call) => call.args),
    TEST_SCRIPTS.map((script) => ["run", script])
  );
  assert(calls.every((call) => call.options.env.RAINSKILLS_TELEMETRY_DISABLED === "1"));
  assert(calls.every((call) => call.options.env.RAINSKILLS_PACKAGE_VERSION === "test"));
  assert(calls.every((call) => call.options.stdio === "inherit"));
});

test("test suite runner stops after the first failed child", () => {
  let calls = 0;
  const status = runTestSuite({
    spawnImpl() {
      calls += 1;
      return { status: calls === 2 ? 7 : 0 };
    },
  });

  assert.equal(status, 7);
  assert.equal(calls, 2);
});

test("npm test schedules the new deployment regression files exactly once", () => {
  const scripts = require("../package.json").scripts;
  assert.equal(scripts.test, "node scripts/run-test-suite.js");
  const scheduled = [];
  assert.equal(runTestSuite({
    spawnImpl(_command, args) {
      const script = scripts[args[1]];
      assert.equal(typeof script, "string", `missing npm script ${args[1]}`);
      scheduled.push(script);
      return { status: 0 };
    },
  }), 0);
  const coverage = {
    "test:runtime-contract-generation": ["tests/runtime-contract-layers.test.js", "tests/command-schema-discovery.test.js"],
    "test:handoff-context": ["tests/runtime-handoff-extensions.test.js"],
    "test:protected-poll": ["tests/protected-watch.test.js", "tests/watch-cli.test.js"],
    "test:deployment-workflow": ["tests/deployment-workflow.test.js", "tests/workflow-cli.test.js", "tests/workflow-store.test.js"],
  };
  const files = scheduled.flatMap((command) => command.split(/\s+/));
  for (const [group, expected] of Object.entries(coverage)) {
    assert(TEST_SCRIPTS.includes(group), `${group} is not scheduled by npm test`);
    const tokens = scripts[group].split(/\s+/);
    assert.deepEqual(tokens.slice(0, 2), ["node", "--test"]);
    for (const file of expected) {
      assert(tokens.includes(file), `${group} omits ${file}`);
      assert.equal(files.filter((candidate) => candidate === file).length, 1, `${file} must run exactly once`);
    }
  }
});
