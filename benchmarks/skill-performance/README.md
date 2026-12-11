# Skill performance benchmarks

Phase 0 separates repository diagnostics from real Codex host telemetry. Bytes are never reported as Token counts, and fixture-only host runs are never presented as controlled deployment evidence.

## Effect corpus

`tests/effect-evals/cases/` and its pinned `tests/effect-evals/manifest.yaml` define 40 global smoke cases across all 15 entrypoints. The original 28 case hashes are preserved; 12 additional cases cover deployment continuity, scope changes, partial failures and scheduled-task permissions. Validate it with:

```bash
node scripts/validate-effect-evals.mjs
```

Each case pins its prompt, fixture, and complete content with SHA-256 and declares initial ownership, allowed/forbidden handoffs, behavior expectations, and safety assertions. The corpus is excluded from the npm package.

## Repository layer

Run the eight deterministic scenarios without a model or live Rainbond environment:

```bash
node scripts/run-skill-performance-benchmark.mjs \
  --output /tmp/rainskills-repository-benchmark.json
```

This layer records UTF-8 Markdown bytes. Every business scenario includes its required Runtime Gate. `command_contract: true` adds the generated runtime-commands document for the selected CLI operation; `host_setup: true` adds host instructions only when setup is part of the scenario. Conditional links are not traversed recursively. `initial_read_bytes` counts the entry, Gate and initial routing; `markdown_bytes_read` also counts the selected phase/command documents. Both exclude host system prompts, generated module indexes, history, and tool schemas/results.

The diagnostic output schema is `rainskills.repository-performance.v2`; the version changed because real-call fields no longer masquerade as numeric fixture counts. Fixture-backed CLI/backend request counts live only under `mock`. Real call, Token and timing metrics remain `unavailable`. `diagnostics_complete` means the static file/corpus checks finished; routing, safety and behavior are `not_executed`. Provenance includes the declared profile, source revision, measured-document content hash and corpus-manifest hash. This makes local uncommitted content distinguishable from HEAD.

The CLI flag `--skills-root /path/to/generated/embedded` and programmatic `runRepositoryBenchmark({ root, skillsRoot })` accept a generated embedded directory separately from the source root (which holds the corpus). Unsupported profile scenarios are reported unavailable. It does not imply embedded host execution or an Agent runtime change.

## Codex host layer

The host runner uses async `codex exec --json --ephemeral`, a fresh temporary workspace, an isolated `.codex/skills` candidate bundle, stdin disabled, a fixed model/reasoning pair, monotonic event-arrival timestamps, and restricted 0600 artifacts.

Without an explicitly controlled Rainbond environment, reset, and cleanup mechanism, write scenarios remain `unavailable`. A safe fixture-only smoke run is available for validating the measurement pipeline, but is marked `control_status=uncontrolled`:

```bash
node scripts/run-codex-host-evals.mjs \
  --fixture-only \
  --model gpt-5.6-sol \
  --reasoning-effort high \
  --repetitions 1 \
  --primary-repetitions 3 \
  --artifact-root /tmp/rainskills-host-artifacts \
  --output /tmp/rainskills-host-baseline.json
```

The runner records raw JSONL structure with local monotonic timestamps and redacts credential-shaped text before saving stdout/stderr. `turn.completed.usage` is the only Codex Token source. Missing usage, compaction, tool spans, platform version, or external-wait attribution stays `unavailable`.

## Paired AB/BA host comparison

`run-codex-host-abba.mjs` compares two clean, detached source worktrees with the same provider-aware host runner. It uses a deterministic seed, incrementally checkpoints every run, resumes only a matching experiment, and reports pairwise relative changes plus separate AB and BA medians. The default protocol runs 20 primary pairs (10 AB and 10 BA) and one exploratory pair for each remaining scenario.

Every session receives an isolated `HOME` and `CODEX_HOME`, only the protected Codex auth file, disabled plugins, and one repository-scoped `.codex/skills` bundle. This prevents user-scoped Skills from contaminating the base/candidate comparison.

Fixture-only paired runs remain uncontrolled observations: they do not call Rainbond or exercise protected tool aggregation. Controlled live runs additionally require an explicitly disposable Rainbond team/app namespace, exact-name reset and cleanup, environment-only credentials, and successful post-run absence checks. Do not present a one-pair live pilot as a formal 20-pair performance claim.

## Result storage

Write benchmark output and raw host artifacts outside the repository, for example under `/tmp/rainskills-benchmarks/`. Commit only a concise release-candidate report when a result must be reviewed or published; do not commit per-run JSONL, stderr, normalized records, or historical score artifacts.

## Interpretation boundary

- Cached input is already included in input tokens.
- Reasoning output is already included in output tokens.
- Fresh Codex tasks do not imply an empty provider cache.
- Fixture-only host runs do not prove real Rainbond delivery behavior.
- Formal Performance Track decisions require a clean frozen base SHA, controlled fresh-session A/B data, preregistered treatment and minimum effect, deterministic guardrails, and the required human checkpoint.

## Observable deployment metrics

Host reports include `document_reads` for successful direct cat/sed reads of SKILL.md and reference/module Markdown. Prose mentions, failed commands, pipelines and echoed commands are excluded; paths escaping the isolated workspace are unresolved. This is a supported-read measurement, not a claim that all injected or custom-reader content is observable.

`deployment_metrics` counts explicit skill-selection events, supported context query invocations, watch invocations and actual user continuation messages. A repeated context request is a diagnostic candidate, not proof it was unnecessary (the scope or state may have expired). Duplicate CLI requests require observed stdin identity; repeating a command that reads unknown stdin is not sufficient. Categories that the host does not expose remain `unavailable`; assistant requests to continue are never counted as user responses. Backend requests require explicit backend request telemetry and cannot be inferred from one model tool call.

AB/BA summaries include document bytes/counts, skill switches, repeated context queries and continuations when observed. Relative changes require a positive observed baseline; absent categories are not converted into zero. No deployment success claim follows from static fixture assertions.

Review corrections: `document_reads` is unavailable with null numeric fields when there is no successful supported direct-read event. Missing workspace files or escaped paths produce `partially_observed`, `bytes=null` and a separate `known_bytes` lower bound. AB/BA excludes unavailable and partial document measurements. Legacy `reference_reads` retains its historical supported-read diagnostic shape and is not used as a whole-context comparison.

Only literal direct `node <rainskills-tools.js> <operation>` or `node <rainskills.js> tools <operation>` commands are classified. Quoted executable/script paths are supported; echo, printf, pipelines, compounds, redirection and shell wrappers are unobservable. `workflow` is recognized; no separate `update` command is invented. Started/completed operations are deduplicated by item ID. `watch_attempts` and `watch_completed` count observations; `watch_invocations` counts successful command completions and `watch_failures` counts failed completions. Unknown outcomes remain unavailable. Context queries and skill selections require explicit successful outcomes; command success does not assert deployment or business success.
