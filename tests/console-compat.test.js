const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateAppTopologyPlanLocally,
  tryMissingToolFallback,
  prepareArgumentsForConsoleSchema,
  compactClientPayload,
} = require("../bin/console-compat.js");

test("old Console: missing rainbond_validate_app_topology_plan falls back to pure local validator", () => {
  const res = tryMissingToolFallback("rainbond_validate_app_topology_plan", {
    components: [
      { name: "web", k8s_component_name: "order-web", source_kind: "source", ports: [{ port: 80, protocol: "http" }], depends_on: ["api"] },
      { name: "api", k8s_component_name: "order-api", source_kind: "source", ports: [{ port: 3000, protocol: "http" }], depends_on: ["redis"] },
      { name: "redis", k8s_component_name: "order-redis", source_kind: "image", image: "redis:7-alpine", ports: [{ port: 6379, protocol: "tcp" }] },
    ],
  });
  assert.equal(res.handled, true);
  assert.equal(res.output.source, "client_compat_fallback");
  assert.equal(res.output.valid, true);
  assert.deepEqual(res.output.recommended_execution_order, ["redis", "api", "web"]);
  assert(res.output.warnings.some((w) => w.code === "W_MISSING_DB_STORAGE"));
});

test("old Console: missing optional KubeBlocks/CNB read tools degrade gracefully without crashing", () => {
  const kb = tryMissingToolFallback("rainbond_list_kubeblocks_engines", { region_name: "rainbond" });
  assert.equal(kb.handled, true);
  assert.equal(kb.output.available, false);
  assert.equal(kb.output.reason, "unsupported_by_console_version");

  const cnb = tryMissingToolFallback("rainbond_get_cnb_build_capabilities", {});
  assert.equal(cnb.handled, true);
  assert.equal(cnb.output.available, false);

  assert.throws(
    () => tryMissingToolFallback("rainbond_create_kubeblocks_cluster", {}),
    (err) => err.code === "E_CONSOLE_CAPABILITY_UNSUPPORTED"
  );
});

test("old Console: detail_level is auto-stripped when schema does not declare it and payload is compacted client-side", () => {
  const oldTool = {
    name: "rainbond_get_app_health_overview",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        team_name: { type: "string" },
        region_name: { type: "string" },
        app_id: { type: "integer" },
      },
      required: ["team_name", "region_name", "app_id"],
    },
  };
  const prepared = prepareArgumentsForConsoleSchema(oldTool.name, oldTool, {
    team_name: "default",
    region_name: "rainbond",
    app_id: 1,
    detail_level: "compact",
  });
  assert.equal("detail_level" in prepared.argumentsValue, false);
  assert.equal(prepared.clientCompact, true);

  const compacted = compactClientPayload({
    status: "running",
    create_time: "2026-01-01",
    tenant_id: "t1",
    items: [{ service_id: "s1", update_time: "2026-01-02", logo: "abc" }],
  });
  assert.deepEqual(compacted, { status: "running", items: [{ service_id: "s1" }] });
});

test("old Console: legacy stream-only port enum allows single-port tcp add and rejects batch/update_protocol tcp cleanly", () => {
  const oldPortTool = {
    name: "rainbond_manage_component_ports",
    inputSchema: {
      type: "object",
      properties: {
        operation: { type: "string" },
        port: { type: "integer" },
        protocol: { type: "string", enum: ["http", "https", "stream", "grpc"] },
      },
    },
  };
  const singleAdd = prepareArgumentsForConsoleSchema(oldPortTool.name, oldPortTool, {
    operation: "add",
    port: 6379,
    protocol: "tcp",
  });
  assert.equal(singleAdd.compatNote, "legacy_console_single_port_tcp_passthrough");

  assert.throws(
    () => prepareArgumentsForConsoleSchema(oldPortTool.name, oldPortTool, {
      operation: "update_protocol",
      port: 6379,
      protocol: "tcp",
    }),
    (err) => err.code === "E_CONSOLE_PORT_PROTOCOL_COMPAT"
  );

  assert.throws(
    () => prepareArgumentsForConsoleSchema(oldPortTool.name, oldPortTool, {
      operation: "add",
      ports: [{ port: 6379, protocol: "tcp" }],
    }),
    (err) => err.code === "E_CONSOLE_PORT_PROTOCOL_COMPAT"
  );
});

test("old Console: build_info.repo_url without branch is rejected before dispatch to prevent master reset", () => {
  const buildTool = { name: "rainbond_build_component", inputSchema: { type: "object", properties: { build_info: { type: "object" } } } };
  assert.throws(
    () => prepareArgumentsForConsoleSchema(buildTool.name, buildTool, {
      build_info: { repo_url: "https://github.com/org/repo.git" },
    }),
    (err) => err.code === "E_BUILD_INFO_BRANCH_REQUIRED"
  );
  const ok = prepareArgumentsForConsoleSchema(buildTool.name, buildTool, {
    build_info: { repo_url: "https://github.com/org/repo.git", branch: "feature/x" },
  });
  assert.equal(ok.argumentsValue.build_info.branch, "feature/x");
});

test("local topology validator catches dependency cycles and invalid protocols", () => {
  const out = validateAppTopologyPlanLocally({
    components: [
      { name: "a", source_kind: "source", ports: [{ port: 80, protocol: "bogus" }], depends_on: ["b"] },
      { name: "b", source_kind: "source", ports: [{ port: 8080, protocol: "stream" }], depends_on: ["a"] },
    ],
  });
  assert.equal(out.valid, false);
  assert(out.errors.some((e) => e.code === "E_INVALID_PORT_PROTOCOL"));
  assert(out.errors.some((e) => e.code === "E_DEPENDENCY_CYCLE"));
  assert(out.warnings.some((w) => w.code === "W_LEGACY_STREAM_PROTOCOL"));
});
