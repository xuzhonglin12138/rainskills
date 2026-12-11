"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { classifyTool } = require("./tool-policy.js");
const HASH = /^[a-f0-9]{64}$/;
const STATE = /^[A-Za-z0-9][A-Za-z0-9_. -]{0,79}$/;
const PATH = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*){0,3}$/;
const INPUT_KEYS = new Set([
  "schema", "arguments", "status_path", "terminal_values", "failure_values", "retryable_values", "interval_ms", "timeout_ms", "max_attempts", "receipt"
]);
const IDENTITY_KEYS = [
  "enterprise_id", "team_name", "region_name", "app_id", "service_id", "event_id", "instance_id", "job_id"
];
const TARGET_KEYS = ["event_id", "service_id", "instance_id", "job_id"];
const REQUEST_TIMEOUT_MS = 60_000;
const SERVER_WAIT_GRACE_MS = 5_000;

// These failures require a separate recovery decision, never receipt replay.
const NON_RESUMABLE = new Set([
  "authorization-required", "forbidden", "rate-limited", "platform-blocked", "request-rejected", "platform-error"
]);
const SAFE_ERROR_CODES = Object.freeze({
  E_UNAUTHORIZED: "authorization-required", E_FORBIDDEN: "forbidden",
  E_CONFLICT: "platform-blocked", E_RATE_LIMIT: "rate-limited",
  E_PLATFORM_UNAVAILABLE: "platform-blocked", E_PLATFORM: "platform-error",
});
function classifiedRefusal(value) {
  if (!value || typeof value !== "object")
    return null;
  for (const key of ["code", "error_code"]) {
    if (Object.hasOwn(SAFE_ERROR_CODES, value[key]))
      return SAFE_ERROR_CODES[value[key]];
  }
  const status = Number(value.statusCode ?? value.status_code ?? value.code);
  if (status === 401)
    return "authorization-required";
  if (status === 403)
    return "forbidden";
  if (status === 429)
    return "rate-limited";
  if (status === 409 || status >= 500 || value.platform_blocked === true)
    return "platform-blocked";
  if (status >= 400)
    return "request-rejected";
  return null;
}

function plain(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!plain(value)) return value;
  return Object.fromEntries(Object.keys(value).sort()
    .map(key => [key, canonical(value[key])]));
}

function digest(value) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

function safeState(value) {
  return typeof value === "string" && STATE.test(value)
    && !/bearer|password|token|secret|credential/i.test(value);
}

function validateWatchInput(toolName, input) {
  if (classifyTool(toolName, input?.arguments) !== "read") {
    throw new Error("watch accepts only a read-only tool");
  }
  if (!plain(input) || input.schema !== "rainskills.watch.v1.request"
      || !plain(input.arguments) || Object.keys(input).some(key => !INPUT_KEYS.has(key))) {
    throw new Error("invalid watch input");
  }
  const hasTarget = TARGET_KEYS.some(key =>
    typeof input.arguments[key] === "string" && input.arguments[key].trim());
  if (!hasTarget) {
    throw new Error("watch requires a verified event, service, instance or job identity");
  }
  const forbiddenPathKeys = ["__proto__", "constructor", "prototype"];
  if (!PATH.test(input.status_path || "")
      || input.status_path.split(".").some(key => forbiddenPathKeys.includes(key))) {
    throw new Error("invalid watch status_path");
  }
  for (const key of ["terminal_values", "failure_values", "retryable_values"]) {
    const values = input[key];
    if (key === "retryable_values" && values === undefined) continue;
    if (!Array.isArray(values) || values.length > 32
        || (key === "terminal_values" && !values.length)
        || values.some(value => !safeState(value))
        || new Set(values).size !== values.length) {
      throw new Error("invalid watch status policy");
    }
  }
  if ((input.retryable_values || []).some(value => !input.failure_values.includes(value))) {
    throw new Error("retryable watch values must be failures");
  }
  const timeout = input.arguments.timeout;
  if (toolName === "rainbond_wait_for_build_completion" && timeout !== undefined
      && (!Number.isInteger(timeout) || timeout < 1 || timeout > 60)) {
    throw new Error("wait timeout must be between 1 and 60 seconds");
  }
  if (input.failure_values.some(value => !input.terminal_values.includes(value))) {
    throw new Error("watch failures must be terminal states");
  }
  if (input.receipt !== undefined && !HASH.test(input.receipt)) {
    throw new Error("invalid watch receipt");
  }
  const result = {
    ...input,
    interval_ms: input.interval_ms ?? 5000,
    timeout_ms: input.timeout_ms ?? 600000,
    max_attempts: input.max_attempts ?? 120,
  };
  const limits = [
    ["interval_ms", 1000, 30000],
    ["timeout_ms", 1, 900000],
    ["max_attempts", 1, 180],
  ];
  for (const [key, min, max] of limits) {
    if (!Number.isInteger(result[key]) || result[key] < min || result[key] > max) {
      throw new Error(`invalid watch ${key}`);
    }
  }
  if (Buffer.byteLength(JSON.stringify(input)) > 64 * 1024) {
    throw new Error("watch input too large");
  }
  return result;
}

function owned(info) {
  return typeof process.getuid !== "function" || info.uid === process.getuid();
}

function privateDirectory(parent, name) {
  const directory = path.join(parent, name);
  try {
    fs.mkdirSync(directory, {
      mode: 0o700
    });
  }
  catch (error) {
    if (error.code !== "EEXIST")
      throw error;
  }
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || !owned(stat) || (process.platform !== "win32" && (stat.mode & 0o077)))
    throw new Error("watch store must be a private owned directory, not a symlink");
  return directory;
}

function readJson(file) {
  let fd;
  try {
    const before = fs.lstatSync(file);
    if (!before.isFile() || before.isSymbolicLink() || !owned(before) || before.size > 128 * 1024 || (process.platform !== "win32" && (before.mode & 0o077)))
      throw new Error("watch file must be private and cannot be a symlink");
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const stat = fs.fstatSync(fd);
    if (stat.ino !== before.ino || stat.dev !== before.dev || stat.size > 128 * 1024)
      throw new Error("watch state changed while reading");
    return JSON.parse(fs.readFileSync(fd, "utf8"));
  }
  catch (error) {
    if (error.code === "ENOENT")
      return null;
    throw error;
  }
  finally {
    if (fd !== undefined)
      fs.closeSync(fd);
  }
}

function atomicJson(file, value) {
  // Check existing destination before replacing; never follow a model-selected path.
  readJson(file);
  const temporary = file + "." + randomUUID() + ".tmp";
  let fd;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, JSON.stringify(value) + "\n");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, file);
  }
  finally {
    if (fd !== undefined)
      fs.closeSync(fd);
    try {
      fs.unlinkSync(temporary);
    }
    catch (e) {
      if (e.code !== "ENOENT")
        throw e;
    }
  }
}

function acquireLock(file) {
  const nonce = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, "wx", 0o600);
      fs.writeFileSync(fd, JSON.stringify({
        pid: process.pid, nonce
      }));
      fs.closeSync(fd);
      return () => {
        const owner = readJson(file);
        if (owner?.nonce === nonce) fs.unlinkSync(file);
      };
    }
    catch (error) {
      if (error.code !== "EEXIST")
        throw error;
      const owner = readJson(file);
      if (!owner || !Number.isInteger(owner.pid) || owner.pid < 1 || typeof owner.nonce !== "string")
        throw new Error("watch already active or lock invalid");
      try {
        process.kill(owner.pid, 0);
      }
      catch (e) {
        if (e.code === "ESRCH" && attempt === 0) {
          if (readJson(file)?.nonce === owner.nonce)
            fs.unlinkSync(file);
          continue;
        }
      }
      throw new Error("watch already active for this target");
    }
  }
  throw new Error("watch already active for this target");
}

function refusal(value) {
  for (let depth = 0; plain(value) && depth < 5; depth += 1) {
    const known = classifiedRefusal(value);
    if (known)
      return known;
    if (value.ok === false || value.success === false || value.isError === true || value.is_error === true)
      return "platform-error";
    value = value.data || value.result || value.bean;
  }
  return null;
}

function valueAt(value, key) {
  for (const part of key.split(".")) {
    if (!plain(value) || !Object.hasOwn(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

async function bounded(action, timeoutMs, signal) {
  const controller = new AbortController();
  let timer, abort;
  const stop = new Promise((_, reject) => {
    abort = () => {
      controller.abort();
      reject(new Error("cancelled"));
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, {
      once: true
    });
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, Math.max(1, timeoutMs));
  });
  try {
    if (signal?.aborted)
      return await stop;
    return await Promise.race([stop, action(controller.signal)]);
  }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/** Only this known tool defines `arguments.timeout` in whole seconds. */
function observationSlice(toolName, argumentsValue, remainingMs) {
  const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, remainingMs);
  if (timeoutMs <= 0) return null;
  if (toolName !== "rainbond_wait_for_build_completion") {
    return { arguments: argumentsValue, timeoutMs };
  }
  const safeServerSeconds = Math.floor((timeoutMs - SERVER_WAIT_GRACE_MS) / 1000);
  if (safeServerSeconds < 1) return null;
  return {
    // Derive a dispatch copy; the original input remains the receipt contract.
    arguments: {
      ...argumentsValue,
      timeout: Math.min(argumentsValue.timeout ?? 60, safeServerSeconds),
    },
    timeoutMs,
  };
}

function validateCheckpoint(state, input, now) {
  const validBudget = Number.isInteger(state.attempts)
    && state.attempts >= 0
    && state.attempts <= input.max_attempts
    && Number.isFinite(state.started_at)
    && state.deadline === state.started_at + input.timeout_ms
    && now >= state.started_at;
  const validObservation = (state.previous === null || safeState(state.previous))
    && (state.observed_at === null || (
      Number.isFinite(state.observed_at)
      && state.observed_at >= state.started_at
      && state.observed_at <= now
    ))
    && (state.previous === null || (state.observed_at !== null && state.attempts > 0));
  const validResult = typeof state.terminal === "boolean"
    && typeof state.failed === "boolean"
    && state.terminal === input.terminal_values.includes(state.previous)
    && state.failed === input.failure_values.includes(state.previous)
    && Number.isInteger(state.unchanged)
    && state.unchanged >= 0
    && state.unchanged <= state.attempts;
  if (state.schema !== "rainskills.watch-checkpoint.v1"
      || !validBudget || !validObservation || !validResult) {
    throw new Error("watch checkpoint is invalid");
  }
}

async function executeProtectedWatch(toolName, raw, {
  homeDir,
  binding,
  callTool,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  signal,
  onProgress,
} = {}) {
  const input = validateWatchInput(toolName, raw);
  if (!homeDir || !binding?.endpoint || !binding.credential
      || !binding.skillId || !binding.rootSkillId || !binding.packageVersion
      || !HASH.test(binding.bundleFingerprint || "")
      || !HASH.test(binding.contentFingerprint || "")
      || typeof callTool !== "function") {
    throw new Error("watch requires runtime identity and skill binding");
  }
  const runtimeDirectory = privateDirectory(fs.realpathSync(homeDir), ".rainbond");
  const directory = privateDirectory(runtimeDirectory, "watches");
  const target = Object.fromEntries(IDENTITY_KEYS
    .filter(key => input.arguments[key] !== undefined)
    .map(key => [key, input.arguments[key]]));
  const targetReceipt = digest({ endpoint: binding.endpoint, target });
  const receipt = input.receipt || targetReceipt;
  if (receipt !== targetReceipt) {
    throw new Error("watch receipt binding differs from current target");
  }

  const file = path.join(directory, receipt + ".json");
  const release = acquireLock(path.join(directory, receipt + ".lock"));
  try {
    const requested = { ...input };
    delete requested.receipt;
    const fingerprint = digest({ toolName, input: requested, identity: binding });
    let state = readJson(file);
    const checkpointReused = state !== null;
    const start = now();
    if (!Number.isFinite(start)) throw new Error("invalid watch clock");
    if (input.receipt && !state) throw new Error("watch receipt is unavailable");
    if (state && state.binding !== fingerprint) {
      throw new Error("watch receipt binding changed; do not reset its budget");
    }
    if (!state) {
      state = {
        schema: "rainskills.watch-checkpoint.v1",
        binding: fingerprint,
        started_at: start,
        deadline: start + input.timeout_ms,
        attempts: 0,
        unchanged: 0,
        previous: null,
        observed_at: null,
        terminal: false,
        failed: false,
        blocker: null,
      };
    }
    validateCheckpoint(state, input, start);
    const transitions = [];
    let observedInThisInvocation = false;
    const save = () => atomicJson(file, state);
    const finish = blocker => {
      state.blocker = blocker;
      save();
      const currentTime = now();
      const retryableFailure = blocker === "terminal-failure"
        && (input.retryable_values || []).includes(state.previous);
      const resumableRead = ["read-failed", "read-timeout", "cancelled"].includes(blocker);
      return {
        schema: "rainskills.watch.v1.result",
        receipt,
        completed: state.terminal && !state.failed && blocker === null,
        checkpoint_reused: checkpointReused,
        final_state: state.previous,
        observed_at: state.observed_at === null
          ? null : new Date(state.observed_at).toISOString(),
        transitions,
        attempts: state.attempts,
        unchanged_omitted: state.unchanged,
        elapsed_ms: Math.max(0, currentTime - state.started_at),
        remaining_ms: Math.max(0, state.deadline - currentTime),
        blocker,
        retryable: (retryableFailure || resumableRead)
          && currentTime < state.deadline
          && state.attempts < input.max_attempts,
        remote_cancelled: false,
        verification_scope: state.terminal && !observedInThisInvocation
          ? "historical_operation_state" : "operation_state_only",
      };
    };

    // Receipt replay cannot override permission, throttling or platform refusal.
    if (NON_RESUMABLE.has(state.blocker)) return finish(state.blocker);
    if (state.terminal) {
      const eventBound = input.arguments.event_id || input.arguments.job_id;
      return finish(!eventBound ? "target-event-required"
        : state.failed ? "terminal-failure" : null);
    }

    while (state.attempts < input.max_attempts) {
      if (signal?.aborted) return finish("cancelled");
      const remaining = state.deadline - now();
      if (remaining <= 0) return finish("timeout");
      if (!observationSlice(toolName, input.arguments, remaining)) {
        return finish("insufficient-observation-budget");
      }
      // Reserve before dispatch so process death cannot refund a read.
      state.attempts += 1;
      save();
      // Disk persistence is part of the budget; recompute immediately before I/O.
      const slice = observationSlice(toolName, input.arguments, state.deadline - now());
      if (!slice) {
        return finish(now() >= state.deadline ? "timeout" : "insufficient-observation-budget");
      }
      let response;
      try {
        response = await bounded(requestSignal => callTool(toolName, slice.arguments, {
          signal: requestSignal, timeoutMs: slice.timeoutMs,
        }), slice.timeoutMs, signal);
      } catch (error) {
        const blocked = classifiedRefusal(error);
        if (blocked) return finish(blocked);
        if (signal?.aborted) return finish("cancelled");
        if (error.message === "timeout") {
          return finish(now() >= state.deadline ? "timeout" : "read-timeout");
        }
        return finish("read-failed");
      }
      const refused = refusal(response);
      if (refused) return finish(refused);
      if (now() > state.deadline) return finish("timeout");
      const value = valueAt(response, input.status_path);
      if (!safeState(value)) return finish("status-unavailable");
      const observed = now();
      let transition;
      if (value !== state.previous) {
        transition = {
          state: value,
          attempt: state.attempts,
          observed_at: new Date(observed).toISOString(),
        };
        transitions.push(transition);
      } else {
        state.unchanged += 1;
      }
      state.previous = value;
      state.observed_at = observed;
      state.terminal = input.terminal_values.includes(value);
      state.failed = input.failure_values.includes(value);
      observedInThisInvocation = true;
      save();
      if (transition && onProgress) {
        try {
          await onProgress({ schema: "rainskills.watch-progress.v1", receipt, ...transition });
        } catch {
          // Notifications never discard persisted read evidence.
        }
      }
      if (state.terminal) return finish(state.failed ? "terminal-failure" : null);
      if (state.attempts < input.max_attempts) {
        const wait = Math.min(input.interval_ms, state.deadline - now());
        if (wait <= 0) return finish("timeout");
        try {
          await bounded(() => sleep(wait), Math.max(1, state.deadline - now()), signal);
        } catch {
          return finish(signal?.aborted ? "cancelled" : "timeout");
        }
      }
    }
    return finish("attempt-budget-exhausted");
  } finally {
    release();
  }
}

module.exports = { executeProtectedWatch, validateWatchInput };
