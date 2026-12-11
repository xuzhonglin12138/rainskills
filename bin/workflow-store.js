"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { BridgeError, EXIT } = require("./bridge-errors.js");
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const owned = stat => typeof process.getuid !== "function" || stat.uid === process.getuid();
function failure(message) { return new BridgeError(message, EXIT.CONFIG, undefined, "E_WORKFLOW_PENDING"); }
function dir(parent, name) {
  const target = path.join(parent, name);
  try { fs.mkdirSync(target, { mode: 0o700 }); } catch (error) { if (error.code !== "EEXIST") throw error; }
  const info = fs.lstatSync(target);
  if (!info.isDirectory() || info.isSymbolicLink() || !owned(info) || (process.platform !== "win32" && info.mode & 0o077)) throw failure("workflow store must be a private owned directory");
  return target;
}
function directory(config) { return dir(dir(config.homeDir, ".rainbond"), "workflows"); }
function read(file) {
  let fd;
  try {
    const before = fs.lstatSync(file);
    if (!before.isFile() || before.isSymbolicLink() || !owned(before) || before.size > 128 * 1024 || (process.platform !== "win32" && before.mode & 0o077)) throw failure("workflow checkpoint must be a private regular file");
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const after = fs.fstatSync(fd);
    if (before.ino !== after.ino || before.dev !== after.dev || after.size > 128 * 1024) throw failure("workflow checkpoint changed");
    return JSON.parse(fs.readFileSync(fd, "utf8"));
  } catch (error) { if (error.code === "ENOENT") return null; throw error; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
function write(file, value) {
  read(file);
  const temporary = `${file}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, JSON.stringify(value) + "\n"); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    fs.renameSync(temporary, file);
  } finally { if (fd !== undefined) fs.closeSync(fd); try { fs.unlinkSync(temporary); } catch (e) { if (e.code !== "ENOENT") throw e; } }
}
// Console application IDs are global; display aliases must not create another lock.
function scopeKey(config, scope) {
  const appId = Number(scope.app_id);
  if (!Number.isSafeInteger(appId) || appId < 1) throw failure("workflow requires a verified positive app identity");
  return digest([config.baseUrl, String(appId)]);
}
function targetHash(config, id) { return digest([config.baseUrl, String(id)]); }
function validateRecord(value, persisted = false) {
  if (value === null) return value;
  if (!value || value.schema !== "rainskills.deployment-checkpoint.v1" || !/^[a-f0-9]{64}$/.test(value.receipt) || !/^[a-f0-9]{64}$/.test(value.binding) || !/^[a-f0-9]{64}$/.test(value.plan_digest) || !["prepared", "executing", "blocked", "observing", "complete", "reconciled"].includes(value.phase) || !Array.isArray(value.steps) || !value.steps.length || value.steps.length > 35 || value.steps.some(s => !s || typeof s.key !== "string" || typeof s.tool !== "string" || !["pending", "in_flight", "unknown", "failed", "rejected", "succeeded"].includes(s.status))) throw failure("workflow checkpoint is invalid; inspect it before mutation");
  if (value.phase === "complete" && (!value.service_id || !value.event_id || !Number.isFinite(Date.parse(value.completed_at)) || value.steps.some(s => s.status !== "succeeded"))) throw failure("workflow completion evidence is invalid");
  if (value.phase === "reconciled" && !/^(event_(success|succeeded|complete|completed|done|failure|failed|error|cancelled|canceled)|request_rejected|package_source_unchanged)$/.test(value.resolution)) throw failure("workflow reconciliation evidence is invalid");
  if (value.resolution === "package_source_unchanged" && (!/^[a-f0-9]{64}$/.test(value.noop_source_fingerprint) || !Number.isFinite(Date.parse(value.noop_verified_at)) || value.event_id !== null || value.steps.some(s => s.status !== "succeeded"))) throw failure("package no-op evidence is invalid");
  if (persisted && (!/^[a-f0-9]{64}$/.test(value.scope_key) || !/^[a-f0-9]{64}$/.test(value.endpoint_hash) || (value.target_hash !== null && !/^[a-f0-9]{64}$/.test(value.target_hash)))) throw failure("workflow scope evidence is invalid");
  return value;
}
function active(value) { validateRecord(value, true); return value && !["complete", "reconciled"].includes(value.phase); }
function processLock(file, metadata = {}) {
  const nonce = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, "wx", 0o600);
      fs.writeFileSync(fd, JSON.stringify({ ...metadata, pid: process.pid, nonce })); fs.closeSync(fd);
      return () => { if (read(file)?.nonce === nonce) fs.unlinkSync(file); };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const owner = read(file);
      if (!Number.isInteger(owner?.pid) || owner.pid <= 0) throw failure("workflow already active");
      try { process.kill(owner.pid, 0); } catch (cause) {
        if (cause.code === "ESRCH" && attempt === 0) { if (read(file)?.nonce === owner.nonce) fs.unlinkSync(file); continue; }
      }
      throw failure("workflow already active");
    }
  }
  throw failure("workflow already active");
}
function endpointLock(config, root) { return processLock(path.join(root, `dispatch-${digest(config.baseUrl)}.lock`)); }
function openWorkflowStore(config, scope) {
  const root = directory(config);
  const key = scopeKey(config, scope);
  const file = path.join(root, `${key}.json`);
  return {
    load() { const value = validateRecord(read(file), true); if (value && value.scope_key !== key) throw failure("workflow scope mismatch"); return value; },
    save(value) { validateRecord(value); write(file, { ...value, scope_key: key, endpoint_hash: digest(config.baseUrl), target_hash: value.service_id ? targetHash(config, value.service_id) : null }); },
    available(receipt) {
      const value = validateRecord(read(file), true);
      if (value && value.scope_key !== key) throw failure("workflow scope mismatch");
      if (receipt && value?.receipt !== receipt) throw failure("workflow receipt is unavailable for this scope");
      if (active(value) && value.receipt !== receipt) throw new BridgeError("application workflow is pending; resume its receipt before another mutation", EXIT.CONFIG, { error: "application workflow is pending", receipt: value.receipt }, "E_WORKFLOW_PENDING");
      return receipt ? value : null;
    },
    lock() {
      const release = endpointLock(config, root);
      try { return processLock(`${file}.lock`, { endpoint_hash: digest(config.baseUrl) }); }
      finally { release(); }
    },
  };
}
function assertNoWorkflowFence(config, args, ownerReceipt) {
  if (!config.homeDir) return;
  const root = directory(config);
  const files = fs.readdirSync(root).filter(name => /^[a-f0-9]{64}\.json$/.test(name));
  if (files.length > 2048) throw failure("workflow store requires inspection");
  const appId = args.app_id ?? args.appId ?? args.group_id;
  const key = appId !== undefined ? scopeKey(config, { app_id: appId }) : null;
  const targets = [args.service_id, ...(Array.isArray(args.service_ids) ? args.service_ids : [])].filter(Boolean).map(id => targetHash(config, id));
  for (const file of files) {
    const value = read(path.join(root, file));
    if (value && value.scope_key !== file.slice(0, -5)) throw failure("workflow scope evidence is invalid");
    if (!active(value) || value.endpoint_hash !== digest(config.baseUrl) || value.receipt === ownerReceipt) continue;
    if (!key || key === value.scope_key || targets.includes(value.target_hash)) throw failure("application workflow is pending; use verified app scope or resume before another mutation");
  }
}
function lockMutableDispatch(config, args, ownerReceipt) {
  if (!config.homeDir || ownerReceipt) return () => {};
  const appId = args.app_id ?? args.appId ?? args.group_id;
  if (appId !== undefined) return openWorkflowStore(config, { app_id: appId }).lock();
  // An unscoped call must hold endpoint coordination until it returns. New
  // scoped workflows acquire the same lock while registering their app lock.
  const root = directory(config); const release = endpointLock(config, root);
  try {
    const files = fs.readdirSync(root).filter(name => /^[a-f0-9]{64}\.json\.lock$/.test(name));
    if (files.length > 2048) throw failure("workflow lock set requires inspection");
    for (const file of files) {
      const owner = read(path.join(root, file));
      if (!owner || owner.endpoint_hash !== digest(config.baseUrl)) continue;
      if (!Number.isInteger(owner.pid) || owner.pid <= 0) throw failure("workflow lock is invalid");
      try { process.kill(owner.pid, 0); } catch (cause) { if (cause.code === "ESRCH") continue; }
      throw failure("workflow already active; unscoped mutation must wait");
    }
    return release;
  } catch (error) { release(); throw error; }
}
module.exports = { openWorkflowStore, assertNoWorkflowFence, lockMutableDispatch };
