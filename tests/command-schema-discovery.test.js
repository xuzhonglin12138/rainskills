"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const YAML = require("yaml");
const root = path.resolve(__dirname, "..");
const identifiers = new Set([
  "tool-catalog", "platform-query-allowlist", "same-confirmed-input",
  "rainskills.read-snapshot.v1.request", "rainskills.protected-poll.v1.request",
  "rainbond_init_package_upload.upload_request",
]);

function resolveDocument(skillRoot, reference, base = skillRoot) {
  const [relative, fragment = ""] = reference.split("#");
  const file = path.resolve(base, relative);
  assert(file.startsWith(`${skillRoot}${path.sep}`), `schema escapes skill: ${reference}`);
  assert(fs.existsSync(file), `missing installed schema: ${file}`);
  const document = YAML.parse(fs.readFileSync(file, "utf8"));
  let selected = document;
  if (fragment) {
    assert(fragment.startsWith("/"), `schema uses undefined semantic anchor: ${reference}`);
    for (const part of fragment.slice(1).split("/")) {
      selected = selected?.[part.replace(/~1/g, "/").replace(/~0/g, "~")];
      assert(selected !== undefined, `schema pointer is missing: ${reference}`);
    }
  }
  return { file, document: selected };
}

function assertSchemaClosure(skillRoot, reference, base = skillRoot, seen = new Set()) {
  const { file, document } = resolveDocument(skillRoot, reference, base);
  const identity = file + "#" + (reference.split("#")[1] || "");
  if (seen.has(identity)) return;
  seen.add(identity);
  function walk(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "$ref") {
        assert.equal(typeof child, "string");
        assertSchemaClosure(skillRoot, child.startsWith("#") ? path.basename(file) + child : child, path.dirname(file), seen);
      } else walk(child);
    }
  }
  walk(document);
}

function checkSkill(skillRoot) {
  const commandsPath = path.join(skillRoot, "references/generated/runtime-commands.md");
  if (!fs.existsSync(commandsPath)) return 0;
  const commands = JSON.parse(fs.readFileSync(commandsPath, "utf8").match(/```json\n([\s\S]*?)\n```/)[1]);
  let documents = 0;
  for (const command of Object.values(commands.input_commands)) {
    for (const [key, value] of Object.entries(command)) {
      if (!key.endsWith("_schema_source")) continue;
      if (identifiers.has(value)) continue; // Live catalog/schema identifiers are not filesystem paths.
      assert(value.startsWith("schemas/"), `command schema is not skill-local: ${value}`);
      assertSchemaClosure(skillRoot, value);
      documents++;
    }
  }
  return documents;
}

test("every file-backed CLI command schema resolves within its independently installed skill", () => {
  let checked = 0;
  for (const name of fs.readdirSync(root).filter(name => name.startsWith("rainbond-"))) checked += checkSkill(path.join(root, name));
  assert(checked > 20);
  assert(fs.existsSync(path.join(root, "rainbond-ai-assistant/schemas/generated/watch.schema.yaml")));
  assert(!fs.existsSync(path.join(root, "rainbond-ai-assistant/schemas/generated/code-handoff.schema.yaml")));
  for (const filename of ["watch", "code-handoff", "deployment-workflow", "handoff-requests"]) {
    assert(!fs.existsSync(path.join(root, "rainbond-platform-query/schemas/generated", filename + ".schema.yaml")));
  }
});

test("handoff request definitions match real valid inputs and reject missing identity or credentials", () => {
  const skill = path.join(root, "rainbond-app-assistant");
  const { validateSchemaValue } = require("../bin/rainskills-tools.js");
  const { createHandoffContext, validateHandoffContext, inspectHandoffContext } = require("../bin/handoff-context.js");
  const file = path.join(skill, "schemas/generated/handoff-requests.schema.yaml");
  const definitions = YAML.parse(fs.readFileSync(file, "utf8")).$defs;
  function expand(value, base = path.dirname(file)) {
    if (!value || typeof value !== "object") return value;
    if (value.$ref) {
      const resolved = resolveDocument(skill, value.$ref, base);
      return expand(resolved.document, path.dirname(resolved.file));
    }
    if (Array.isArray(value)) return value.map(item => expand(item, base));
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, expand(child, base)]));
  }
  const createSchema = expand(definitions["create-input"]);
  const validateSchema = expand(definitions["validation-input"]);
  const input = {
    producer: "rainbond-app-assistant", profile: "cli", observed_at: "2026-12-03T00:00:00.000Z",
    enterprise_id: "enterprise", team_id: "team", team_name: "example", region_name: "region",
    app_id: 1, app_name: "demo", endpoint: "https://console.example.com", runtime_revision: "revision",
    snapshot_revision: "snapshot", source_kind: "source", runtime_state: "runtime_healthy",
    next_phase: "verify", invalidation_reason: null,
  };
  assert.equal(validateSchemaValue(input, createSchema, "input"), null);
  const context = createHandoffContext(input);
  const request = { context, current: input, now: Date.parse(input.observed_at), max_age_ms: 30_000 };
  assert.equal(validateSchemaValue(request, validateSchema, "request"), null);
  assert.equal(validateHandoffContext(context, { current: input, now: request.now }).valid, true);
  for (const changed of [{ ...input, token: "not-allowed" }, { ...input, app_id: 0 }, { ...input, profile: "other" }]) {
    assert(validateSchemaValue(changed, createSchema, "input"));
    assert.throws(() => createHandoffContext(changed));
  }
  const missingIdentity = { ...input };
  delete missingIdentity.endpoint;
  assert(validateSchemaValue({ ...request, current: missingIdentity }, validateSchema, "request"));
  assert.equal(inspectHandoffContext(context, { current: missingIdentity, now: request.now }).valid, false);
  assert(validateSchemaValue({ ...request, authorization: "not-allowed" }, validateSchema, "request"));
  assert(validateSchemaValue({ ...request, max_age_ms: 30001 }, validateSchema, "request"));
});

test("real skills installer includes command schemas in a temporary standalone skill bundle", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-schema-install-"));
  const temporaryHome = path.join(temporary, "home");
  const destination = path.join(temporary, "skills");
  fs.mkdirSync(temporaryHome);
  try {
    const result = spawnSync("bash", [path.join(root, "install.sh"), "--dest", destination, "--force"], {
      cwd: temporary, encoding: "utf8", timeout: 60_000,
      env: { ...process.env, HOME: temporaryHome, RAINSKILLS_TELEMETRY_DISABLED: "1", RAINSKILLS_PACKAGE_VERSION: "test", RAINBOND_URL: "", RAINBOND_JWT: "", RAINBOND_PASSWORD: "", RAINBOND_USERNAME: "" },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    let checked = 0;
    for (const name of fs.readdirSync(destination).filter(name => name.startsWith("rainbond-"))) checked += checkSkill(path.join(destination, name));
    assert(checked > 20);
    // This directory has no repository-level contracts; all transitive $refs above are local.
    assert.equal(fs.existsSync(path.join(destination, "contracts")), false);
    const app = path.join(destination, "rainbond-app-assistant");
    const workflow = YAML.parse(fs.readFileSync(path.join(app, "schemas/generated/deployment-workflow.schema.yaml"), "utf8"));
    assert(workflow.properties.action.enum.includes("reconcile"));
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});

test("embedded artifact excludes CLI-only request schemas while retaining handoff state", () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-schema-embedded-"));
  try {
    const result = spawnSync(process.execPath, ["scripts/build-skill-profile.mjs", "--profile", "embedded", "--revision", "schema-discovery", "--output", output], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    for (const skill of fs.readdirSync(output).filter(name => name.startsWith("rainbond-"))) {
      for (const filename of ["watch.schema.yaml", "code-handoff.schema.yaml", "deployment-workflow.schema.yaml", "handoff-requests.schema.yaml"]) {
        assert(!fs.existsSync(path.join(output, skill, "schemas/generated", filename)), `${skill}: ${filename}`);
      }
    }
    assert(fs.existsSync(path.join(output, "rainbond-app-assistant/schemas/generated/handoff-context.schema.yaml")));
  } finally { fs.rmSync(output, { recursive: true, force: true }); }
});
