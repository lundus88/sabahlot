import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { enqueueSnapshot, projectSnapshotGeometry, readPendingSnapshot, sendPendingSnapshot, type OutboxPort, type SnapshotOperation } from "./cloudflare-geometry-outbox";
const A="cf:"+"A".repeat(43), B="cf:"+"B".repeat(43), S="S".repeat(43), T="T".repeat(43);
const data=new Map<string,string>();
const storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value)},removeItem:(key:string)=>{data.delete(key)}};
let current={user:{id:A},scope:S};let visible=true;let writes=0,reads=0,network="ok";
const received=new Map<string,SnapshotOperation>();
// Serialize concurrent tabs the way Web Locks does.
let tail:Promise<unknown>=Promise.resolve();
const port:OutboxPort={
  storage,uuid:randomUUID,active:()=>visible,
  lock:async (_name,action)=>{const next=tail.then(action);tail=next.catch(()=>{});return await next;},
  session:async()=>{reads++;if(network==="offline")throw Error("offline");return current;},
  create:async (scope,operation)=>{
    writes++;assert.equal(scope,current.scope);
    const key=current.user.id+":"+operation.id;
    const prior=received.get(key);
    if(prior)assert.deepEqual(prior,operation);
    else received.set(key,structuredClone(operation));
    if(network==="lost")throw Error("lost response");
    if(network==="conflict")throw Error("conflict");
    if(network==="hide")visible=false;
    return {status:prior?"unchanged":"saved",record:{id:network==="bad_ack"?randomUUID():operation.id,mutation_id:operation.mutationId,revision:1,payload:JSON.stringify(operation.geometry),deleted_at:null}};
  },
};
const expected={owner:A,scope:S};
const source=[{lat:5,lng:116,ownerName:"not forwarded"},{lat:5.1,lng:116},{lat:5.1,lng:116.1}];
const geometry=projectSnapshotGeometry(" Synthetic lot ",source);
let passed=0;const pass=(message:string)=>{passed++;process.stdout.write("PASS: "+message+"\n")};
async function run(){
  assert.deepEqual(geometry,{label:"Synthetic lot",coordinates:[{lat:5,lng:116},{lat:5.1,lng:116},{lat:5.1,lng:116.1}]});
  assert.equal(JSON.stringify(geometry).includes("ownerName"),false);pass("projection allows only label and coordinates");
  for(const bad of [[{lat:NaN,lng:1},...source.slice(1)],[{lat:91,lng:1},...source.slice(1)],Array(3).fill(source[0]),Array(5001).fill(source[0])])assert.throws(()=>projectSnapshotGeometry("x",bad));
  assert.throws(()=>projectSnapshotGeometry(" ",source));pass("bounds and distinct points enforced");
  await assert.rejects(enqueueSnapshot(port,expected,{...geometry,owner_id:B} as typeof geometry));assert.equal(data.size,0);pass("extra owner and sensitive fields rejected");
  const before=reads;const p=await enqueueSnapshot(port,expected,geometry);assert.equal(reads,before+1);assert.equal(writes,0);assert.deepEqual(readPendingSnapshot(storage,A),p);assert.equal(readPendingSnapshot(storage,B),null);pass("explicit durable queue scoped to account, no network mutation");
  assert.equal(JSON.stringify([...data.values()]).includes(S),false);pass("session scope is never stored");
  await assert.rejects(enqueueSnapshot(port,expected,geometry));assert.deepEqual(readPendingSnapshot(storage,A),p);pass("second enqueue cannot destroy prior operation");
  current={user:{id:B},scope:T};await assert.rejects(sendPendingSnapshot(port,expected));assert.equal(writes,0);assert.deepEqual(readPendingSnapshot(storage,A),p);pass("different account/scope cannot send pending work");
  current={user:{id:A},scope:T};await assert.rejects(sendPendingSnapshot(port,expected));assert.equal(writes,0);pass("stale session scope denied");
  current={user:{id:A},scope:S};visible=false;await assert.rejects(sendPendingSnapshot(port,expected));assert.equal(writes,0);visible=true;pass("hidden tab cannot send");
  network="offline";await assert.rejects(sendPendingSnapshot(port,expected));assert.equal(writes,0);assert.deepEqual(readPendingSnapshot(storage,A),p);pass("offline lookup preserves queue");
  network="lost";await assert.rejects(sendPendingSnapshot(port,expected));assert.equal(received.size,1);assert.deepEqual(readPendingSnapshot(storage,A),p);pass("lost server response preserves same stable mutation");
  network="ok";assert.equal(await sendPendingSnapshot(port,expected),true);assert.equal(received.size,1);assert.equal(readPendingSnapshot(storage,A),null);pass("retry is idempotent, matching receipt clears queue");
  assert.equal(await sendPendingSnapshot(port,expected),false);assert.equal(writes,2);pass("empty queue does not POST");
  const concurrent=await Promise.allSettled([enqueueSnapshot(port,expected,geometry),enqueueSnapshot(port,expected,geometry)]);assert.equal(concurrent.filter(x=>x.status==="fulfilled").length,1);pass("concurrent tabs cannot replace queued operation");
  const pending2=readPendingSnapshot(storage,A);assert.ok(pending2);
  network="bad_ack";await assert.rejects(sendPendingSnapshot(port,expected));assert.deepEqual(readPendingSnapshot(storage,A),pending2);pass("wrong acknowledgment not treated as synchronized");
  network="conflict";await assert.rejects(sendPendingSnapshot(port,expected));assert.deepEqual(readPendingSnapshot(storage,A),pending2);pass("conflict stays pending");
  network="hide";await assert.rejects(sendPendingSnapshot(port,expected));assert.deepEqual(readPendingSnapshot(storage,A),pending2);visible=true;pass("tab hidden after POST does not clear queue");
  network="ok";current={user:{id:A},scope:T};assert.equal(await sendPendingSnapshot(port,{owner:A,scope:T}),true);assert.equal(readPendingSnapshot(storage,A),null);pass("same account new verified session can retry");
  const quotaPort={...port,storage:{...storage,setItem(){throw Error("quota")}}};await assert.rejects(enqueueSnapshot(quotaPort,{owner:A,scope:T},geometry));assert.equal(data.size,0);pass("storage quota error fails closed");
  const [lockFailure]=await Promise.allSettled([enqueueSnapshot({...port,lock:async()=>{throw Error("no Web Locks")}}, {owner:A,scope:T},geometry)]);assert.equal(lockFailure.status,"rejected");assert.equal(data.size,0);pass("missing lock fails closed");
  await enqueueSnapshot(port,{owner:A,scope:T},geometry);const storedKey=[...data.keys()][0];data.set(storedKey,"corrupt");
  assert.throws(()=>readPendingSnapshot(storage,A));await assert.rejects(enqueueSnapshot(port,{owner:A,scope:T},geometry));assert.equal(data.get(storedKey),"corrupt");pass("corrupt queue is preserved, not silently replaced");
  console.log("Cloudflare geometry outbox:",passed+"/"+passed,"PASS");
}
void run().catch(e=>{console.error(e);process.exitCode=1});
