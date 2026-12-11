"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const root = path.resolve(__dirname, "..");
const generated = "rainbond-app-assistant/references/generated";
test("initial CLI gate is bounded while exact host and command contracts remain discoverable", () => {
  const gate = fs.readFileSync(path.join(root, generated, "runtime-gate.md"), "utf8");
  assert(Buffer.byteLength(gate) <= 5000);
  assert.match(gate, /node <home>\/\.rainbond\/lib\/rainskills\/bin\/rainskills\.js/);
  assert.match(gate, /runtime-commands\.md/);
  assert.match(gate, /runtime-hosts\.md/);
  assert.doesNotMatch(gate, /```json/);
  const commands = fs.readFileSync(path.join(root, generated, "runtime-commands.md"), "utf8");
  const contract = JSON.parse(commands.match(/```json\n([\s\S]*?)\n```/)[1]);
  assert.deepEqual(contract.input_commands.watch.argv.slice(2, 6), ["watch", "<read-tool>", "--input", "-"]);
  assert(contract.input_commands.handoff_inspect);
  assert(contract.input_commands.handoff_code);
  const hosts = fs.readFileSync(path.join(root, generated, "runtime-hosts.md"), "utf8");
  for (const host of ["Codex", "Claude Code", "Pi Agent", "DeepSeek Harness", "WorkBuddy", "Hermes Agent"]) assert(hosts.includes(host));
  for (const marker of ["write_stdin", 'background=true', 'action="wait"', "exit_code"]) assert(hosts.includes(marker));
  for (const marker of ["NFS", "409", "429", "跨工具", "写调用不得自动重放", "403 直接停止"]) assert(gate.includes(marker));
});
test("embedded artifact omits all CLI adapter documents and stays capability bounded", () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-layers-"));
  try {
    const result = spawnSync(process.execPath, ["scripts/build-skill-profile.mjs", "--profile", "embedded", "--revision", "layers-test", "--output", output], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const dir = path.join(output, generated);
    const manifest = JSON.parse(fs.readFileSync(path.join(output, "rainskills-profile.json"), "utf8"));
    assert.match(manifest.content_sha256, /^[a-f0-9]{64}$/);
    assert.equal(manifest.source_revision, "layers-test");
    assert.equal(typeof manifest.source_tree_dirty, "boolean");
    assert(!fs.existsSync(path.join(dir, "runtime-commands.md")));
    assert(!fs.existsSync(path.join(dir, "runtime-hosts.md")));
    const gate = fs.readFileSync(path.join(dir, "runtime-gate.md"), "utf8");
    assert(Buffer.byteLength(gate) <= 2048);
    assert.doesNotMatch(gate, /runtime-commands|runtime-hosts|watch <|write_stdin/);
    assert.match(gate, /平台故障|平台保护/);
  } finally { fs.rmSync(output, { recursive: true, force: true }); }
});
test("archive provenance is unknown and changed content cannot reuse an artifact digest", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "archive-profile-"));
  const source = path.join(temporary, "source");
  fs.mkdirSync(source);
  try {
    for (const item of fs.readdirSync(root)) {
      if (item === "contracts" || item === "package.json" || item.startsWith("rainbond-")) {
        fs.cpSync(path.join(root, item), path.join(source, item), { recursive: true });
      }
    }
    const build = (suffix) => {
      const output = path.join(temporary, suffix);
      const result = spawnSync(process.execPath, ["scripts/build-skill-profile.mjs", "--profile", "embedded", "--source-root", source, "--revision", "same-revision", "--output", output], { cwd: root, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(fs.readFileSync(path.join(output, "rainskills-profile.json"), "utf8"));
    };
    const first = build("before");
    assert.equal(first.source_tree_dirty, null);
    fs.appendFileSync(path.join(source, "rainbond-app-assistant", "SKILL.md"), "\nAdditional local guidance.\n");
    const second = build("after");
    assert.equal(first.source_revision, second.source_revision);
    assert.notEqual(first.content_sha256, second.content_sha256);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});
