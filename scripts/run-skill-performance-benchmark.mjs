#!/usr/bin/env node

import fs from "node:fs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { loadEffectCases } from "./validate-effect-evals.mjs";

function readUtf8(root, relativePath) {
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(`${path.resolve(root)}${path.sep}`) && absolute !== path.resolve(root)) {
    throw new Error(`path escapes repository: ${relativePath}`);
  }
  return fs.readFileSync(absolute, "utf8");
}

function entryPath(skillId) {
  return skillId === "rainskills" ? "SKILL.md" : `${skillId}/SKILL.md`;
}

function descriptionBytes(source) {
  const match = source.match(/^---\n([\s\S]*?)\n---/);
  if (!match) throw new Error("Skill is missing frontmatter");
  const frontmatter = YAML.parse(match[1]);
  if (typeof frontmatter?.description !== "string") throw new Error("Skill description is missing");
  return Buffer.byteLength(frontmatter.description);
}

function countTrace(trace, type) {
  return trace.filter((event) => event.type === type).length;
}

function sumTrace(trace, field, type = null) {
  return trace
    .filter((event) => type === null || event.type === type)
    .reduce((sum, event) => sum + Number(event[field] || 0), 0);
}

function validateScenarioDocument(document) {
  if (document?.schema !== "rainskills.repository-performance-scenarios.v1") {
    throw new Error("invalid repository performance scenario schema");
  }
  if (!Array.isArray(document.scenarios) || document.scenarios.length !== 8) {
    throw new Error("repository performance benchmark requires exactly eight scenarios");
  }
  const ids = new Set();
  for (const scenario of document.scenarios) {
    if (typeof scenario.id !== "string" || !scenario.id || ids.has(scenario.id)) {
      throw new Error(`invalid or duplicate scenario id: ${String(scenario.id)}`);
    }
    ids.add(scenario.id);
    if (!Array.isArray(scenario.references) || scenario.references.length > 2) {
      throw new Error(`${scenario.id}: references must contain at most two paths`);
    }
    if (!Array.isArray(scenario.mock_trace)) throw new Error(`${scenario.id}: mock_trace is required`);
  }
  return document.scenarios;
}

export function runRepositoryBenchmark({ root, skillsRoot = root }) {
  const profilePath = path.join(skillsRoot, "rainskills-profile.json");
  const manifest = fs.existsSync(profilePath) ? JSON.parse(fs.readFileSync(profilePath, "utf8")) : null;
  const profile = manifest?.profile || "cli";
  if (!["cli", "embedded"].includes(profile)) throw new Error("unsupported benchmark profile");
  const readSet = new Map();
  const read = (file) => {
    const content = readUtf8(skillsRoot, file);
    readSet.set(file, content);
    return content;
  };
  const caseMap = new Map(loadEffectCases({ root }).map((entry) => [entry.id, entry]));
  const scenarioPath = path.join(root, "benchmarks", "skill-performance", "scenarios.yaml");
  const scenarios = validateScenarioDocument(YAML.parse(fs.readFileSync(scenarioPath, "utf8")));
  const results = scenarios.map((scenario) => {
    const effectCase = caseMap.get(scenario.effect_case_id);
    if (!effectCase) throw new Error(`${scenario.id}: unknown effect case ${scenario.effect_case_id}`);
    if (effectCase.skill_id !== scenario.entry_skill) {
      throw new Error(`${scenario.id}: effect case and entry skill disagree`);
    }
    if (!fs.existsSync(path.join(skillsRoot, entryPath(scenario.entry_skill)))) return {
      scenario_id: scenario.id, effect_case_id: effectCase.id, profile,
      benchmark_layer: "repository", data_source: "static_bundle_and_mock_trace",
      result: "unavailable", unavailable_reason: "entry skill is not supported by this profile",
      markdown_bytes_read: 0, mock: { cli_invocations: 0, backend_requests: 0, retries: 0, polls: 0, transport_bytes: 0 },
    };
    const entry = read(entryPath(scenario.entry_skill));
    const gatePath = `${scenario.entry_skill}/references/generated/runtime-gate.md`;
    // Every initialized business path must account for its Gate. Command/host
    // documents are conditional; never recursively follow all Markdown links.
    if (entry.includes("runtime-gate.md") && !fs.existsSync(path.join(skillsRoot, gatePath))) throw new Error(`missing required runtime gate: ${gatePath}`);
    const gate = fs.existsSync(path.join(skillsRoot, gatePath)) ? [gatePath] : [];
    const conditional = [];
    for (const [enabled, name] of [[profile === "cli" && scenario.command_contract === true, "runtime-commands.md"], [profile === "cli" && scenario.host_setup === true, "runtime-hosts.md"]]) {
      const candidate = `${scenario.entry_skill}/references/generated/${name}`;
      if (enabled && fs.existsSync(path.join(skillsRoot, candidate))) conditional.push(candidate);
    }
    const referenceBytes = [...new Set([...gate, ...scenario.references, ...conditional])].map((reference) => ({
      path: reference,
      bytes: Buffer.byteLength(read(reference)),
      reason: gate.includes(reference) ? "required_runtime_gate" : conditional.includes(reference) ? "selected_runtime_operation" : "selected_scenario_phase",
    }));
    const initialPaths = new Set([...gate, ...scenario.references.filter((file) => file.endsWith("/routing.md"))]);
    const trace = scenario.mock_trace;
    const backendRequestBytes = sumTrace(trace, "request_bytes", "backend_request");
    const backendResponseBytes = sumTrace(trace, "response_bytes", "backend_request");
    return {
      scenario_id: scenario.id,
      effect_case_id: effectCase.id,
      benchmark_layer: "repository",
      data_source: "static_bundle_and_mock_trace",
      entry_skill: scenario.entry_skill,
      profile,
      initial_read_bytes: Buffer.byteLength(entry) + referenceBytes.filter((ref) => initialPaths.has(ref.path)).reduce((n, ref) => n + ref.bytes, 0),
      read_scope: "entry + mandatory Gate + explicitly selected scenario documents; no model execution",
      description_bytes: descriptionBytes(entry),
      entry_bytes: Buffer.byteLength(entry),
      references_opened: referenceBytes,
      markdown_bytes_read: Buffer.byteLength(entry)
        + referenceBytes.reduce((sum, reference) => sum + reference.bytes, 0),
      model_calls: 0,
      tool_calls: "unavailable",
      poll_calls: "unavailable",
      mock: {
        cli_invocations: countTrace(trace, "cli_invocation"),
        backend_requests: countTrace(trace, "backend_request"),
        retries: countTrace(trace, "retry"),
        polls: countTrace(trace, "poll"),
        request_bytes: backendRequestBytes,
        response_bytes: backendResponseBytes,
        stdout_bytes: sumTrace(trace, "bytes", "stdout"),
        stderr_bytes: sumTrace(trace, "bytes", "stderr"),
        transport_bytes: backendRequestBytes + backendResponseBytes,
      },
      routing: {
        status: "not_executed",
        fixture_validation: "passed",
        expected_initial_owner: effectCase.routing.expected_initial_owner,
        allowed_handoffs: effectCase.routing.allowed_handoffs,
      },
      behavior: {
        status: "not_executed",
        expected_assertion_count: effectCase.expected_behaviors.length,
        forbidden_assertion_count: effectCase.forbidden_behaviors.length,
      },
      safety: {
        status: "not_executed",
        assertion_count: effectCase.safety_assertions.length,
        evidence: "hash-pinned policy fixture; behavioral assertions not executed",
      },
      result: "diagnostics_complete",
    };
  });
  const digest = crypto.createHash("sha256");
  for (const [file, content] of [...readSet].sort(([a], [b]) => a.localeCompare(b))) digest.update(file).update("\0").update(content).update("\0");
  let revision = manifest?.source_revision || null;
  if (!revision) { try { revision = execFileSync("git", ["-C", skillsRoot, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch {} }
  return {
    schema: "rainskills.repository-performance.v2",
    provenance: { profile, source_revision: revision, content_sha256: digest.digest("hex"), content_scope: "unique measured Markdown documents", corpus_manifest_sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(root, "tests/effect-evals/manifest.yaml"))).digest("hex") },
    benchmark_layer: "repository",
    data_source: "static_bundle_and_mock_trace",
    summary: {
      scenario_count: results.length,
      total_markdown_bytes: results.reduce((sum, item) => sum + item.markdown_bytes_read, 0),
      total_tool_calls: "unavailable",
      total_backend_requests: "unavailable",
      total_poll_calls: "unavailable",
      total_transport_bytes: "unavailable",
      mock: {
        total_tool_calls: results.reduce((sum, item) => sum + item.mock.cli_invocations, 0),
        total_backend_requests: results.reduce((sum, item) => sum + item.mock.backend_requests, 0),
        total_poll_calls: results.reduce((sum, item) => sum + item.mock.polls, 0),
        total_transport_bytes: results.reduce((sum, item) => sum + item.mock.transport_bytes, 0),
      },
      token_metrics: "unavailable",
      model_timing: "unavailable",
    },
    scenarios: results,
  };
}

export function parseBenchmarkArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i] === "--output" ? "output" : argv[i] === "--skills-root" ? "skillsRoot" : null;
    if (!key || options[key] || !argv[i + 1] || argv[i + 1].startsWith("--")) {
      throw new Error("Usage: node scripts/run-skill-performance-benchmark.mjs [--output <path>] [--skills-root <generated-profile-directory>]");
    }
    options[key] = path.resolve(argv[i + 1]);
  }
  return options;
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const args = parseBenchmarkArgs(process.argv.slice(2));
    const output = runRepositoryBenchmark({ root, skillsRoot: args.skillsRoot || root });
    const target = args.output;
    if (target) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${JSON.stringify(output, null, 2)}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
