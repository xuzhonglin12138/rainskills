"use strict";
const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");
const {cliFixture}=require("./helpers/cli-fixture.js");
const scope={team_name:"dev",region_name:"local",app_id:1};
const request=(extra={})=>({schema:"rainskills.deployment-workflow.v1.request",action:"create",scope,enterprise_id:"enterprise",kind:"image",create:{service_cname:"web",image:"nginx:1.27"},...extra});
const tools=["rainbond_get_component_build_source","rainbond_query_components","rainbond_create_component_from_image","rainbond_create_component_from_source","rainbond_create_component_from_package","rainbond_operate_app","rainbond_build_component","rainbond_change_component_image","rainbond_update_component_build_source","rainbond_replace_component_package","rainbond_get_package_upload_status","rainbond_wait_for_build_completion"].map(name=>({name,inputSchema:{type:"object"}}));
test("public workflow confirms one plan, waits for same event, then hands off delivery",async t=>{
 const rows=[];const writes=[];
 const f=await cliFixture(t,({name,arguments:args})=>{
  if(name==="rainbond_query_components")return {structuredContent:{items:rows,total:rows.length}};
  if(name==="rainbond_wait_for_build_completion")return {structuredContent:{status:"success"}};
  writes.push({name,args});
  if(name==="rainbond_create_component_from_image"){rows.push({service_id:"service",service_cname:"web",image:"nginx:1.27"});return {structuredContent:{service_id:"service"}};}
  return {structuredContent:name==="rainbond_operate_app"?{event_ids:[{service_id:"service",event_id:"event"}]}:{service_id:"service",event_id:"event"}};
 },tools);
 const input=request({observe:true});
 const prep=await f.run(["workflow","--input","-"],input);assert.equal(prep.code,0,prep.stderr);assert(prep.value.confirmation_id);assert.equal(writes.length,0);
 const out=await f.run(["workflow","--input","-","--confirm",prep.value.confirmation_id],input);assert.equal(out.code,0,out.stderr);
 assert.equal(out.value.status,"succeeded");assert.equal(out.value.delivery_verified,false);assert.equal(out.value.next_action,"delivery_verifier");assert.equal(writes.length,2);
 const state=fs.readFileSync(path.join(f.home,".rainbond/workflows",fs.readdirSync(path.join(f.home,".rainbond/workflows")).find(n=>n.endsWith(".json"))),"utf8");
 assert(!state.includes("nginx"));assert(!state.includes("test-jwt"));
});
test("changed prestate invalidates update approval before any write",async t=>{
 let image="nginx:1";let writes=0;
 const f=await cliFixture(t,({name})=>{if(name==="rainbond_query_components")return {structuredContent:{items:[{service_id:"service",service_source:"docker_image",image}],total:1}};if(name==="rainbond_get_component_build_source")return {structuredContent:{service_id:"service",app_id:1,build_source:{service_source:"docker_image",image}}};writes++;return {structuredContent:{service_id:"service"}};},tools);
 const input={schema:"rainskills.deployment-workflow.v1.request",action:"update",scope,enterprise_id:"enterprise",kind:"image",service_id:"service",changes:{image:"nginx:2"}};
 const prep=await f.run(["workflow","--input","-"],input);assert.equal(prep.code,0,prep.stderr);image="nginx:external";
 const out=await f.run(["workflow","--input","-","--confirm",prep.value.confirmation_id],input);assert.notEqual(out.code,0);assert.equal(writes,0);
});
test("unknown create cannot be bypassed with a fresh workflow or raw mutation",async t=>{
 let writes=0;
 const f=await cliFixture(t,({name},res)=>{if(name==="rainbond_query_components")return {structuredContent:{items:[],total:0}};writes++;res.destroy();},tools);
 const input=request();const prep=await f.run(["workflow","--input","-"],input);assert.equal(prep.code,0,prep.stderr);
 const first=await f.run(["workflow","--input","-","--confirm",prep.value.confirmation_id],input);assert.equal(first.code,0,first.stderr);assert.equal(first.value.status,"unknown");
 const again=await f.run(["workflow","--input","-"],input);assert.notEqual(again.code,0);
 const raw=await f.run(["call","rainbond_create_component_from_image","--input","-"],{...scope,service_cname:"renamed",image:"nginx"});assert.notEqual(raw.code,0);assert.equal(writes,1);
 const resume=await f.run(["workflow","--input","-"],{...input,receipt:first.value.receipt});assert.equal(resume.code,0,resume.stderr);assert.equal(resume.value.status,"unknown");assert.equal(writes,1);
});
test("terminal failure requires fresh confirmed reconciliation before corrective update",async t=>{
 const rows=[];let writes=0;
 const f=await cliFixture(t,({name,arguments:args})=>{
  if(name==="rainbond_query_components")return {structuredContent:{items:rows,total:rows.length}};
  if(name==="rainbond_get_component_build_source")return {structuredContent:{service_id:"service",app_id:1,build_source:{service_source:"docker_image",image:"nginx:1.27"}}};
  if(name==="rainbond_get_component_events")return {structuredContent:{events:[{event_id:"event",status:"failed"}]}};
  writes++;if(name==="rainbond_create_component_from_image"){rows.push({service_id:"service",service_cname:"web",source_kind:"image",image:"nginx:1.27"});return {structuredContent:{service_id:"service"}};}return {structuredContent:name==="rainbond_operate_app"?{event_ids:[{service_id:"service",event_id:"event"}]}:{service_id:"service",event_id:"event"}};
 },[...tools,{name:"rainbond_get_component_events",inputSchema:{type:"object"}}]);
 const input=request();const prepared=await f.run(["workflow","--input","-"],input);const first=await f.run(["workflow","--input","-","--confirm",prepared.value.confirmation_id],input);assert.equal(first.value.status,"accepted");
 const reconcile={schema:input.schema,action:"reconcile",scope,enterprise_id:input.enterprise_id,receipt:first.value.receipt};
 const plan=await f.run(["workflow","--input","-"],reconcile);assert(plan.value.requires_confirmation);
 const release=await f.run(["workflow","--input","-","--confirm",plan.value.confirmation_id],reconcile);assert.equal(release.value.status,"reconciled");assert.equal(writes,2);
 const update={schema:input.schema,action:"update",scope,enterprise_id:input.enterprise_id,kind:"image",service_id:"service",changes:{image:"nginx:fixed"}};
 const next=await f.run(["workflow","--input","-"],update);assert(next.value.requires_confirmation);assert.equal(writes,2);
});
test("unproven write cannot be cleared by reconciliation",async t=>{
 const f=await cliFixture(t,({name},res)=>name==="rainbond_query_components"?{structuredContent:{items:[],total:0}}:res.destroy(),tools);
 const input=request();const prepared=await f.run(["workflow","--input","-"],input);const first=await f.run(["workflow","--input","-","--confirm",prepared.value.confirmation_id],input);
 const out=await f.run(["workflow","--input","-"],{schema:input.schema,action:"reconcile",scope,enterprise_id:input.enterprise_id,receipt:first.value.receipt});assert.equal(out.value.status,"unknown");assert(!out.value.confirmation_id);
});
for(const refusal of [403,429])test(`HTTP ${refusal} write rejection retains stop and requires confirmed local reconciliation`,async t=>{
 let writes=0;
 const f=await cliFixture(t,({name},res)=>{if(name==="rainbond_query_components")return {structuredContent:{items:[],total:0}};writes++;res.writeHead(refusal);res.end("refused");},tools);
 const input=request();const p=await f.run(["workflow","--input","-"],input);const first=await f.run(["workflow","--input","-","--confirm",p.value.confirmation_id],input);
 assert.equal(first.value.status,"partial");assert.equal(first.value.blocker.code,refusal===403?"E_FORBIDDEN":"E_RATE_LIMIT");
 const r={schema:input.schema,action:"reconcile",scope,enterprise_id:input.enterprise_id,receipt:first.value.receipt};
 const pre=await f.run(["workflow","--input","-"],r);assert.equal(pre.value.resolution,"request_rejected");assert(pre.value.confirmation_id);assert.equal(writes,1);
 const out=await f.run(["workflow","--input","-","--confirm",pre.value.confirmation_id],r);assert.equal(out.value.status,"reconciled");assert.equal(writes,1);
});
for(const [kind,service_source,changes,expected] of [
 ["source","source_code",{git_url:"https://example.invalid/repo",code_version:"feature/exact"},["rainbond_update_component_build_source","rainbond_build_component"]],
 ["image","docker_image",{image:"nginx:fixed"},["rainbond_change_component_image","rainbond_build_component"]],
 ["package","package_build",{event_id:"upload",expected_current_event_id:"prior"},["rainbond_replace_component_package"]],
])test(`public ${kind} update matches real Console source metadata and required fields`,async t=>{
 const writes=[];const source={service_source,git_url:"https://example.invalid/repo",code_version:"main",image:"nginx:1",package_event_id:"prior"};
 const realTools=tools.map(tool=>({...tool,inputSchema:{type:"object",required:tool.name==="rainbond_update_component_build_source"?["team_name","region_name","app_id","service_id","service_source"]:tool.name==="rainbond_change_component_image"?["team_name","region_name","app_id","service_id","image"]:tool.name==="rainbond_replace_component_package"?["team_name","region_name","app_id","service_id","event_id"]:[]}}));
 const f=await cliFixture(t,({name,arguments:args})=>{
  if(name==="rainbond_query_components")return {structuredContent:{items:[{service_id:"service",service_cname:"web",service_source,service_region:"local",app_id:1,team_name:"dev"}],total:1}};
  if(name==="rainbond_get_component_build_source")return {structuredContent:{service_id:"service",app_id:1,build_source:source}};
  if(name==="rainbond_get_package_upload_status")return {structuredContent:{uploaded_packages:["app.war"]}};
  writes.push({name,args});return {structuredContent:{service_id:"service",event_id:"build-event"}};
 },realTools);
 const input={schema:"rainskills.deployment-workflow.v1.request",action:"update",scope,enterprise_id:"enterprise",kind,service_id:"service",changes};
 const prep=await f.run(["workflow","--input","-"],input);assert.equal(prep.code,0,prep.stderr);
 const out=await f.run(["workflow","--input","-","--confirm",prep.value.confirmation_id],input);assert.equal(out.code,0,out.stderr);assert.deepEqual(writes.map(w=>w.name),expected);assert(writes.every(w=>w.args.service_id==="service"));
 if(kind==="source")assert.equal(writes[0].args.service_source,"source_code");if(kind==="package")assert.equal(writes[0].args.expected_current_event_id,"prior");
});
for (const [label, response, event] of [
 ["exact Console event array",{event_ids:[{service_id:"service",service_alias:"web-id",event_id:"final-event"}]},"final-event"],
 ["unrelated entries do not replace exact service",{event_ids:[{service_id:"other",event_id:"other-event"},{service_id:"service",event_id:"final-event"}]},"final-event"],
 ["missing final event after create event",{event_ids:[]},null],
 ["mismatched service event",{event_ids:[{service_id:"other",event_id:"other-event"}]},null],
 ["ambiguous service events",{event_ids:[{service_id:"service",event_id:"event-a"},{service_id:"service",event_id:"event-b"}]},null],
]) test(`image first deployment uses only final-stage evidence: ${label}`,async t=>{
 const rows=[];const observed=[];
 const f=await cliFixture(t,({name,arguments:args})=>{
  if(name==="rainbond_query_components")return {structuredContent:{items:rows,total:rows.length}};
  if(name==="rainbond_create_component_from_image"){rows.push({service_id:"service",service_cname:"web",service_source:"docker_image"});return {structuredContent:{service_id:"service",event_id:"old-create-event"}};}
  if(name==="rainbond_wait_for_build_completion"){observed.push(args.event_id);return {structuredContent:{status:"success"}};}
  return {structuredContent:response};
 },tools);
 const input=request({observe:true});const pre=await f.run(["workflow","--input","-"],input);const out=await f.run(["workflow","--input","-","--confirm",pre.value.confirmation_id],input);
 assert.equal(out.code,0,out.stderr);assert.equal(out.value.event_id,event);assert.equal(out.value.delivery_verified,false);
 if(event){assert.equal(out.value.operation_finished,true);assert.deepEqual(observed,[event]);}else{assert.equal(out.value.status,"unknown");assert.equal(out.value.operation_finished,false);assert.deepEqual(observed,[]);}
});
for(const scoped of [true,false])test(`confirmed legacy mutation cannot race workflow preflight (${scoped?"app":"unscoped"})`,async t=>{
 let entered,release;const waiting=new Promise(r=>entered=r);const gate=new Promise(r=>release=r);let writes=0;
 const f=await cliFixture(t,async({name})=>{
  if(name==="rainbond_query_components"){entered();await gate;return {structuredContent:{items:[],total:0}};}
  writes++;return {structuredContent:{service_id:"service",event_id:"event"}};
 },tools);
 const args=scoped?{...scope,service_id:"service"}:{service_id:"service"};
 const raw=await f.run(["call","rainbond_build_component","--input","-"],args);assert(raw.value.confirmation_id);
 const prepare=f.run(["workflow","--input","-"],request());await waiting;
 try{const out=await f.run(["call","rainbond_build_component","--input","-","--confirm",raw.value.confirmation_id],args);assert.notEqual(out.code,0);assert.equal(writes,0);}finally{release();await prepare;}
});
for(const concurrent of [false,true])test(`public package no-op leaves no active fence (${concurrent?"after approved dispatch":"before approval"})`,async t=>{
 let current=concurrent?"prior":"upload";let writes=0;
 const f=await cliFixture(t,({name})=>{
  if(name==="rainbond_query_components")return {structuredContent:{items:[{service_id:"service",service_cname:"web",service_source:"package_build",app_id:1}],total:1}};
  if(name==="rainbond_get_component_build_source")return {structuredContent:{service_id:"service",app_id:1,build_source:{service_source:"package_build",package_event_id:current}}};
  if(name==="rainbond_get_package_upload_status")return {structuredContent:{uploaded_packages:["app.war"]}};
  writes++;current="upload";return {structuredContent:{service_id:"service",app_id:1,upload_event_id:"upload",previous_upload_event_id:"upload",replaced:false,build_triggered:false,event_id:null,next_action:"rainbond_build_component"}};
 },tools);
 const input={schema:"rainskills.deployment-workflow.v1.request",action:"update",scope,enterprise_id:"enterprise",kind:"package",service_id:"service",changes:{event_id:"upload"}};
 const prep=await f.run(["workflow","--input","-"],input);const out=concurrent?await f.run(["workflow","--input","-","--confirm",prep.value.confirmation_id],input):prep;
 assert.equal(out.code,0,out.stderr);assert.equal(out.value.status,"unchanged");assert.equal(out.value.delivery_verified,false);assert.equal(out.value.operation_finished,false);assert.equal(out.value.event_id,null);assert.equal(writes,concurrent?1:0);
 const next=await f.run(["workflow","--input","-"],{...input,changes:{event_id:"new-upload"}});assert.equal(next.code,0,next.stderr);assert(next.value.confirmation_id);assert.equal(writes,concurrent?1:0);
});
