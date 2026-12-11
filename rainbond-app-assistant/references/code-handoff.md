# Code/build repair handoff

Stop platform mutation at code_or_build_handoff_needed. Provide only the verified app/component, repository and exact ref, original build event, bounded sanitized failure, suggested checks and the phase to resume. Distinguish application code from unreachable external artifacts or shared-platform incidents; the latter never become a source-code repair suggestion.

<!-- rainskills-cli-only:start -->
When the current command contract supports handoff_code, use `handoff code` with the fixed argv and stdin contract. Keep output bounded and redacted; do not read or attach full logs, environment files or credentials. A caller with an authorized workspace may handle the repair separately, then return to the same source/component. This Skill does not automatically edit, test, commit or push code.
<!-- rainskills-cli-only:end -->

Embedded cannot access a client checkout or execute local helpers. Return the same bounded material to the user/authorized coding host. Before resuming, verify current identity, source ref and event, and refresh stale mutable state only. Changed code/ref must be explicit; deployment after repair still requires authorization for that target. Do not create a replacement component or roll back automatically.
