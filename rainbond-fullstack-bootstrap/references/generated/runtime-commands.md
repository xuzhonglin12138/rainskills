<!-- generated-by: scripts/sync-runtime-contracts.mjs -->
<!-- source-sha256: 86127cd4f2dea936fabbb7daf3c8be84133e75635fd536e7ef342140d753fab3 -->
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
    "context_resolve": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "context",
        "resolve",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin": {
        "default": {
          "required": [
            "enterprise",
            "workspace"
          ]
        },
        "with_hints": {
          "required": [
            "enterprise",
            "workspace"
          ],
          "hints": {
            "team_name": "<team-name>"
          }
        },
        "with_selection": {
          "required": [
            "enterprise",
            "workspace"
          ],
          "selection": {
            "option_id": "<option-id>"
          }
        }
      }
    },
    "list": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "list",
        "--prefix",
        "<tool-prefix>",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ]
    },
    "describe": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "describe",
        "<tool-name>",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ]
    },
    "read": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "read",
        "<tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "tool-catalog",
      "stdin_tip": "Read-only tools accept optional detail_level='compact' to keep responses concise."
    },
    "snapshot": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "snapshot",
        "<runtime|app|component|delivery>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "rainskills.read-snapshot.v1.request",
      "stdin_example": {
        "schema": "rainskills.read-snapshot.v1.request",
        "scope": "app",
        "target": {
          "team_name": "<team>",
          "region_name": "<region>",
          "app_id": 1
        },
        "reads": [
          {
            "tool": "rainbond_get_app_health_overview",
            "arguments": {
              "team_name": "<team>",
              "region_name": "<region>",
              "app_id": 1,
              "detail_level": "compact"
            }
          }
        ]
      }
    },
    "poll": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "poll",
        "<read-tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "rainskills.protected-poll.v1.request"
    },
    "package_upload": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "package-upload",
        "--archive",
        "<archive-path>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "rainbond_init_package_upload.upload_request"
    },
    "handoff_create": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "handoff",
        "create",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "schemas/generated/handoff-requests.schema.yaml#/$defs/create-input"
    },
    "handoff_validate": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "handoff",
        "validate",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "schemas/generated/handoff-requests.schema.yaml#/$defs/validation-input"
    },
    "call": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "call",
        "<tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "tool-catalog"
    },
    "call_confirm": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "call",
        "<tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap",
        "--confirm",
        "<confirmation-id>"
      ],
      "stdin_schema_source": "same-confirmed-input"
    },
    "batch": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "batch",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "confirm_argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "batch",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap",
        "--confirm",
        "<confirmation-id>"
      ],
      "stdin_schema_source": "schemas/generated/confirmed-batch.schema.yaml"
    },
    "recipe": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "recipe",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "confirm_argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "recipe",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap",
        "--confirm",
        "<confirmation-id>"
      ],
      "stdin_schema_source": "schemas/generated/component-recipe.schema.yaml"
    },
    "watch": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "watch",
        "<read-tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "schemas/generated/watch.schema.yaml"
    },
    "handoff_inspect": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "handoff",
        "inspect",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "schemas/generated/handoff-requests.schema.yaml#/$defs/validation-input"
    },
    "handoff_code": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "handoff",
        "code",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "stdin_schema_source": "schemas/generated/code-handoff.schema.yaml"
    },
    "workflow": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "workflow",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap"
      ],
      "confirm_argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "workflow",
        "--input",
        "-",
        "--skill-id",
        "rainbond-fullstack-bootstrap",
        "--confirm",
        "<confirmation-id>"
      ],
      "stdin_schema_source": "schemas/generated/deployment-workflow.schema.yaml"
    }
  }
}
```
