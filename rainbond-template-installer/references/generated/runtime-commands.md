<!-- generated-by: scripts/sync-runtime-contracts.mjs -->
<!-- source-sha256: 7212a6e3638a198c4b34da7857b11ef50971d940849c968e0205a0709cdd89b9 -->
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
        "rainbond-template-installer"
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
    "read": {
      "argv": [
        "node",
        "<home>/.rainbond/bin/rainskills-tools.js",
        "read",
        "<tool>",
        "--input",
        "-",
        "--skill-id",
        "rainbond-template-installer"
      ],
      "stdin_schema_source": "tool-catalog",
      "stdin_tip": "Read-only tools accept optional detail_level='compact' to keep responses concise."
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
        "rainbond-template-installer"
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
        "rainbond-template-installer"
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
        "rainbond-template-installer"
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
        "rainbond-template-installer",
        "--confirm",
        "<confirmation-id>"
      ],
      "stdin_schema_source": "same-confirmed-input"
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
        "rainbond-template-installer"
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
        "rainbond-template-installer"
      ],
      "stdin_schema_source": "schemas/generated/code-handoff.schema.yaml"
    }
  }
}
```
