"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { prepareWorkflow, preflightWorkflow, executeWorkflow } = require("../bin/deployment-workflow.js");
const scope = { team_name: "dev", region_name: "local", app_id: 1 };
const request = (extra = {}) => ({ schema: "rainskills.deployment-workflow.v1.request", action: "create", scope, enterprise_id: "enterprise", kind: "image", create: { service_cname: "web", image: "nginx:1.27" }, configure: [], ...extra });
function adapters() {
 const writes=[]; let state=null; const rows=[];
 return { writes, rows, validate:async()=>{}, read:async(name,args)=>name==="rainbond_query_components"?{items:rows,total:rows.length}:name==="rainbond_get_component_build_source"?{app_id:1,service_id:args.service_id,build_source:{...rows[0],service_source:({image:"docker_image",source:"source_code",package:"package_build"})[rows[0]?.source_kind]}}:name==="rainbond_get_package_upload_status"?{uploaded_packages:["app.war"]}:{status:"running"},
 call:async(name,args)=>{ writes.push({name,args});if(name.startsWith("rainbond_create_component")){rows.push({service_id:"service",service_cname:"web",image:"nginx:1.27"});return {service_id:"service"};}return name==="rainbond_operate_app"?{event_ids:[{service_id:"service",event_id:"event"}]}:{service_id:"service",event_id:"event"}; },
 load:()=>state, save:value=>{state=JSON.parse(JSON.stringify(value));}, receipt:"a".repeat(64), binding:"b".repeat(64), now:()=>1,
 };
}
test("workflow strictly scopes its fixed plan and does not change existing recipe",()=>{
 assert.equal(prepareWorkflow(request()).steps[0].key,"create");
 for(const extra of [{action:"delete"},{scope:{...scope,app_id:0}},{rollback:true},{receipt:"../../auth"},{kind:"template"},{create:{service_cname:"web",image:"nginx",app_id:2}}])assert.throws(()=>prepareWorkflow(request(extra)));
});
test("creation configures before exactly one deployment and never claims delivery",async()=>{
 const a=adapters();const result=await executeWorkflow(request(),a);
 assert.deepEqual(a.writes.map(v=>v.name),["rainbond_create_component_from_image","rainbond_operate_app"]);
 assert.deepEqual(a.writes[1].args.service_ids,["service"]);assert.equal(a.writes[0].args.is_deploy,false);
 assert.equal(result.delivery_verified,false);assert.equal(result.service_id,"service");assert.equal(result.event_id,"event");
});
test("unknown creation survives resume without recreating",async()=>{
 const a=adapters();a.call=async()=>{a.writes.push(1);throw Object.assign(new Error("response lost"),{exitCode:4});};
 const first=await executeWorkflow(request(),a);assert.equal(first.status,"unknown");
 const second=await executeWorkflow(request({receipt:a.receipt}),a);assert.equal(second.status,"unknown");assert.equal(a.writes.length,1);
});
test("source image and package updates keep verified service identity",async()=>{
 for(const [kind,changes,expected] of [["image",{image:"nginx:1.28"},["rainbond_change_component_image","rainbond_build_component"]],["source",{git_url:"https://example.invalid/repo",code_version:"feature/exact"},["rainbond_update_component_build_source","rainbond_build_component"]],["package",{event_id:"upload"},["rainbond_replace_component_package"]]]){
  const a=adapters();a.rows.push({service_id:"service",service_cname:"web",source_kind:kind,image:"nginx:1.27",code_version:"main"});
  const input=request({action:"update",kind,service_id:"service",changes});delete input.create;delete input.configure;
  const out=await executeWorkflow(input,a);assert.deepEqual(a.writes.map(v=>v.name),expected);assert(a.writes.every(v=>v.args.service_id==="service"));assert.equal(out.delivery_verified,false);
 }
});
test("cancellation between known writes retains created identity and resumes remaining steps only",async()=>{
 const a=adapters();const c=new AbortController();a.signal=c.signal;
 const original=a.call;a.call=async(...args)=>{const result=await original(...args);c.abort();return result;};
 const first=await executeWorkflow(request(),a);assert.equal(first.status,"partial");assert.equal(first.service_id,"service");
 a.signal=undefined;a.call=original;
 const result=await executeWorkflow(request({receipt:a.receipt}),a);assert.equal(a.writes.length,2);assert.equal(result.service_id,"service");
});
test("completed receipt stays complete without re-observing or writing",async()=>{
 const a=adapters();a.observe=async()=>({completed:true,verification_scope:"operation_state_only",receipt:"c".repeat(64),observed_at:"2026-12-03T00:00:00Z"});
 const first=await executeWorkflow(request({observe:true}),a);assert.equal(first.operation_finished,true);
 a.observe=async()=>{throw Error("must not re-observe historical completion");};
 const second=await executeWorkflow(request({observe:true,receipt:a.receipt}),a);assert.equal(second.operation_finished,true);assert.equal(a.writes.length,2);assert.equal(second.delivery_verified,false);
});
test("corrupt receipt statuses cannot fabricate completed steps",async()=>{
 const a=adapters();await executeWorkflow(request(),a);const state=a.load();state.steps[0].status="invented";a.save(state);
 await assert.rejects(executeWorkflow(request({receipt:a.receipt}),a),/checkpoint/);
});
test("package prior upload is checked locally and forwarded for server-side concurrency protection",async()=>{
 const a=adapters();a.rows.push({service_id:"service",source_kind:"package",package_event_id:"prior"});
 const input=request({action:"update",kind:"package",service_id:"service",changes:{event_id:"upload",expected_current_event_id:"prior"}});delete input.create;delete input.configure;
 await executeWorkflow(input,a);assert.equal(a.writes[0].args.expected_current_event_id,"prior");
 const b=adapters();b.rows.push({service_id:"service",source_kind:"package",package_event_id:"external"});await assert.rejects(executeWorkflow(input,b),/package source/);assert.equal(b.writes.length,0);
});
test("resuming configured component checks desired config before deployment",async()=>{
 const a=adapters();const c=new AbortController();a.signal=c.signal;const original=a.call;
 a.call=async(name,args)=>{const result=await original(name,args);if(name==="rainbond_manage_component_ports")c.abort();return result;};
 const input=request({configure:[{key:"port",tool:"rainbond_manage_component_ports",arguments:{operation:"add",port:8080,protocol:"http"}}]});
 const first=await executeWorkflow(input,a);assert.equal(first.status,"partial");a.signal=undefined;a.call=original;
 const out=await executeWorkflow({...input,receipt:a.receipt},a);assert.equal(out.status,"partial");assert.equal(out.blocker.code,"E_POSTCONDITION_UNVERIFIED");assert.equal(a.writes.length,2);
});
test("updates fail closed for unknown or incompatible source kind",async()=>{
 for(const source_kind of [undefined,"package"]){const a=adapters();a.rows.push({service_id:"service",source_kind});const input=request({action:"update",kind:"image",service_id:"service",changes:{image:"nginx:2"}});delete input.create;delete input.configure;await assert.rejects(executeWorkflow(input,a),/source kind/);assert.equal(a.writes.length,0);}
});
test("build_info cannot undo the confirmed source or switch delivery kind",()=>{
 for(const build_info of [{repo_url:"https://unexpected.invalid"},{branch:"different"},{image:"other"},{password:"hidden"}])assert.throws(()=>prepareWorkflow(request({build_info})),/override/);
});
test("source build overrides require both exact repo and branch",()=>{
 const input=request({kind:"source",create:{service_cname:"web",git_url:"https://example.invalid/repo",code_from:"git",code_version:"feature/exact"}});
 assert.throws(()=>prepareWorkflow({...input,build_info:{repo_url:input.create.git_url}}),/both exact/);
 assert.throws(()=>prepareWorkflow({...input,build_info:{branch:input.create.code_version}}),/both exact/);
 assert.throws(()=>prepareWorkflow({...input,build_info:{build_env_dict:{A:"b"}}}),/unsupported/);
 const plan=prepareWorkflow({...input,build_info:{repo_url:input.create.git_url,branch:input.create.code_version}});assert.equal(plan.steps.at(-1).arguments.build_info.branch,"feature/exact");
});
test("workflow telemetry records only a real terminal operation outcome",async()=>{
 const {executeWithUsageTelemetry}=require("../bin/rainskills-tools.js");const recorded=[];
 const telemetry={flushPending:async()=>{},recordFirstUse:value=>{recorded.push(value);return {delivery:Promise.resolve()};},recordActiveDaily:()=>({delivery:Promise.resolve()})};
 for(const output of [{requires_confirmation:true},{status:"accepted"},{status:"pending"},{status:"reconciled"},{status:"unknown"},{status:"partial"},{status:"succeeded",operation_finished:false},{status:"succeeded",operation_finished:true,delivery_verified:false}])await executeWithUsageTelemetry({command:"workflow"},{},{telemetryFactory:()=>telemetry,executeFn:async()=>output});
 assert.deepEqual(recorded,["failed","failed","success"]);
});
test("approval fingerprints ignore volatile cluster metadata but bind actual source changes",async()=>{
 const a=adapters();a.rows.push({service_id:"service",source_kind:"image",image:"nginx:1",arch_options:["amd64","arm64"],status:"starting",update_time:"first"});
 const input=request({action:"update",kind:"image",service_id:"service",changes:{image:"nginx:2"}});delete input.create;delete input.configure;
 const first=await preflightWorkflow(input,a);a.rows[0].arch_options.reverse();a.rows[0].status="running";a.rows[0].update_time="later";
 const second=await preflightWorkflow(input,a);assert.equal(first.before_fingerprint,second.before_fingerprint);
 a.rows[0].image="nginx:external";const third=await preflightWorkflow(input,a);assert.notEqual(first.before_fingerprint,third.before_fingerprint);
});
test("same package event is a verified preflight no-op without journal or writes",async()=>{
 const a=adapters();a.rows.push({service_id:"service",source_kind:"package",package_event_id:"upload"});
 const input=request({action:"update",kind:"package",service_id:"service",changes:{event_id:"upload"}});delete input.create;delete input.configure;
 const out=await executeWorkflow(input,a);assert.equal(out.status,"unchanged");assert.equal(out.event_id,null);assert.equal(out.receipt,null);assert.equal(out.delivery_verified,false);assert.equal(out.operation_finished,false);assert.equal(a.load(),null);assert.equal(a.writes.length,0);
});
test("concurrent same-event replacement response requires fresh postcondition before releasing fence",async()=>{
 const a=adapters();a.rows.push({service_id:"service",source_kind:"package",package_event_id:"prior"});
 const input=request({action:"update",kind:"package",service_id:"service",changes:{event_id:"upload"}});delete input.create;delete input.configure;
 a.call=async(name,args)=>{a.writes.push({name,args});a.rows[0].package_event_id="upload";return {service_id:"service",upload_event_id:"upload",previous_upload_event_id:"upload",replaced:false,build_triggered:false,event_id:null,next_action:"rainbond_build_component"};};
 const out=await executeWorkflow(input,a);assert.equal(out.status,"unchanged");assert.equal(out.operation_finished,false);assert.equal(out.event_id,null);assert.equal(a.load().phase,"reconciled");assert.equal(a.writes.length,1);
});
test("unverified concurrent package no-op keeps the outcome fenced as unknown",async()=>{
 const a=adapters();a.rows.push({service_id:"service",source_kind:"package",package_event_id:"prior"});
 const input=request({action:"update",kind:"package",service_id:"service",changes:{event_id:"upload"}});delete input.create;delete input.configure;
 a.call=async()=>({service_id:"service",upload_event_id:"upload",previous_upload_event_id:"upload",replaced:false,build_triggered:false,event_id:null});
 const out=await executeWorkflow(input,a);assert.equal(out.status,"unknown");assert.equal(a.load().phase,"blocked");assert.equal(out.delivery_verified,false);assert.equal(out.event_id,null);
});
