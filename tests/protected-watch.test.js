"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { executeProtectedWatch, validateWatchInput } = require("../bin/protected-watch.js");
const { parseCommand } = require("../bin/rainskills-tools.js");
const tool = "rainbond_get_component_events";
const binding = {
  endpoint: "https://console.example", credential: "private-token", skillId: "rainbond-app-assistant", contentFingerprint: "a".repeat(64), bundleFingerprint: "b".repeat(64), packageVersion: "test", rootSkillId: "rainbond-app-assistant"
};
const input = (extra = {}) => ({
  schema: "rainskills.watch.v1.request", arguments: {
    team_name: "dev", region_name: "local", app_id: 1, service_id: "svc", event_id: "event"
  }, status_path: "status", terminal_values: ["success", "failed"], failure_values: ["failed"], interval_ms: 5000, ...extra
});
function setup(t) {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "watch-test-"));
  t.after(() => fs.rmSync(homeDir, {
    recursive: true, force: true
  }));
  return {
    homeDir, binding
  };
}
test("watch CLI accepts only stdin and is separate from legacy poll", () => {
  assert.equal(parseCommand(["watch", tool, "--input", "-", "--skill-id", binding.skillId]).command, "watch");
  assert.throws(() => validateWatchInput("rainbond_create_app", input()), /read-only/);
  for (const extra of [
    {
      timeout_ms: 900001
    }, {
      interval_ms: 0
    }, {
      max_attempts: 181
    }, {
      receipt: "../../auth.json"
    }, {
      output_path: "/tmp/out"
    }, {
      failure_values: ["other"]
    }, {
      arguments: {
        app_id: 1
      }
    }
  ])
    assert.throws(() => validateWatchInput(tool, input(extra)));
});
for (const duration of [90000, 180000])
  test(`watch completes ${duration / 1000}s job without another model call`, async (t) => {
    const config = setup(t);
    let time = 1000000;
    let reads = 0;
    const out = await executeProtectedWatch(tool, input(), {
      ...config, now: () => time, sleep: async (ms) => {
        time += ms;
      }, callTool: async (_name, _args, opts) => {
        reads++;
        assert(opts.timeoutMs <= 60000);
        return {
          status: time >= 1000000 + duration ? "success" : "building"
        };
      }
    });
    assert.equal(out.completed, true);
    assert.equal(out.elapsed_ms, duration);
    assert.deepEqual(out.transitions.map(x => x.state), ["building", "success"]);
    assert.equal(out.attempts, reads);
    assert.equal(out.remote_cancelled, false);
    const stored = fs.readFileSync(path.join(config.homeDir, ".rainbond", "watches", out.receipt + ".json"), "utf8");
    assert(!stored.includes("private-token"));
    assert(!stored.includes("console.example"));
  });
test("resume preserves attempts/deadline and rejects identity or input drift", async (t) => {
  const config = setup(t);
  let time = 1000000;
  const first = await executeProtectedWatch(tool, input({
    timeout_ms: 120000
  }), {
    ...config, now: () => time, callTool: async () => {
      throw Error("token=secret raw server failure");
    }
  });
  assert.equal(first.blocker, "read-failed");
  assert.equal(first.attempts, 1);
  assert(!JSON.stringify(first).includes("secret"));
  for (const changed of [
    {
      binding: {
        ...binding, credential: "new-token"
      }
    }, {
      binding: {
        ...binding, contentFingerprint: "b".repeat(64)
      }
    }
  ])
    await assert.rejects(executeProtectedWatch(tool, input({
      timeout_ms: 120000, receipt: first.receipt
    }), {
      ...config, ...changed, now: () => time, callTool: async () => ({
        status: "success"
      })
    }), /binding/);
  await assert.rejects(executeProtectedWatch(tool, input({
    timeout_ms: 240000, receipt: first.receipt
  }), {
    ...config, now: () => time, callTool: async () => ({
      status: "success"
    })
  }), /binding/);
  time += 120001;
  let reads = 0;
  const next = await executeProtectedWatch(tool, input({
    timeout_ms: 120000, receipt: first.receipt
  }), {
    ...config, now: () => time, callTool: async () => {
      reads++;
      return {
        status: "success"
      };
    }
  });
  assert.equal(next.blocker, "timeout");
  assert.equal(next.attempts, 1);
  assert.equal(reads, 0);
});
test("attempt reservation survives transport failure; unchanged states not repeated on resume", async (t) => {
  const config = setup(t);
  let time = 1000000;
  let count = 0;
  const first = await executeProtectedWatch(tool, input({
    max_attempts: 3
  }), {
    ...config, now: () => time, sleep: async (ms) => time += ms, callTool: async () => {
      if (++count === 2)
        throw Error("offline");
      return {
        status: "building"
      };
    }
  });
  assert.equal(first.attempts, 2);
  const second = await executeProtectedWatch(tool, input({
    max_attempts: 3, receipt: first.receipt
  }), {
    ...config, now: () => time, callTool: async () => ({
      status: "building"
    })
  });
  assert.equal(second.attempts, 3);
  assert.equal(second.blocker, "attempt-budget-exhausted");
  assert.equal(second.transitions.length, 0);
});
test("same-target concurrent watcher is rejected and cancellation does not cancel remote", async (t) => {
  const config = setup(t);
  const controller = new AbortController();
  let entered;
  const started = new Promise(r => entered = r);
  const first = executeProtectedWatch(tool, input(), {
    ...config, signal: controller.signal, callTool: async () => {
      entered();
      return new Promise(() => {
      });
    }
  });
  await started;
  await assert.rejects(executeProtectedWatch(tool, input({
    timeout_ms: 10000
  }), {
    ...config, callTool: async () => ({
      status: "success"
    })
  }), /active/);
  controller.abort();
  const result = await first;
  assert.equal(result.blocker, "cancelled");
  assert.equal(result.remote_cancelled, false);
});
test("symlinked store and symlinked receipt are refused", async (t) => {
  const config = setup(t);
  const other = path.join(config.homeDir, "other");
  fs.mkdirSync(other);
  fs.symlinkSync(other, path.join(config.homeDir, ".rainbond"));
  await assert.rejects(executeProtectedWatch(tool, input(), {
    ...config, callTool: async () => ({
      status: "success"
    })
  }), /private|symlink/);
  fs.unlinkSync(path.join(config.homeDir, ".rainbond"));
  const first = await executeProtectedWatch(tool, input(), {
    ...config, callTool: async () => ({
      status: "success"
    })
  });
  const state = path.join(config.homeDir, ".rainbond", "watches", first.receipt + ".json");
  fs.unlinkSync(state);
  fs.symlinkSync(path.join(other, "target"), state);
  await assert.rejects(executeProtectedWatch(tool, input({
    receipt: first.receipt
  }), {
    ...config, callTool: async () => ({
      status: "success"
    })
  }), /private|symlink/);
});
test("failure and unavailable state stop immediately without hidden retry", async (t) => {
  for (const response of [{
      status: "failed", password: "secret"
    }, {
      missing: true
    }, {
      status: "Bearer private-secret"
    }]) {
    const config = setup(t);
    let reads = 0;
    const out = await executeProtectedWatch(tool, input(), {
      ...config, callTool: async () => {
        reads++;
        return response;
      }
    });
    assert.equal(reads, 1);
    assert.equal(out.completed, false);
    assert(!JSON.stringify(out).includes("private-secret"));
  }
});
test("service-only terminal evidence cannot be replayed as fresh readiness", async (t) => {
  const config = setup(t);
  const args = {
    ...input().arguments
  };
  delete args.event_id;
  const first = await executeProtectedWatch(tool, input({
    arguments: args
  }), {
    ...config, callTool: async () => ({
      status: "success"
    })
  });
  let reads = 0;
  const reused = await executeProtectedWatch(tool, input({
    arguments: args, receipt: first.receipt
  }), {
    ...config, callTool: async () => {
      reads++;
      return {
        status: "building"
      };
    }
  });
  assert.equal(reused.completed, false);
  assert.equal(reused.blocker, "target-event-required");
  assert.equal(reads, 0);
  assert.equal(reused.checkpoint_reused, true);
});
test("invalid checkpoints never manufacture completion and notification failure loses no result", async (t) => {
  const config = setup(t);
  const first = await executeProtectedWatch(tool, input(), {
    ...config, onProgress: async () => {
      throw Error("UI offline");
    }, callTool: async () => ({
      status: "success"
    })
  });
  assert.equal(first.completed, true);
  const file = path.join(config.homeDir, ".rainbond/watches", first.receipt + ".json");
  const state = JSON.parse(fs.readFileSync(file));
  for (const delta of [
    {
      terminal: "true"
    }, {
      failed: "false"
    }, {
      unchanged: -1
    }, {
      observed_at: "date"
    }, {
      previous: "building", terminal: true
    }
  ]) {
    fs.writeFileSync(file, JSON.stringify({
      ...state, ...delta
    }));
    await assert.rejects(executeProtectedWatch(tool, input({
      receipt: first.receipt
    }), {
      ...config, callTool: async () => ({
        status: "success"
      })
    }), /checkpoint/);
  }
});
test("live wait tools retain their sixty-second backend bound and bundle identity", async (t) => {
  assert.throws(() => validateWatchInput("rainbond_wait_for_build_completion", input({
    arguments: {
      event_id: "event", service_id: "svc", timeout: 61
    }
  })), /timeout/);
  const config = setup(t);
  const first = await executeProtectedWatch(tool, input(), {
    ...config, callTool: async () => ({
      status: "success"
    })
  });
  await assert.rejects(executeProtectedWatch(tool, input({
    receipt: first.receipt
  }), {
    ...config, binding: {
      ...binding, bundleFingerprint: "c".repeat(64)
    }, callTool: async () => ({
      status: "success"
    })
  }), /binding/);
});
test("hung read is aborted at deadline and remote cancellation is never claimed", async (t) => {
  const config = setup(t);
  let aborted = false;
  const result = await executeProtectedWatch(tool, input({
    timeout_ms: 25
  }), {
    ...config, callTool: async (_name, _args, { signal }) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise(() => {
      });
    }
  });
  assert.equal(aborted, true);
  assert.equal(result.attempts, 1);
  assert.equal(result.blocker, "timeout");
  assert.equal(result.remote_cancelled, false);
});
test("dead process lock may recover but unknown/live owner is never displaced", async (t) => {
  const config = setup(t);
  const first = await executeProtectedWatch(tool, input(), {
    ...config, callTool: async () => {
      throw Error("offline");
    }
  });
  const lock = path.join(config.homeDir, ".rainbond/watches", first.receipt + ".lock");
  fs.writeFileSync(lock, JSON.stringify({
    pid: process.pid, nonce: "live"
  }), {
    mode: 0o600
  });
  await assert.rejects(executeProtectedWatch(tool, input({
    receipt: first.receipt
  }), {
    ...config, callTool: async () => ({
      status: "success"
    })
  }), /active/);
  fs.unlinkSync(lock);
  const resumed = await executeProtectedWatch(tool, input({
    receipt: first.receipt
  }), {
    ...config, callTool: async () => ({
      status: "success"
    })
  });
  assert.equal(resumed.attempts, 2);
});
test("terminal retryability is advisory and never invokes an automatic retry", async (t) => {
  const config = setup(t);
  let reads = 0;
  const out = await executeProtectedWatch(tool, input({
    retryable_values: ["failed"]
  }), {
    ...config, callTool: async () => {
      reads++;
      return {
        status: "failed"
      };
    }
  });
  assert.equal(reads, 1);
  assert.equal(out.retryable, true);
  assert.equal(out.completed, false);
});
test("structured platform refusals stop before considering a misleading running status", async (t) => {
  for (const response of [
    {
      status: "building", code: 403
    }, {
      status: "building", code: 429
    }, {
      data: {
        status: "building", success: false
      }
    }, {
      status: "building", platform_blocked: true
    }
  ]) {
    const config = setup(t);
    let calls = 0;
    const out = await executeProtectedWatch(tool, input({
      timeout_ms: 10
    }), {
      ...config, callTool: async () => {
        calls++;
        return response;
      }
    });
    assert.equal(calls, 1);
    assert.equal(out.completed, false);
    assert.match(out.blocker, /forbidden|platform-blocked|rate-limited|platform-error/);
  }
});
test("classified refusals are latched across receipt and implicit resumes", async (t) => {
  const errors = [
    ["E_UNAUTHORIZED", 401, "authorization-required"], ["E_FORBIDDEN", 403, "forbidden"],
    ["E_CONFLICT", 409, "platform-blocked"], ["E_RATE_LIMIT", 429, "rate-limited"],
    ["E_PLATFORM_UNAVAILABLE", 503, "platform-blocked"],
  ];
  for (const [code, statusCode, blocker] of errors) {
    const config = setup(t);
    let calls = 0;
    const first = await executeProtectedWatch(tool, input(), {
      ...config, callTool: async () => {
        calls++;
        throw Object.assign(Error("private response body"), {
          code, statusCode
        });
      }
    });
    assert.equal(first.blocker, blocker);
    assert.equal(first.retryable, false);
    assert.equal(first.completed, false);
    for (const request of [input({
        receipt: first.receipt
      }), input()]) {
      const next = await executeProtectedWatch(tool, request, {
        ...config, callTool: async () => {
          calls++;
          return {
            status: "success"
          };
        }
      });
      assert.equal(next.blocker, blocker);
      assert.equal(next.attempts, 1);
      assert.equal(next.retryable, false);
    }
    assert.equal(calls, 1);
  }
});
test("dead watcher lock recovery preserves the existing reserved read count", async t => {
  const { spawnSync } = require("node:child_process");
  const config = setup(t);
  const first = await executeProtectedWatch(tool, input(), {
    ...config,
    callTool: async () => { throw new Error("connection interrupted"); },
  });
  const exited = spawnSync(process.execPath, ["-e", ""], { encoding: "utf8" });
  assert.equal(exited.status, 0);
  const lock = path.join(config.homeDir, ".rainbond/watches", first.receipt + ".lock");
  fs.writeFileSync(lock, JSON.stringify({ pid: exited.pid, nonce: "dead-watcher" }), { mode: 0o600 });
  let reusedPid = false;
  try { process.kill(exited.pid, 0); reusedPid = true; } catch (error) { assert.equal(error.code, "ESRCH"); }
  const resumed = () => executeProtectedWatch(tool, input({ receipt: first.receipt }), {
    ...config,
    callTool: async () => ({ status: "success" }),
  });
  if (reusedPid) await assert.rejects(resumed(), /active/);
  else {
    const result = await resumed();
    assert.equal(result.attempts, 2);
    assert.equal(result.completed, true);
    assert.equal(result.verification_scope, "operation_state_only");
  }
});

for (const jobDurationMs of [90_000, 180_000]) {
  test(`blocking server waits track a ${jobDurationMs / 1000}s build with transport grace`, async t => {
    const config = setup(t);
    const start = 1_000_000;
    let clock = start;
    const requests = [];
    const request = input({
      arguments: { ...input().arguments, timeout: 60 },
      interval_ms: 1000,
      timeout_ms: 240_000,
    });
    const original = JSON.stringify(request);
    const result = await executeProtectedWatch("rainbond_wait_for_build_completion", request, {
      ...config,
      now: () => clock,
      sleep: async milliseconds => { clock += milliseconds; },
      callTool: async (_name, args, options) => {
        requests.push({ timeout: args.timeout, timeoutMs: options.timeoutMs });
        assert(args.timeout * 1000 < options.timeoutMs, "server wait must leave transport grace");
        assert(options.timeoutMs <= 60_000);
        const serverWait = Math.min(args.timeout * 1000, Math.max(0, start + jobDurationMs - clock));
        clock += serverWait + 1000; // actual response parsing/network overhead
        return { status: clock >= start + jobDurationMs ? "success" : "building" };
      },
    });
    assert.equal(result.completed, true);
    assert.equal(result.blocker, null);
    assert(result.attempts > 1);
    assert(result.elapsed_ms >= jobDurationMs);
    assert(result.elapsed_ms <= request.timeout_ms);
    assert.equal(result.remaining_ms, request.timeout_ms - result.elapsed_ms);
    assert.equal(JSON.stringify(request), original, "dispatch slicing must not change request binding");
    assert.deepEqual(result.transitions.map(item => item.state), ["building", "success"]);
    assert(requests.every(item => item.timeout <= 55));
  });
}

test("final wait slices fit remaining budget and impossible final reads are not dispatched", async t => {
  const config = setup(t);
  let clock = 1_000_000;
  const durations = [];
  const request = input({ arguments: { ...input().arguments, timeout: 60 }, interval_ms: 1000, timeout_ms: 70_000 });
  const options = {
    ...config,
    now: () => clock,
    sleep: async milliseconds => { clock += milliseconds; },
    callTool: async (_name, args, limits) => {
      assert(args.timeout * 1000 + 1000 < limits.timeoutMs);
      durations.push(args.timeout);
      clock += args.timeout * 1000 + 1000;
      return { status: "building" };
    },
  };
  const result = await executeProtectedWatch("rainbond_wait_for_build_completion", request, options);
  assert.equal(result.blocker, "insufficient-observation-budget");
  assert.deepEqual(durations, [55, 8]);
  assert.equal(result.attempts, 2);
  assert.equal(result.remaining_ms, 3000);
  const resumed = await executeProtectedWatch("rainbond_wait_for_build_completion", { ...request, receipt: result.receipt }, options);
  assert.equal(resumed.attempts, 2);
  assert.equal(durations.length, 2);
  assert.equal(resumed.remaining_ms, 3000);
});

test("known waits with less than minimum safe slice reserve no read; generic tool timeout units stay unchanged", async t => {
  let calls = 0;
  const known = await executeProtectedWatch("rainbond_wait_for_build_completion", input({
    arguments: { ...input().arguments, timeout: 60 }, timeout_ms: 5999,
  }), { ...setup(t), now: () => 1_000_000, callTool: async () => { calls++; return { status: "success" }; } });
  assert.equal(known.blocker, "insufficient-observation-budget");
  assert.equal(known.attempts, 0);
  assert.equal(calls, 0);
  const generic = await executeProtectedWatch(tool, input({ arguments: { ...input().arguments, timeout: 10_000 } }), {
    ...setup(t),
    callTool: async (_name, args) => { assert.equal(args.timeout, 10_000); return { status: "success" }; },
  });
  assert.equal(generic.completed, true);
});
