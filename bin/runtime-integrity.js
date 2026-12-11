"use strict";

const fs = require("node:fs");
const path = require("node:path");
const MODULES = Object.freeze({
  "rainskills-tools.js": "main",
  "handoff-context.js": ["createHandoffContext", "inspectHandoffContext", "createCodeHandoff"],
  "protected-watch.js": "executeProtectedWatch",
  "read-snapshot.js": "executeReadSnapshot",
  "protected-poll.js": "executeProtectedPoll",
  "delivery-probe.js": "createDeliveryProbe",
  "bridge-errors.js": "errorResult",
  "confirmed-batch.js": "validateBatch",
  "component-recipe.js": "prepareRecipe",
  "deployment-workflow.js": ["prepareWorkflow", "executeWorkflow"],
  "workflow-store.js": ["openWorkflowStore", "assertNoWorkflowFence"],
  "console-compat.js": ["tryMissingToolFallback", "prepareArgumentsForConsoleSchema"],
  "tool-policy.js": "classifyTool",
});
function checkRuntimeIntegrity(directory = __dirname) {
  const missing = [];
  for (const [name, entrypoint] of Object.entries(MODULES)) {
    try {
      const target = path.join(directory, name);
      const info = fs.lstatSync(target);
      if (!info.isFile() || info.isSymbolicLink() || (Array.isArray(entrypoint) ? entrypoint : [entrypoint]).some(name => typeof require(target)[name] !== "function")) missing.push(name);
    } catch { missing.push(name); }
  }
  return { status: missing.length ? "failed" : "ok", missing };
}
module.exports = { checkRuntimeIntegrity };
