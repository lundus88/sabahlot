/** Synthetic Chromium UI acceptance test for the authenticated preview handoff.
 * Local server only; no provider credentials, Cloudflare or real Android. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
const output=resolve(process.argv[2]??"");
if(!process.argv[2])throw Error("Pass Cloudflare static artifact directory");
const origin="http://127.0.0.1:3101",debugUrl="http://127.0.0.1:9224";
const owner="cf:"+"A".repeat(43),scope="S".repeat(43);
const coordinates=[{lat:5,lng:116},{lat:5.1,lng:116},{lat:5.1,lng:116.1}];
const lot={id:"synthetic-local-lot",lot_name:"QA local GIS lot",coordinates,owner_name:"LOCAL_ONLY_SYNTHETIC_OWNER",lot_number:"LOCAL_ONLY_TITLE",notes:"LOCAL_ONLY_NOTE",sync_status:"local_only"};
let firstBody,record,postCount=0;
const records=[];
const json=(res,status,value)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(value))};
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".json":"application/json",".png":"image/png",".svg":"image/svg+xml",".woff2":"font/woff2",".webmanifest":"application/manifest+json",".txt":"text/plain",".ico":"image/x-icon"};
const server=createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,origin);
  if(url.pathname==="/api/v1/session"){json(res,200,{user:{id:owner},scope,turnstileSiteKey:"synthetic-not-real"});return}
  if(url.pathname==="/api/v1/lots"){
   assert.equal(req.headers["x-sabahlot-session-scope"],scope);
   if(req.method==="GET"){json(res,200,{records});return}
   assert.equal(req.method,"POST");postCount++;
   let raw="";for await(const chunk of req)raw+=chunk;
   const body=JSON.parse(raw);
   assert.deepEqual(Object.keys(body).sort(),["geometry","id","mutationId"]);
   assert.deepEqual(body.geometry,{label:"Lot ujian",coordinates});
   assert.ok(!raw.includes("LOCAL_ONLY"));
   if(!firstBody){firstBody=body;record={id:body.id,mutation_id:body.mutationId,revision:1,payload:JSON.stringify(body.geometry),deleted_at:null,updated_at:new Date().toISOString()};records.push(record);json(res,503,{error:"simulated_lost_ack"});return}
   assert.deepEqual(body,firstBody);json(res,200,{status:"unchanged",record});return;
  }
  if(url.pathname.startsWith("/api/")){json(res,404,{error:"not_found"});return}
  let path=resolve(output,"."+decodeURIComponent(url.pathname));if(path!==output&&!path.startsWith(output+sep))throw Error("invalid path");
  if((await stat(path)).isDirectory())path=resolve(path,"index.html");
  res.writeHead(200,{"Content-Type":mime[extname(path)]??"application/octet-stream"});res.end(await readFile(path));
 }catch(e){console.error("Synthetic QA server:",e.message);if(!res.headersSent)json(res,500,{error:"qa_server_failure"});else res.end()}
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(3101,"127.0.0.1",resolve)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=setTimeout(()=>{console.error("Cloudflare browser QA timed out");process.exit(124)},60000);
let ws;
try{
 let targets;
 for(let i=0;i<80;i++){try{targets=await fetch(debugUrl+"/json/list").then(r=>r.json());if(targets.some(t=>t.type==="page"))break}catch{}await sleep(250)}
 const target=targets?.find(t=>t.type==="page");assert.ok(target,"browser target not found");
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true})});
 let index=0;const pending=new Map();
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++index;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
 ws.addEventListener("message",event=>{const message=JSON.parse(event.data);if(message.method==="Page.javascriptDialogOpening"){assert.match(message.params.message,/Sediakan geometri lot ujian/);void send("Page.handleJavaScriptDialog",{accept:true});return}if(!message.id)return;const item=pending.get(message.id);if(!item)return;pending.delete(message.id);if(message.error)item.reject(Error(message.error.message));else item.resolve(message.result)});
 const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);return result.result.value};
 const wait=async(expression,label)=>{for(let i=0;i<80;i++){if(await evaluate(expression))return;await sleep(250)}throw Error(label)};
 const handoff="document.querySelector('[aria-label=\"GIS snapshot outbox\"]')";
 const button=(label)=>`[...${handoff}.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
 await send("Page.enable");
 await send("Runtime.enable");
 await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await send("Page.bringToFront");
 await send("Page.addScriptToEvaluateOnNewDocument",{source:`if(location.origin===${JSON.stringify(origin)}&&!localStorage.getItem("qa-fixture-installed")){localStorage.setItem("sabahlot:account-local:v3:active-owner","anonymous");localStorage.setItem("sabahlot_local_lots_v1",${JSON.stringify(JSON.stringify([lot]))});localStorage.setItem("qa-fixture-installed","yes")}`});
 await send("Page.navigate",{url:origin+"/local-first/"});
 await wait("document.querySelector('#sl-local-lot')?.options.length===2","GIS selection unavailable");
 assert.equal(await evaluate("document.visibilityState"),"visible");
 assert.equal(await evaluate("!!navigator.locks"),true);
 await evaluate(`(()=>{const field=document.querySelector("#sl-local-lot");field.value="synthetic-local-lot";field.dispatchEvent(new Event("change",{bubbles:true}));return true})()`);
 await wait(`!!(${button("Sediakan giliran snapshot")})&&! (${button("Sediakan giliran snapshot")}).disabled`,"Queue button disabled");
 await evaluate(`${button("Sediakan giliran snapshot")}.click(); true`);
 await wait(`${handoff}.textContent.includes("Snapshot tertunda")`,"Durable queue did not appear");
 assert.equal(postCount,0);console.log("PASS: selected GIS snapshot queues without sending");
 await evaluate(`${button("Hantar / Cuba semula")}.click(); true`);
 await wait(`!!(${button("Hantar / Cuba semula")}) && !(${button("Hantar / Cuba semula")}).disabled && ${handoff}.textContent.includes("Cloudflare preview unavailable")`,"Lost receipt did not retain operation");
 assert.equal(postCount,1);assert.equal(records.length,1);console.log("PASS: lost receipt retains durable outbox");
 await send("Page.reload");
 await wait(`!!(${handoff})&&${handoff}.textContent.includes("Snapshot tertunda")`,"Queue lost on reload");
 await evaluate(`${button("Hantar / Cuba semula")}.click(); true`);
 await wait(`${handoff}.textContent.includes("Snapshot Cloudflare disahkan")`,"Matching receipt not acknowledged");
 assert.equal(postCount,2);assert.equal(records.length,1);
 assert.equal(await evaluate(`localStorage.getItem("sabahlot_local_lots_v1")===${JSON.stringify(JSON.stringify([lot]))}`),true);
 console.log("PASS: retry after reload reuses the same mutation; local GIS record unchanged");
 console.log("Cloudflare handoff Chromium UI: 3/3 PASS (synthetic, not physical Android)");
}finally{clearTimeout(timeout);if(ws)ws.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
