"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");

test("effect eval corpus is complete, unique, routed, and hash-pinned", async () => {
  const { loadEffectCases } = await import("../scripts/validate-effect-evals.mjs");
  const cases = loadEffectCases({ root });
  assert.equal(cases.length, 40);
  assert.equal(new Set(cases.map((entry) => entry.skill_id)).size, 15);
  assert.equal(new Set(cases.map((entry) => entry.id)).size, 40);
});


test("effect corpus includes deployment continuity and scheduled task boundaries", async () => {
  const { loadEffectCases } = await import("../scripts/validate-effect-evals.mjs");
  const cases = loadEffectCases({ root });
  assert.equal(cases.filter((entry) => entry.skill_id === "rainbond-scheduled-task").length, 2);
  const coverage = new Set(cases.flatMap((entry) => entry.fixture.coverage || []));
  for (const behavior of ["context-reuse", "context-switch", "long-watch", "resume", "unknown-write", "platform-failure", "confirmation-change", "partial-recipe", "source-assumptions", "code-handoff", "scheduled-read", "scheduled-write"]) assert(coverage.has(behavior), behavior);
});

test("case manifest detects removed cases even when the remaining case hashes are valid", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const YAML = require("yaml");
  const { loadEffectCases } = await import("../scripts/validate-effect-evals.mjs");
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "rainskills-corpus-manifest-"));
  try {
    fs.cpSync(path.join(root, "tests/effect-evals"), path.join(copy, "tests/effect-evals"), { recursive: true });
    for (const id of new Set(loadEffectCases({ root }).map((entry) => entry.skill_id))) {
      const entry = id === "rainskills" ? "SKILL.md" : `${id}/SKILL.md`;
      fs.mkdirSync(path.dirname(path.join(copy, entry)), { recursive: true });
      fs.copyFileSync(path.join(root, entry), path.join(copy, entry));
    }
    const file = path.join(copy, "tests/effect-evals/cases/rainbond-app-assistant.yaml");
    const doc = YAML.parse(fs.readFileSync(file, "utf8"));
    doc.cases.pop();
    fs.writeFileSync(file, YAML.stringify(doc));
    assert.throws(() => loadEffectCases({ root: copy }), /pinned case manifest/);
  } finally { fs.rmSync(copy, { recursive: true, force: true }); }
});
