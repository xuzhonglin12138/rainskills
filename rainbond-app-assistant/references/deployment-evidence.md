# Deployment evidence

Use the existing source profile and rainbond.app.json; this is a reading checklist, not a second manifest or a new API. Reuse known facts. Each slot records its evidence source, unknowns and the check that will validate it; never mark a guess verified.

| Slot | Existing facts to reuse | Verification |
|---|---|---|
| Build units | source kind/ref, subdir, build strategy, Dockerfile/buildSignal | selected ref and real platform build |
| Processes | startHint, service command, ports, protocol | actual startup/listener and service routing |
| State | volumes, managed DB/cache, runtimeDeps | required persistence and provider readiness |
| Configuration | envKeys, manifest config and provider-owned references | effective keys and connection contract; no secret values in reports |
| Startup | dependsOn, migrations/seed requirements | provider first, required migration evidence |
| Exposure | public/internal intent and API/proxy paths | correct target, protocol and same-host API path |
| Assumptions | confidenceBreakdown, readinessGate, source facts | explicit test and outcome; unknown remains unknown |

Do not infer resource IDs, source refs, credentials, destructive scope or mandatory boot values. Stop for missing critical facts. A reversible technical assumption may proceed only within the user's scope and with an explicit validation step. Do not publish a backend merely to make an unknown frontend dependency work.

Keep these requirements with the existing phase/handoff facts so the verifier checks the same API routes, persistence and startup requirements. CLI local work remains within the selected workspace; embedded reads only session/platform facts and hands off missing local analysis.
