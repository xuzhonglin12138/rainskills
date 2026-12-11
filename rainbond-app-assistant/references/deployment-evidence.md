# Deployment evidence

Use the existing source profile and rainbond.app.json; this is a reading checklist, not a second manifest or a new API. Reuse known facts. Each slot records its evidence source, unknowns and the check that will validate it; never mark a guess verified.

| Slot | Existing facts to reuse | Verification |
|---|---|---|
| Build units | source kind/ref, subdir, build strategy, Dockerfile/buildSignal, optional `rainbond_get_cnb_build_capabilities` (if unsupported by Console, fall back to standard source detection without retrying) | selected ref and real platform CNB/Dockerfile build (do not force hand-written Dockerfile when CNB supports the language) |
| Processes | startHint, service command, ports, canonical protocol (`http`/`https`/`tcp`/`udp`/`tcp+udp`/`grpc`, never `stream`; on legacy Console port schemas, use single-port `add` with `tcp` rather than batch/stream) | actual startup/listener and service routing |
| State | volumes, optional managed KubeBlocks DB/cache (`rainbond_list_kubeblocks_engines` / `rainbond_create_kubeblocks_cluster` / `rainbond_get_kubeblocks_connection`; if unavailable on older Console, fall back to templates or container images with persistent volumes), runtimeDeps | prefer KubeBlocks managed DBs when cluster/Console supports them; otherwise explicit persistent volume and provider readiness |
| Configuration | envKeys, manifest config and provider-owned references | effective keys and connection contract; no secret values in reports |
| Startup | dependsOn, migrations/seed requirements, `rainbond_validate_app_topology_plan` dry-run (auto-falls back locally on older Console) | provider first, zero cycle/protocol/name errors, required migration evidence |
| Exposure | public/internal intent and API/proxy paths | correct target, protocol and same-host API path |
| Assumptions | confidenceBreakdown, readinessGate, source facts | explicit test and outcome; unknown remains unknown |

Do not infer resource IDs, source refs, credentials, destructive scope or mandatory boot values. Stop for missing critical facts. A reversible technical assumption may proceed only within the user's scope and with an explicit validation step. Do not publish a backend merely to make an unknown frontend dependency work.

Keep these requirements with the existing phase/handoff facts so the verifier checks the same API routes, persistence and startup requirements. CLI local work remains within the selected workspace; embedded reads only session/platform facts and hands off missing local analysis.
