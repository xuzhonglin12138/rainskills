"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const handoff = require("../bin/handoff-context.js");
const cli = path.join(__dirname, "../bin/rainskills-tools.js");
const value = {
  producer: "rainbond-app-assistant", profile: "cli", observed_at: "2026-12-03T00:00:00.000Z", enterprise_id: "e", team_id: "t", team_name: "team", region_name: "r", app_id: 1, app_name: "app", endpoint: "https://example.invalid", runtime_revision: "rev", snapshot_revision: "snap", source_kind: "source", runtime_state: "runtime_unhealthy", next_phase: "troubleshoot", invalidation_reason: null
};
test("handoff inspect targets mutable refresh while preserving stable identity", () => {
  const context = handoff.createHandoffContext(value);
  const stale = handoff.inspectHandoffContext(context, {
    current: value, now: Date.parse(value.observed_at) + 31000
  });
  assert.equal(stale.identity_reusable, true);
  assert.deepEqual(stale.refresh_required, ["mutable_state"]);
  assert.equal(stale.valid, false);
  const changed = handoff.inspectHandoffContext(context, {
    current: {
      ...value, app_id: 2
    }, now: Date.parse(value.observed_at) + 1000
  });
  assert.equal(changed.identity_reusable, false);
  assert.deepEqual(changed.refresh_required, ["workspace_identity", "mutable_state"]);
  assert.equal(handoff.inspectHandoffContext(context, {
    current: value, now: Date.parse(value.observed_at) - 1000
  }).identity_reusable, false);
});
test("code handoff preserves exact source and strips credential-shaped evidence", () => {
  const result = handoff.createCodeHandoff({
    schema: "rainskills.code-handoff.v1.request", repository: "https://example.invalid/source.git", ref: "release/exact", service_id: "svc", event_id: "event", summary: "build failed: Authorization: Bearer private-value DB_PASSWORD=hunter2", checks: ["Inspect entrypoint and the build log near the error"]
  });
  assert.equal(result.ref, "release/exact");
  assert.equal(result.next_action, "repair_source_then_revalidate");
  assert.equal(result.publish_authorized, false);
  assert(!JSON.stringify(result).includes("hunter2"));
  assert(!JSON.stringify(result).includes("private-value"));
  for (const extra of [
    {
      repository: "https://u:pass@example.invalid/repo"
    }, {
      repository: "https://example.invalid/repo?token=foo"
    }, {
      local_path: "/etc/passwd"
    }, {
      checks: Array(9).fill("x")
    }
  ])
    assert.throws(() => handoff.createCodeHandoff({
      schema: "rainskills.code-handoff.v1.request", repository: "https://example.invalid/repo", ref: "main", service_id: "svc", event_id: "event", summary: "compile error", checks: ["inspect"], ...extra
    }));
});
test("handoff code is available through the CLI without loading credentials", () => {
  const p = spawnSync(process.execPath, [cli, "handoff", "code", "--input", "-", "--skill-id", "rainbond-fullstack-troubleshooter"], {
    encoding: "utf8", env: {}, input: JSON.stringify({
      schema: "rainskills.code-handoff.v1.request", repository: "https://example.invalid/repo", ref: "abc", service_id: "svc", event_id: "event", summary: "compile failed", checks: ["inspect source"]
    })
  });
  assert.equal(p.status, 0, p.stderr);
  assert.equal(JSON.parse(p.stdout).schema, "rainskills.code-handoff.v1.result");
});
test("code handoff redacts database URI credentials and secret query values without losing diagnosis", () => {
  const base = {
    schema: "rainskills.code-handoff.v1.request", repository: "https://example.invalid/repo", ref: "release/exact", service_id: "svc", event_id: "event", summary: "Connection refused: postgresql://app:p4ssword@db.internal:5432/app", checks: ["Inspect REDIS_URL=redis://default:r3dispass@redis.internal:6379"]
  };
  const one = handoff.createCodeHandoff(base);
  assert(!JSON.stringify(one).includes("p4ssword"));
  assert(!JSON.stringify(one).includes("r3dispass"));
  assert.match(one.summary, /Connection refused/);
  assert.match(one.summary, /db.internal:5432/);
  assert.equal(one.repository, base.repository);
  assert.equal(one.ref, base.ref);
  for (const uri of [
    "mysql://user:sqlpass@mysql:3306/db", "mongodb+srv://user:mongopass@mongo/db?retryWrites=true", "amqp://user:queuepass@mq/vhost", "jdbc:postgresql://db/app?user=app&password=jdbcpass", "redis://cache?auth=redispass&db=1", "custom+db://user:custompass@host/database?api_key=querypass"
  ]) {
    const out = handoff.createCodeHandoff({
      ...base, summary: `Failure near connection ${uri}`, checks: ["Inspect startup exit status"]
    });
    assert.doesNotMatch(out.summary, /sqlpass|mongopass|queuepass|jdbcpass|redispass|custompass|querypass/);
    assert.match(out.summary, /Failure near connection/);
  }
});

test("code handoff removes complete authorization header values in text and structured diagnostics", () => {
  const examples = [
    ['Authorization: Basic dXNlcjpwYXNz', ['Basic', 'dXNlcjpwYXNz']],
    ['Proxy-Authorization: Basic cHJveHk6cGFzcw==', ['Basic', 'cHJveHk6cGFzcw==']],
    ['authorization = Bearer bearer-private-value', ['Bearer', 'bearer-private-value']],
    ['Proxy-Authorization: GRJWT grjwt-private-value', ['GRJWT', 'grjwt-private-value']],
    ['Authorization: Digest username="private-user", realm="private-realm", nonce="private-nonce", response="private-response"', ['Digest', 'private-user', 'private-realm', 'private-nonce', 'private-response']],
    [JSON.stringify({ Authorization: 'Basic json-private-value', Accept: 'application/json' }), ['Basic', 'json-private-value']],
    [JSON.stringify({ 'Proxy-Authorization': 'Digest username="json-user", nonce="json-nonce", response="json-response"' }), ['Digest', 'json-user', 'json-nonce', 'json-response']],
    ["{'Authorization': 'GRJWT dict-private-value', 'status': 403}", ['GRJWT', 'dict-private-value']],
    ["{'Proxy-Authorization': 'Bearer dict-bearer-value'}", ['Bearer', 'dict-bearer-value']],
    ['Authorization: Token unrecognized-scheme-credential', ['Token', 'unrecognized-scheme-credential']],
    ['Authorization: "Basic unterminated-private-value', ['Basic', 'unterminated-private-value']],
  ];
  for (const [header, secrets] of examples) {
    const result = handoff.createCodeHandoff({
      schema: "rainskills.code-handoff.v1.request",
      repository: "https://example.invalid/repo", ref: "release/exact", service_id: "svc", event_id: "event",
      summary: `HTTP request failed: ${header}`,
      checks: [`Inspect failed request: ${header}`],
    });
    for (const secret of secrets) assert(!JSON.stringify(result).includes(secret), `leaked ${secret}`);
    assert.match(result.summary, /^HTTP request failed:/);
    assert.match(result.checks[0], /^Inspect failed request:/);
    assert.equal(result.repository, "https://example.invalid/repo");
    assert.equal(result.ref, "release/exact");
  }
});

test("code handoff redacts encoded DSNs and query usernames/passwords", () => {
  const cases = [
    ['postgresql://private-user:p%40ssword@db.internal:5432/app', ['private-user', 'p%40ssword', 'p@ssword']],
    ['postgresql://space-user:p%20ass@db.internal/app', ['space-user', 'p%20ass', 'p ass']],
    [encodeURIComponent('postgresql://encoded-user:p%20ass@db.internal/app'), ['encoded-user', 'p%20ass', 'p ass']],
    ['postgresql://db/app?%2575sername=double-user&%2570assword=double-pass', ['double-user', 'double-pass']],
    ['jdbc:postgresql://db/app?%75sername=query-user&%70assword=query-pass', ['query-user', 'query-pass']],
    [encodeURIComponent('redis://cache-user:cache-pass@cache.internal:6379'), ['cache-user', 'cache-pass']],
    [encodeURIComponent(encodeURIComponent('mongodb://mongo-user:mongo-pass@mongo.internal/app')), ['mongo-user', 'mongo-pass']],
    ['mysql://db/app?user=db-user&password=db-pass&timeout=10', ['db-user', 'db-pass']],
  ];
  for (const [dsn, secrets] of cases) {
    const result = handoff.createCodeHandoff({
      schema: "rainskills.code-handoff.v1.request",
      repository: "https://example.invalid/repo", ref: "release/exact", service_id: "svc", event_id: "event",
      summary: `Connection failed: ${dsn}`, checks: [`Inspect DB_URL=${dsn}`],
    });
    for (const secret of secrets) assert(!JSON.stringify(result).includes(secret), `leaked ${secret}`);
    assert.match(result.summary, /^Connection failed:/);
    assert.match(result.checks[0], /^Inspect DB_URL=/);
  }
});
