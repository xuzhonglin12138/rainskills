<!-- rainskills-cli-only:start -->
# Bounded CLI configuration and creation

Use only in CLI profile after scope, source strategy and authorization are established. Load the active Runtime Gate for exact argv; `batch` and `recipe` are real protected commands, not platform Tools. Embedded profile keeps the session's existing Tool workflow.

## Existing components

Use `batch` for an already reviewed, single-app set of configuration steps. Prefer native `ports` and `dep_service_ids` arrays only if the live Tool schema supports them. Connection envs remain individual server operations, combined inside one CLI invocation.

Input has `schema=rainskills.confirmed-batch.v1.request`, verified `scope={team_name,region_name,app_id}`, and `steps=[{key,tool,arguments}]`. Each step names an explicit verified service_id. Allowed operations are custom-env upsert, ports add/enable_inner/enable_outer/disable_outer/update_protocol/update_alias, connection-env create/update and dependency add. No deletion, storage replacement, arbitrary result references or cross-app overrides.

Run one batch preflight, review the action keys against the authorized request, then repeat identical input with the returned confirmation_id. This ID is protocol protection, not new user authorization. Never ask the model to perform each internal preflight/confirm pair separately. Maximum 32 steps and 128 KiB input.

The CLI validates all steps against the live catalog before the first write and audits every actual write. Success results contain only bounded IDs/statuses. On partial failure, inspect the failed step; on unknown, query the exact target first. Do not replay the whole batch or reuse the confirmation ID. Existing successful effects are retained, not rolled back automatically.

## Fixed creation recipes

Use `recipe` for one missing component whose source kind is already selected. Input uses `schema=rainskills.component-recipe.v1.request`, verified `scope`, `enterprise_id`, `kind=image|source|package`, exact `create` arguments and optional `configure` steps without service_id. The CLI binds only the actual create response's service_id.

Preserve the exact Git URL/ref, image and selected deployment mode. `is_deploy` is false: configuration and persistent storage must precede deployment. `stateful=true` requires explicit `storage` create_volume parameters. Process providers before consumers; do not infer dependency edges from role alone. Existing same-name components block creation: adopt their verified IDs through the normal existing-component flow instead.

For package recipes, first complete the protected local upload workflow in [package rules](45-package-rules.md), including immediate local cleanup. The recipe accepts the resulting upload event only after a live uploaded-file check is non-empty. It does not replace upload initialization, the HTTP upload, cleanup or failure-event deletion. If creation fails or is unknown, preserve the source and query the target; never switch kind or create again speculatively.

After the recipe returns, deploy through the existing audited operation and use its real event. `next_action=deploy_and_verify` is not delivery success. Do not append an application URL unless delivery-verifier verified the actual gateway.

## Waiting

单次平台等待仍为 `rainbond_wait_for_build_completion(timeout=60)`；`status=running` 只表示未终态。按当前 Runtime Gate 的观察能力继续同一 event，保留累计预算。禁止重放构建、手工 sleep 循环或后台日志采集；到预算、取消、结果未知或平台故障时停止并报告恢复依据。


## Explicit deployment and update workflow (CLI only)

When creation/configuration and one deployment are all explicitly in scope, use the
`workflow` argv from the generated command contract with
[deployment workflow schema](../schemas/generated/deployment-workflow.schema.yaml). The original `recipe` still stops after
creation/configuration; it does not silently deploy existing callers.

- `action=create` uses the existing recipe fields, configures before deployment, and
  records the returned service/event identity. Source and package creation uses a
  build; image creation deploys exactly its newly created component.
- `action=update` requires the verified existing `service_id`, source kind and exact
  `changes`. Source updates preserve the selected repository/ref; image updates keep
  the component; package replacement requires a completed upload and does not trigger
  a second build. `expected_current_event_id`, when supplied, is checked locally
  against the fresh package-source observation and passed to the server for its concurrency check.
- First call prepares one exact plan and its current-state fingerprint. Repeat the
  same input with its confirmation ID only after the authorized plan is reviewed.
  The CLI checkpoints before every write. Rejected, partial or uncertain results do
  not authorize replay, deletion, automatic rollback, or replacement components.
- If the package upload event already equals the verified current package source, the
  workflow returns `unchanged` without a write or active fence. This is not a rebuild
  or a verified deployment. A concurrent no-op response is accepted only after fresh
  source readback proves the same event; otherwise the outcome remains blocked.
- `observe=true` follows only the returned build event through the protected `watch`.
  Success is operation completion; `delivery_verified` is always false. Continue with
  the delivery verifier for current application health and user access.
- Resume using the exact returned `receipt` and same mutation input. Only known,
  unstarted steps can continue after fresh target verification and renewed plan review.
  An uncertain write stays blocked and is inspected without another mutation.
- To release a completed/failed event's local fence, use `action=reconcile` with only
  `schema`, `scope`, `enterprise_id` and `receipt`. The CLI queries the exact event
  and prepares a separate confirmation bound to fresh evidence. Confirmed release
  only updates the local fence; it does not roll back or retry the remote operation.
  Missing outcome proof remains `unknown`, with no confirmation offered for release.
- Same-app aliases and legacy mutable commands cannot bypass an active workflow.
  Never edit the protected checkpoint files to force progress.

These CLI commands are not embedded tools. Embedded uses only capabilities actually
provided by its server and reports unsupported continuation instead of invoking local
CLI, reading a client's workspace or inventing a workflow tool.
<!-- rainskills-cli-only:end -->
