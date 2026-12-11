"use strict";

const { BridgeError, EXIT } = require("./bridge-errors.js");

const DNS_LABEL_RE = /^[a-z]([-a-z0-9]{0,61}[a-z0-9])?$/;
const CANONICAL_PORT_PROTOCOLS = ["http", "https", "tcp", "udp", "tcp+udp", "grpc"];
const MANAGED_DB_IMAGE_HINTS = ["postgres", "mysql", "mariadb", "redis", "mongo", "mongodb"];
const COMPACT_STRIP_KEYS = new Set([
  "create_time",
  "update_time",
  "tenant_id",
  "service_region",
  "order_index",
  "logo",
  "note",
]);
const OPTIONAL_CAPABILITY_READ_FALLBACKS = Object.freeze({
  rainbond_list_kubeblocks_engines: () => ({
    available: false,
    engines: [],
    storage_classes: [],
    reason: "unsupported_by_console_version",
    fallback: "use_template_or_container_image_with_storage",
    note: "Current Console version does not expose KubeBlocks MCP tools; use Rainbond app templates or container images with persistent volumes instead.",
  }),
  rainbond_get_cnb_build_capabilities: () => ({
    available: false,
    default_strategy: "platform_detect",
    capabilities: [],
    reason: "unsupported_by_console_version",
    fallback: "use_standard_source_detection_check",
    note: "Current Console version does not expose CNB capability discovery; proceed with standard Rainbond source detection.",
  }),
});
const OPTIONAL_CAPABILITY_UNSUPPORTED_TOOLS = new Set([
  "rainbond_create_kubeblocks_cluster",
  "rainbond_get_kubeblocks_connection",
  "rainbond_delete_kubeblocks_cluster",
]);

function validateAppTopologyPlanLocally(args) {
  const components = args && args.components;
  if (!Array.isArray(components) || components.length === 0) {
    throw new BridgeError("components must be a non-empty list", EXIT.USAGE, undefined, "E_INPUT_INVALID");
  }
  const errors = [];
  const warnings = [];
  const seenNames = new Set();
  const seenK8sNames = new Set();
  const byName = new Map();

  for (let idx = 0; idx < components.length; idx += 1) {
    const comp = components[idx];
    if (!comp || typeof comp !== "object" || Array.isArray(comp)) {
      errors.push({ index: idx, code: "E_INVALID_COMPONENT", message: "component entry must be an object" });
      continue;
    }
    const name = String(comp.name || "").trim();
    if (!name) {
      errors.push({ index: idx, code: "E_MISSING_NAME", message: "component name is required" });
      continue;
    }
    if (seenNames.has(name)) {
      errors.push({ component: name, code: "E_DUPLICATE_NAME", message: `duplicate component name: ${name}` });
    }
    seenNames.add(name);
    byName.set(name, comp);

    const k8sName = String(comp.k8s_component_name || "").trim();
    if (k8sName) {
      if (!DNS_LABEL_RE.test(k8sName)) {
        errors.push({ component: name, code: "E_INVALID_K8S_NAME", message: `invalid k8s_component_name: ${k8sName}` });
      } else if (seenK8sNames.has(k8sName)) {
        errors.push({ component: name, code: "E_DUPLICATE_K8S_NAME", message: `duplicate k8s_component_name: ${k8sName}` });
      }
      seenK8sNames.add(k8sName);
    }

    const sourceKind = String(comp.source_kind || "").trim().toLowerCase();
    if (!["source", "image", "package", "kubeblocks", "template"].includes(sourceKind)) {
      errors.push({ component: name, code: "E_INVALID_SOURCE_KIND", message: `unsupported source_kind: ${sourceKind}` });
    }

    const image = String(comp.image || "").toLowerCase();
    if (sourceKind === "image" && MANAGED_DB_IMAGE_HINTS.some((hint) => image.includes(hint))) {
      warnings.push({
        component: name,
        code: "W_PREFER_KUBEBLOCKS",
        message: `database/cache image '${comp.image}' detected; prefer managed KubeBlocks when supported, otherwise attach persistent storage.`,
      });
      if (!comp.volumes && !comp.storage) {
        warnings.push({
          component: name,
          code: "W_MISSING_DB_STORAGE",
          message: `stateful image component '${name}' has no persistent volume declared.`,
        });
      }
    }

    const ports = comp.ports || [];
    if (!Array.isArray(ports)) {
      errors.push({ component: name, code: "E_INVALID_PORTS", message: "ports must be an array" });
    } else {
      const seenPorts = new Set();
      for (const p of ports) {
        if (!p || typeof p !== "object" || Array.isArray(p)) {
          errors.push({ component: name, code: "E_INVALID_PORT_ITEM", message: "port entry must be an object" });
          continue;
        }
        const portNum = p.port;
        if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
          errors.push({ component: name, code: "E_INVALID_PORT_NUMBER", message: `invalid port: ${portNum}` });
        } else if (seenPorts.has(portNum)) {
          errors.push({ component: name, code: "E_DUPLICATE_PORT", message: `duplicate port: ${portNum}` });
        } else {
          seenPorts.add(portNum);
        }
        const proto = String(p.protocol || "").trim().toLowerCase();
        if (proto === "stream") {
          warnings.push({
            component: name,
            code: "W_LEGACY_STREAM_PROTOCOL",
            message: `port ${portNum} uses legacy protocol 'stream'; use canonical 'tcp' instead.`,
          });
        } else if (!CANONICAL_PORT_PROTOCOLS.includes(proto)) {
          errors.push({
            component: name,
            code: "E_INVALID_PORT_PROTOCOL",
            message: `invalid protocol '${proto}' on port ${portNum}; expected one of ${CANONICAL_PORT_PROTOCOLS.join(", ")}`,
          });
        }
      }
    }
  }

  const depsMap = new Map();
  for (const [name, comp] of byName.entries()) {
    const rawDeps = comp.depends_on || [];
    if (!Array.isArray(rawDeps)) {
      errors.push({ component: name, code: "E_INVALID_DEPENDS_ON", message: "depends_on must be an array" });
      depsMap.set(name, []);
      continue;
    }
    const validDeps = [];
    for (const dep of rawDeps) {
      const depName = String(dep || "").trim();
      if (depName === name) {
        errors.push({ component: name, code: "E_SELF_DEPENDENCY", message: "component cannot depend on itself" });
      } else if (!byName.has(depName)) {
        errors.push({ component: name, code: "E_MISSING_DEPENDENCY", message: `dependency '${depName}' is missing from plan` });
      } else {
        validDeps.push(depName);
      }
    }
    depsMap.set(name, validDeps);
  }

  const order = [];
  const visiting = new Set();
  const visited = new Set();
  function dfs(node) {
    if (visited.has(node)) return;
    if (visiting.has(node)) {
      errors.push({ component: node, code: "E_DEPENDENCY_CYCLE", message: `dependency cycle detected at ${node}` });
      return;
    }
    visiting.add(node);
    for (const dep of depsMap.get(node) || []) dfs(dep);
    visiting.delete(node);
    visited.add(node);
    order.push(node);
  }
  for (const name of byName.keys()) dfs(name);

  return {
    valid: errors.length === 0,
    component_count: byName.size,
    recommended_execution_order: errors.length === 0 ? order : [],
    errors,
    warnings,
    source: "client_compat_fallback",
  };
}

function tryMissingToolFallback(toolName, argumentsValue) {
  if (toolName === "rainbond_validate_app_topology_plan") {
    return { handled: true, output: validateAppTopologyPlanLocally(argumentsValue) };
  }
  if (Object.hasOwn(OPTIONAL_CAPABILITY_READ_FALLBACKS, toolName)) {
    return { handled: true, output: OPTIONAL_CAPABILITY_READ_FALLBACKS[toolName](argumentsValue) };
  }
  if (OPTIONAL_CAPABILITY_UNSUPPORTED_TOOLS.has(toolName)) {
    throw new BridgeError(
      `Current Console version does not expose ${toolName}; do not retry — use Rainbond app templates or container images with persistent storage instead.`,
      EXIT.TOOL,
      {
        error: "unsupported_by_console_version",
        code: "E_CONSOLE_CAPABILITY_UNSUPPORTED",
        tool: toolName,
        fallback: "use_template_or_container_image_with_storage",
      },
      "E_CONSOLE_CAPABILITY_UNSUPPORTED"
    );
  }
  return { handled: false };
}

function prepareArgumentsForConsoleSchema(toolName, tool, argumentsValue) {
  const args = argumentsValue && typeof argumentsValue === "object" && !Array.isArray(argumentsValue)
    ? { ...argumentsValue }
    : argumentsValue;
  let clientCompact = false;
  let compatNote = null;
  const props = tool?.inputSchema?.properties && typeof tool.inputSchema.properties === "object"
    ? tool.inputSchema.properties
    : {};

  if (args && typeof args === "object" && !Array.isArray(args)) {
    // 1. Auto-strip detail_level when connected to an older Console schema that does not declare it.
    if (Object.prototype.hasOwnProperty.call(args, "detail_level") && !Object.prototype.hasOwnProperty.call(props, "detail_level")) {
      clientCompact = String(args.detail_level || "").trim().toLowerCase() === "compact";
      delete args.detail_level;
    }

    // 2. Guard old Console's implicit build_info.branch -> "master" reset on raw build calls.
    if (toolName === "rainbond_build_component" && args.build_info && typeof args.build_info === "object") {
      const repoUrl = typeof args.build_info.repo_url === "string" ? args.build_info.repo_url.trim() : "";
      const branch = typeof args.build_info.branch === "string" ? args.build_info.branch.trim() : "";
      if (repoUrl && !branch) {
        throw new BridgeError(
          "build_info.repo_url requires an explicit branch to avoid older Console versions resetting code_version to master",
          EXIT.USAGE,
          undefined,
          "E_BUILD_INFO_BRANCH_REQUIRED"
        );
      }
    }

    // 3. Port protocol backward compatibility against older Consoles whose enum still lists stream instead of tcp.
    if (["rainbond_manage_component_ports", "rainbond_handle_component_ports"].includes(toolName)) {
      const protoEnum = Array.isArray(props.protocol?.enum) ? props.protocol.enum : null;
      const isLegacyStreamOnlyEnum = Boolean(protoEnum && protoEnum.includes("stream") && !protoEnum.includes("tcp"));
      if (isLegacyStreamOnlyEnum) {
        const op = String(args.operation || "").trim().toLowerCase();
        const hasBatchPorts = Array.isArray(args.ports) && args.ports.length > 0;
        const requestedSingleTcp = typeof args.protocol === "string" && args.protocol.trim().toLowerCase() === "tcp";
        const requestedBatchTcp = hasBatchPorts && args.ports.some(
          (item) => item && typeof item === "object" && typeof item.protocol === "string" && item.protocol.trim().toLowerCase() === "tcp"
        );
        if (requestedBatchTcp || (requestedSingleTcp && op !== "add")) {
          throw new BridgeError(
            "Connected Console exposes legacy port enum [http,https,stream,grpc] and rejects tcp in batch/update_protocol; use single-port operation='add' with protocol='tcp' or upgrade Console (do not substitute legacy 'stream' on Go cores that drop stream ports).",
            EXIT.USAGE,
            {
              error: "legacy_console_port_protocol_enum",
              code: "E_CONSOLE_PORT_PROTOCOL_COMPAT",
              console_enum: protoEnum,
              next_action: "use_single_port_add_tcp_or_upgrade_console",
            },
            "E_CONSOLE_PORT_PROTOCOL_COMPAT"
          );
        }
        if (requestedSingleTcp && op === "add" && !hasBatchPorts) {
          // Verified on legacy Console: single-port add handler accepts 'tcp' even though its schema enum only lists 'stream'.
          compatNote = "legacy_console_single_port_tcp_passthrough";
        }
      }
    }
  }

  return { argumentsValue: args, clientCompact, compatNote };
}

function compactClientPayload(value) {
  if (Array.isArray(value)) return value.map(compactClientPayload);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (COMPACT_STRIP_KEYS.has(key)) continue;
      out[key] = compactClientPayload(item);
    }
    return out;
  }
  return value;
}

module.exports = {
  validateAppTopologyPlanLocally,
  tryMissingToolFallback,
  prepareArgumentsForConsoleSchema,
  compactClientPayload,
};
