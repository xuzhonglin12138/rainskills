"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { cliFixture } = require("./helpers/cli-fixture.js");
test("public watch executes a schema-validated read and returns opaque resumable evidence", async (t) => {
  let calls = 0;
  const fixture = await cliFixture(t, ({ name, arguments: args }) => {
    calls++;
    assert.equal(name, "rainbond_wait_for_build_completion");
    assert.equal(args.event_id, "verified-event");
    return {
      structuredContent: {
        status: "success", secret: "must-not-leak"
      }
    };
  }, [
    {
      name: "rainbond_wait_for_build_completion", inputSchema: {
        type: "object", required: ["event_id"]
      }
    }
  ]);
  const input = {
    schema: "rainskills.watch.v1.request", arguments: {
      event_id: "verified-event", service_id: "svc", app_id: 22, timeout: 60
    }, status_path: "status", terminal_values: ["success", "failed"], failure_values: ["failed"]
  };
  const result = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], input);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.value.completed, true);
  assert.match(result.value.receipt, /^[a-f0-9]{64}$/);
  assert.equal(calls, 1);
  assert(!result.stdout.includes("must-not-leak"));
  const next = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], {
    ...input, receipt: result.value.receipt
  });
  assert.equal(next.code, 0, next.stderr);
  assert.equal(next.value.observed_at, result.value.observed_at);
  assert.equal(calls, 1);
  const changed = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], {
    ...input, receipt: result.value.receipt, timeout_ms: 5000
  });
  assert.notEqual(changed.code, 0);
  assert.equal(calls, 1);
  const state = fs.readFileSync(path.join(fixture.home, ".rainbond/watches", result.value.receipt + ".json"), "utf8");
  assert(!state.includes("test-jwt"));
});
test("SIGTERM aborts an in-flight CLI read and preserves its reserved attempt receipt", async (t) => {
  const { spawn } = require("node:child_process");
  let entered;
  const requestStarted = new Promise(resolve => entered = resolve);
  const fixture = await cliFixture(t, async () => {
    entered();
    return new Promise(() => {
    });
  }, [
    {
      name: "rainbond_wait_for_build_completion", inputSchema: {
        type: "object", required: ["event_id", "timeout"]
      }
    }
  ]);
  const child = spawn(process.execPath, [
    path.join(__dirname, "../bin/rainskills-tools.js"), "watch", "rainbond_wait_for_build_completion", "--input", "-", "--skill-id", "rainbond-fullstack-bootstrap"
  ], {
    env: {
      ...process.env, HOME: fixture.home, RAINSKILLS_CREDENTIAL_SOURCE: "", RAINSKILLS_TELEMETRY_DISABLED: "1"
    }, stdio: ["pipe", "pipe", "pipe"]
  });
  t.after(() => child.kill("SIGKILL"));
  let stdout = "";
  child.stdout.on("data", chunk => stdout += chunk);
  child.stderr.resume();
  const exited = new Promise(resolve => child.once("close", code => resolve(code)));
  child.stdin.end(JSON.stringify({
    schema: "rainskills.watch.v1.request", arguments: {
      event_id: "abort-event", service_id: "svc", timeout: 60
    }, status_path: "status", terminal_values: ["success", "failed"], failure_values: ["failed"]
  }));
  await requestStarted;
  child.kill("SIGTERM");
  assert.equal(await exited, 0);
  const output = JSON.parse(stdout);
  assert.equal(output.blocker, "cancelled");
  assert.equal(output.attempts, 1);
  assert.equal(output.remote_cancelled, false);
  const record = JSON.parse(fs.readFileSync(path.join(fixture.home, ".rainbond/watches", output.receipt + ".json")));
  assert.equal(record.attempts, 1);
});
for (const [httpStatus, blocker] of [
  [401, "authorization-required"], [403, "forbidden"], [409, "platform-blocked"], [429, "rate-limited"], [503, "platform-blocked"]
]) {
  test(`CLI HTTP ${httpStatus} refusal is non-resumable and preserves its checkpoint`, async (t) => {
    let calls = 0;
    const fixture = await cliFixture(t, (_args, res) => {
      calls++;
      res.writeHead(httpStatus, {
        "Content-Type": "application/json"
      });
      res.end(JSON.stringify({
        error: "private refusal detail"
      }));
    }, [
      {
        name: "rainbond_wait_for_build_completion", inputSchema: {
          type: "object", required: ["event_id"]
        }
      }
    ]);
    const request = {
      schema: "rainskills.watch.v1.request", arguments: {
        event_id: "refusal-event", service_id: "svc", timeout: 60
      }, status_path: "status", terminal_values: ["success", "failed"], failure_values: ["failed"]
    };
    const first = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], request);
    assert.equal(first.code, 0, first.stderr);
    assert.equal(first.value.blocker, blocker);
    assert.equal(first.value.retryable, false);
    assert.equal(first.value.completed, false);
    assert(!first.stdout.includes("private refusal"));
    const again = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], {
      ...request, receipt: first.value.receipt
    });
    assert.equal(again.code, 0, again.stderr);
    assert.equal(again.value.blocker, blocker);
    assert.equal(again.value.attempts, 1);
    assert.equal(calls, 1);
  });
}
test("CLI structured MCP refusal code remains non-retryable", async (t) => {
  let calls = 0;
  const fixture = await cliFixture(t, () => {
    calls++;
    return {
      isError: true, structuredContent: {
        error_code: "E_FORBIDDEN", error: "private refusal"
      }
    };
  }, [
    {
      name: "rainbond_wait_for_build_completion", inputSchema: {
        type: "object", required: ["event_id"]
      }
    }
  ]);
  const request = {
    schema: "rainskills.watch.v1.request", arguments: {
      event_id: "mcp-error", service_id: "svc", timeout: 60
    }, status_path: "status", terminal_values: ["success", "failed"], failure_values: ["failed"]
  };
  const first = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], request);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.value.blocker, "forbidden");
  assert.equal(first.value.retryable, false);
  const again = await fixture.run(["watch", "rainbond_wait_for_build_completion", "--input", "-"], {
    ...request, receipt: first.value.receipt
  });
  assert.equal(again.value.blocker, "forbidden");
  assert.equal(calls, 1);
});
