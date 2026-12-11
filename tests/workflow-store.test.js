"use strict";
const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const os=require("node:os");const path=require("node:path");
const {openWorkflowStore,assertNoWorkflowFence}=require("../bin/workflow-store.js");
const scope={team_name:"dev",region_name:"local",app_id:1};
function fixture(t){const homeDir=fs.mkdtempSync(path.join(os.tmpdir(),"workflow-store-"));t.after(()=>fs.rmSync(homeDir,{recursive:true,force:true}));return {homeDir,baseUrl:"https://example.invalid"};}
test("private ledger blocks same-app or service alias mutations and permits only its owner",t=>{
 const c=fixture(t);const s=openWorkflowStore(c,scope);const receipt="a".repeat(64);const release=s.lock();
 assert.throws(()=>s.lock(),/active/);
 s.save({schema:"rainskills.deployment-checkpoint.v1",receipt,phase:"executing",service_id:"svc",steps:[{key:"deploy",tool:"rainbond_operate_app",status:"succeeded"}],binding:"b".repeat(64),plan_digest:"c".repeat(64),event_id:"event",completed_at:"2026-12-03T00:00:00Z"});
 assert.throws(()=>assertNoWorkflowFence(c,scope),/pending/);
 assert.throws(()=>assertNoWorkflowFence(c,{service_id:"svc"}),/pending/);
 assert.doesNotThrow(()=>assertNoWorkflowFence(c,scope,receipt));
 release();assert.doesNotThrow(()=>s.lock()());
 s.save({schema:"rainskills.deployment-checkpoint.v1",receipt,phase:"complete",service_id:"svc",steps:[{key:"deploy",tool:"rainbond_operate_app",status:"succeeded"}],binding:"b".repeat(64),plan_digest:"c".repeat(64),event_id:"event",completed_at:"2026-12-03T00:00:00Z"});
 assert.doesNotThrow(()=>assertNoWorkflowFence(c,scope));
});
test("ledger rejects symlinked state and unsafe permissions",t=>{
 const c=fixture(t);fs.mkdirSync(path.join(c.homeDir,"other"));fs.symlinkSync(path.join(c.homeDir,"other"),path.join(c.homeDir,".rainbond"));
 assert.throws(()=>openWorkflowStore(c,scope),/private/);
});
test("app aliases and unscoped mutable aliases cannot bypass an active fence",t=>{
 const c=fixture(t);const s=openWorkflowStore(c,scope);s.save({schema:"rainskills.deployment-checkpoint.v1",receipt:"a".repeat(64),phase:"blocked",service_id:"svc",steps:[{key:"deploy",tool:"rainbond_operate_app",status:"succeeded"}],binding:"b".repeat(64),plan_digest:"c".repeat(64),event_id:"event",completed_at:"2026-12-03T00:00:00Z"});
 assert.throws(()=>assertNoWorkflowFence(c,{...scope,team_name:"team-id-alias"}),/pending/);
 assert.throws(()=>assertNoWorkflowFence(c,{service_alias:"same-component-by-name"}),/scope|pending/);
 assert.doesNotThrow(()=>assertNoWorkflowFence(c,{...scope,app_id:2}));
});
test("malformed complete marker fails closed rather than releasing mutations",t=>{
 const c=fixture(t);const s=openWorkflowStore(c,scope);assert.throws(()=>s.save({schema:"rainskills.deployment-checkpoint.v1",receipt:"a".repeat(64),phase:"complete",steps:[]}),/invalid/);
});
