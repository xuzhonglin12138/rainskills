# Open-source application deployment failure-mode playbook

Use this playbook only after matching fresh Rainbond and application evidence. It captures reusable deployment lessons; it is not a substitute for the upstream application's official documentation.

## Contents

- Missing required configuration
- Reverse-proxy and same-origin failures
- Browser protocol mismatches
- Lost state or generated keys
- Self-provisioning dependencies
- Slow or failed image pulls
- Shared-storage or control-plane failure during a build
- Secure-cookie last mile
- Installer-generated Compose and Helm parser fallback
- Duplicate internal domains

## Missing required configuration

**Evidence:** a component exits immediately and its log names a missing required setting.

**Action:** confirm the setting in the official descriptor or docs, check env conflicts and mounted config overrides, add only that setting, redeploy the affected component, then recheck whole-app health.

Do not bulk-copy every upstream env value. Preserve the smallest evidence-backed configuration and keep secret values user-supplied.

## Reverse-proxy and same-origin failures

**Evidence:** UI and API containers are individually healthy, but browser routes or API calls fail; the browser expects relative paths or the official proxy fans one origin out to several upstreams.

**Action:** retain one reverse-proxy component, mount the official routing configuration, wire an explicit dependency from the proxy to every upstream, render verified internal addresses, and expose only the proxy.

Verify the UI, API paths, static assets, redirects, and primary route through the proxy. A stock proxy default page is not application success.

## Browser protocol mismatches

**Evidence:** the process and proxy are healthy, but a login or setup API rejects a handcrafted request identically for correct and incorrect input.

**Action:** inspect the official frontend and backend source for client-side encryption, CSRF, nonce, signature, or setup-handshake requirements. Verify through the real UI or reproduce the complete protocol.

Do not infer data corruption from a plain request that does not implement the browser protocol. Dify-like applications can encrypt login fields in the frontend, so a plain request is not an equivalent smoke test.

## Lost state or generated keys

**Evidence:** setup initially works, but credentials, uploads, or generated-key operations fail after a restart; logs report missing key or file state.

**Action:** identify the official durable data path, attach persistent writable storage, and share the same volume with every component that must read the files. A command that regenerates keys, rewrites accounts, or mutates application data requires explicit user confirmation and must come from official operations documentation.

Verify by repeating the affected UI/core flow after another controlled restart. Do not claim persistence from mount presence alone.

## Self-provisioning dependencies

**Evidence:** an early log says a database, schema, index, or queue is missing, then later logs show initialization or migration progressing.

**Action:** observe the anchored build/runtime event and later logs before classifying a blocker. Some suites create their own database or schema on first start.

Do not repair a dependency that is already self-provisioning successfully.

## Slow or failed image pulls

**Evidence:** deployment remains in image download or component creation longer than normal.

**Action:** use the Runtime Gate's same protected watch handle and the same anchored event while the image pull is pending. Keep the cumulative budget and exact receipt input; report meaningful progress without manual wait loops, another build or budget resets. At cancellation, budget exhaustion or a genuine blocker, stop and retain the event. Authorization, conflict, rate-limit and platform refusals cannot be retried through receipt replay. Large or overseas images may pull slowly. Diagnose only after a terminal error or concrete pod event identifies authentication, registry reachability, missing tag, rate limit, or pull failure.

After a confirmed terminal pull failure, try at most one approved registry/proxy correction. If the same image remains unreachable, stop instead of looping.

Separate registry layers (including Dockerfile `FROM`), OS packages (apt), and language packages (npm/pnpm/pip). A registry mirror does not accelerate the other two. Candidate mirrors must be user-provided, organization-approved, or documented by the upstream/vendor; never invent a list of public proxies. Probe the exact image/tag/architecture from the actual builder or pull environment using existing authorized capabilities, then preserve the upstream digest where verifiable. A reachable mirror homepage or agent-host download is insufficient evidence. Keep credentials at their original registry and do not forward private image credentials to a public mirror. Make at most one verified fallback within the existing repair budget; changing cluster-wide BuildKit/runtime mirror configuration requires separately authorized platform scope.

For HTTPS package-source failures, distinguish missing CA trust from network slowness. Repair the trust chain using the official base-image/package guidance or hand off the build-source change. Do not disable certificate verification or silently downgrade HTTPS to HTTP. Do not replace delivery mode or repeatedly rebuild merely to test different mirrors.

## Shared-storage or control-plane failure during a build

**Evidence:** image export/push coincides with registry timeouts, console empty replies, a shared database becoming unready, or kernel NFS timeouts / blocked storage tasks. Temporal correlation alone does not establish that the build caused the incident.

**Action:** stop new application writes, uploads, builds, pushes and publication. Preserve the event, timestamps and bounded evidence, report a platform incident, and follow the platform protection gate. A failed transport is not an expired token. Do not repeatedly reconnect, switch console ports/environments, delete components or start local-image fallbacks. Do not infer service ownership from a neighboring port returning a static homepage.

If the user authorizes platform recovery and host access, inspect the verified host's storage, actual memory/I/O pressure, blocked-task stacks, database readiness and Service endpoints. Stop only the incident build through an available supported cancellation path, verify termination and preserve its source/cache/data. Never start by force-deleting the database, rebooting the host, restarting all NFS clients, unmounting storage, dropping caches or removing volumes. A measured, reversible host adjustment must record its previous value, scope and verification; an incident-specific thread count is not a universal fix.

Recovery requires fresh evidence that storage responds, database and affected console Pods are ready, endpoints are restored, and both the original user URL and a database-dependent console route work. A root-page HTTP 200, NFS service `active`, or Pod `Running` alone is insufficient. Keep the application task stopped until the user authorizes resuming it.

## Secure-cookie last mile

**Evidence:** the UI loads, but login loops, session cookies disappear, or callbacks redirect to the wrong scheme or host after passing through the external gateway.

**Action:** compare the real external entry with the application's official public-URL, trusted-proxy, forwarded-header, and secure-cookie settings. Preserve HTTPS at the user-facing entry and ensure the proxy forwards the original scheme and host. When the public URL could not exist before the first deployment, use a two-phase flow: obtain the real entry from `access_infos`, set only the evidence-backed public URL or cookie mode, redeploy once, then repeat the authenticated smoke.

Verify in a browser by completing login and one authenticated navigation or write. A root-path response cannot validate cookies.

## Installer-generated Compose and Helm parser fallback

**Evidence:** an official Helm chart was found but the Rainbond Helm parser rejected it, or the upstream installer generates `docker-compose.yml` plus env/config/key directories and the agent cannot upload that complete generated artifact.

**Action:** do not classify the parser or Compose-upload limitation as the application blocker. Return to the pinned official inventory, render/read the chart or installer templates as evidence, and use per-component image modeling when every required workload, config, dependency, storage path, init behavior, and gateway route is representable. Stop before writes when any of those semantics cannot be reproduced safely.

For Harbor-like installers, `prepare` output is a config bundle, not just a Compose file. Do not deploy bare Registry/Core/Portal/Jobservice images without their effective env files, mounted config, persistent data, generated-key contract, and single external routing entry.

If the public hostname is not known until Rainbond creates a gateway entry, create and configure the entry without claiming delivery, read the real `access_infos`, then apply the official public-URL settings and redeploy once. When the user accepts the generated entry, do not ask them to supply a separate domain.

## Duplicate internal domains

**Evidence:** a second deployment in the same namespace cannot claim an internal domain already used by another component.

**Action:** choose a unique DNS-safe `k8s_service_name` for every colliding provider and rewrite all URLs, DSNs, callbacks, and proxy upstreams that embed those hostnames. Prefer port alias injection wherever the application consumes separate `_HOST` and `_PORT` variables.

Verify that no old hostname remains in runtime env or mounted routing config before redeploying.
