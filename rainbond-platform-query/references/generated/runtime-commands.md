<!-- generated-by: scripts/sync-runtime-contracts.mjs -->
<!-- source-sha256: 12fd621c80953754f86ed18779d3c45f271fe3ea89ae3afe0c5fe22262783a15 -->
<!-- profile: cli -->
# Fixed CLI commands (on demand)

Read only the command required by this phase. These argv are exact; substitute documented placeholders and keep JSON on stdin. Approval and host waiting rules remain in runtime-gate.md and runtime-hosts.md. For watch, read schemas/generated/watch.schema.yaml relative to this installed Skill root if field details are needed. Use the real read-tool response shape for status_path (an event list is not a status string), and match an exact event/service/job/instance. Keep the same input when adding a returned receipt. terminal event/job receipts are historical evidence, not fresh readiness. handoff inspect reports identity reuse separately from mutable freshness; handoff code is caller-supplied unverified material and never authorizes publication.

```json
{
  "schema": "rainskills.single-runtime-contract.v1",
  "package_version": "rainskills@0.1.50",
  "runtime_status": [
    "node",
    "<home>/.rainbond/lib/rainskills/bin/rainskills.js",
    "runtime",
    "status",
    "--json"
  ],
  "runtime_connect": {
    "saas": [
      "node",
      "<home>/.rainbond/lib/rainskills/bin/rainskills.js",
      "runtime",
      "connect",
      "<target>",
      "--saas"
    ],
    "private_existing": [
      "node",
      "<home>/.rainbond/lib/rainskills/bin/rainskills.js",
      "runtime",
      "connect",
      "<target>",
      "--rainbond-url",
      "<console-origin>"
    ],
    "install_private": [
      "node",
      "<home>/.rainbond/lib/rainskills/bin/rainskills.js",
      "runtime",
      "connect",
      "<target>",
      "--install-private",
      "--location",
      "<local-or-server>"
    ],
    "reconnect": [
      "node",
      "<home>/.rainbond/lib/rainskills/bin/rainskills.js",
      "runtime",
      "reconnect",
      "<target>"
    ]
  },
  "input_commands": {
    "query": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "query",
        "<tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-platform-query"
      ],
      "stdin_schema_source": "platform-query-allowlist",
      "allowlist": [
        "rainbond_get_current_user",
        "rainbond_query_enterprises",
        "rainbond_query_teams",
        "rainbond_query_regions",
        "rainbond_query_apps",
        "rainbond_get_team_apps",
        "rainbond_query_components",
        "rainbond_get_app_health_overview",
        "rainbond_get_component_summary"
      ],
      "stdin_examples": {
        "team_apps": {
          "team_name": "<team>",
          "region_name": "<region>"
        },
        "app_health": {
          "team_name": "<team>",
          "region_name": "<region>",
          "app_id": 1,
          "detail_level": "compact"
        },
        "component_summary": {
          "team_name": "<team>",
          "region_name": "<region>",
          "app_id": 1,
          "service_id": "<service_id>",
          "detail_level": "compact"
        }
      }
    }
  }
}
```
