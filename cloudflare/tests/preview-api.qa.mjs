import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
const tmp=mkdtempSync(join(tmpdir(),"sabahlot-preview-qa-"));
const db=new DatabaseSync(":memory:");
try {
  execFileSync(process.execPath,["node_modules/typescript/bin/tsc","cloudflare/src/preview-api.ts","--outDir",tmp,"--target","ES2022","--module","commonjs","--moduleResolution","node","--strict","--skipLibCheck"],{stdio:"inherit"});
  const require=createRequire(import.meta.url);
  const {handlePreviewApi}=require(join(tmp,"preview-api.js"));
  const {ownerFromSubject,verifyGoogleIdToken,hashValue}=require(join(tmp,"preview-auth.js"));
  for(const migration of ["0001_lot_snapshots.sql","0002_preview_auth.sql"])db.exec(readFileSync(new URL("../migrations/"+migration,import.meta.url),"utf8"));
  const adapter={prepare(sql){const statement=db.prepare(sql);return {bind(...values){return {async first(){return statement.get(...values)??null},async all(){return {results:statement.all(...values)}}}}}}};
  const origin="https://sabahlot-isolated-qa.pages.dev";
  const A=await ownerFromSubject("synthetic-account-A"), B=await ownerFromSubject("synthetic-account-B");
  const env={DB:adapter,SABAHLOT_PREVIEW_ENABLED:"isolated",SABAHLOT_PREVIEW_ORIGIN:origin,GOOGLE_CLIENT_ID:"qa-only-client",GOOGLE_CLIENT_SECRET:"qa-only-secret",PREVIEW_ALLOWED_OWNER_IDS:A+","+B,TURNSTILE_SITE_KEY:"qa-only-site",TURNSTILE_SECRET_KEY:"qa-only-challenge"};
  const key=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
  const jwk={...await crypto.subtle.exportKey("jwk",key.publicKey),kid:"qa-key",alg:"RS256",use:"sig"};
  const encode=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const now=()=>Math.floor(Date.now()/1000);
  const claims=nonce=>({iss:"https://accounts.google.com",aud:env.GOOGLE_CLIENT_ID,nonce,sub:"synthetic-account-A",iat:now(),exp:now()+3600});
  async function signed(payload,header={alg:"RS256",kid:"qa-key",typ:"JWT"}){const part=encode(header)+"."+encode(payload);return part+"."+Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key.privateKey,new TextEncoder().encode(part))).toString("base64url")}
  let challenge=true, nextJwt="", exchanges=0;
  const mock=async(url,init)=>{
    if(url==="https://challenges.cloudflare.com/turnstile/v0/siteverify")return Response.json({success:challenge,hostname:new URL(origin).hostname,action:"sabahlot_preview_login"});
    if(url==="https://oauth2.googleapis.com/token"){assert.equal(init.body.get("grant_type"),"authorization_code");assert.equal(init.body.get("code_verifier").length,43);exchanges++;return Response.json({id_token:nextJwt});}
    if(url==="https://www.googleapis.com/oauth2/v3/certs")return Response.json({keys:[jwk]});
    throw Error("unexpected network access");
  };
  function request(path,{method="GET",cookie="",scope="",body,headers={},config=env,site=origin,transport=mock}={}){
    const h=new Headers({"Origin":origin,...headers});if(cookie)h.set("Cookie",cookie);if(scope)h.set("X-Sabahlot-Session-Scope",scope);if(body!==undefined&&!h.has("Content-Type"))h.set("Content-Type","application/json");
    return handlePreviewApi(new Request(site+path,{method,headers:h,body:body===undefined?undefined:typeof body==="string"?body:JSON.stringify(body)}),config,transport);
  }
  let passed=0;function pass(label){passed++;console.log("PASS:",label)}
  const sessionPath="/api/v1/session",startPath="/api/v1/auth/start",lotsPath="/api/v1/lots";
  assert.equal((await request(sessionPath,{config:{...env,SABAHLOT_PREVIEW_ENABLED:""}})).status,503);
  assert.equal((await request(sessionPath,{config:{...env,PREVIEW_ALLOWED_OWNER_IDS:""}})).status,503);
  assert.equal((await request(sessionPath,{site:"https://sabahlot.com",config:{...env,SABAHLOT_PREVIEW_ORIGIN:"https://sabahlot.com"}})).status,503);pass("disabled by default, allowlist and isolated Pages origin required");
  const anon=await request(sessionPath);assert.equal((await anon.json()).user,null);assert.equal(anon.headers.get("Cache-Control"),"no-store, private");assert.equal(anon.headers.get("Access-Control-Allow-Origin"),null);pass("anonymous session no cache/CORS");
  assert.equal((await request(lotsPath)).status,401);pass("lot API rejects anonymous");
  assert.equal((await request(startPath,{method:"POST",body:{turnstileToken:"qa"},headers:{Origin:"https://evil.example"}})).status,403);
  assert.equal((await request(startPath,{method:"POST",body:{turnstileToken:"qa"},headers:{"Sec-Fetch-Site":"cross-site"}})).status,403);pass("origin and fetch-site CSRF protection");
  challenge=false;assert.equal((await request(startPath,{method:"POST",body:{turnstileToken:"qa"}})).status,403);assert.equal(db.prepare("SELECT COUNT(*) n FROM preview_oauth_attempts").get().n,0);challenge=true;pass("invalid challenge never writes an OAuth attempt");
  async function begin(){const r=await request(startPath,{method:"POST",body:{turnstileToken:"qa"}});assert.equal(r.status,200);const auth=new URL((await r.json()).authorizationUrl);assert.equal(auth.origin,"https://accounts.google.com");assert.equal(auth.searchParams.get("code_challenge_method"),"S256");const setCookie=r.headers.getSetCookie()[0];assert.match(setCookie,/Secure; HttpOnly; SameSite=Lax/);return {state:auth.searchParams.get("state"),nonce:auth.searchParams.get("nonce"),cookie:setCookie.split(";")[0]}}
  const a=await begin();assert.equal(db.prepare("SELECT state_hash FROM preview_oauth_attempts").get().state_hash,await hashValue(a.state));pass("PKCE, state hash and secure handshake cookie");
  const callback=x=>"/api/v1/auth/callback?code=synthetic&state="+x.state;
  const before=exchanges;const wrong=await request(callback(a),{cookie:"__Host-sl-oauth="+"A".repeat(43)});assert.match(wrong.headers.get("Location"),/auth=unavailable/);assert.equal(exchanges,before);pass("wrong browser cannot consume attempt");
  for(const [name,override,header] of [["wrong issuer",{iss:"https://evil.example"}],["wrong audience",{aud:"other-client"}],["wrong nonce",{nonce:"other"}],["expired",{exp:now()-1}],["future issuance",{iat:now()+500}],["wrong authorized party",{azp:"other-client"}],["unsigned algorithm",{}, {alg:"none",kid:"qa-key"}],["unknown signer",{}, {alg:"RS256",kid:"wrong"}]]){
    await assert.rejects(verifyGoogleIdToken(await signed({...claims(a.nonce),...override},header),env.GOOGLE_CLIENT_ID,a.nonce,[jwk]));pass("reject "+name);
  }
  const valid=await signed(claims(a.nonce));const pieces=valid.split(".");pieces[2]=(pieces[2][0]==="A"?"B":"A")+pieces[2].slice(1);await assert.rejects(verifyGoogleIdToken(pieces.join("."),env.GOOGLE_CLIENT_ID,a.nonce,[jwk]));pass("reject forged signature");
  nextJwt=valid;const logged=await request(callback(a),{cookie:a.cookie});assert.equal(logged.status,303);assert.equal(logged.headers.get("Location"),origin+"/local-first/");const sessionCookie=logged.headers.getSetCookie().find(v=>v.startsWith("__Host-sl-preview="));assert.match(sessionCookie,/Secure; HttpOnly; SameSite=Lax/);const cookieA=sessionCookie.split(";")[0];assert.equal(db.prepare("SELECT token_hash FROM preview_sessions").get().token_hash,await hashValue(cookieA.split("=")[1]));pass("signed OIDC creates hashed revocable secure session");
  const replay=await request(callback(a),{cookie:a.cookie});assert.match(replay.headers.get("Location"),/auth=unavailable/);pass("state replay rejected");
  const denied=await begin();nextJwt=await signed({...claims(denied.nonce),sub:"unlisted-account"});assert.match((await request(callback(denied),{cookie:denied.cookie})).headers.get("Location"),/auth=unavailable/);pass("non-allowlisted subject denied");
  const expired=await begin();db.prepare("UPDATE preview_oauth_attempts SET expires_at=?").run(now()-1);assert.match((await request(callback(expired),{cookie:expired.cookie})).headers.get("Location"),/auth=unavailable/);pass("expired handshake denied");
  const b=await begin();nextJwt=await signed({...claims(b.nonce),sub:"synthetic-account-B"});const loggedB=await request(callback(b),{cookie:b.cookie});const cookieB=loggedB.headers.getSetCookie().find(v=>v.startsWith("__Host-sl-preview=")).split(";")[0];
  const profileA=await (await request(sessionPath,{cookie:cookieA})).json(), profileB=await (await request(sessionPath,{cookie:cookieB})).json();
  assert.equal(profileA.user.id,A);assert.equal(profileB.user.id,B);assert.notEqual(profileA.scope,profileB.scope);assert.notEqual(profileA.scope,cookieA.split("=")[1]);pass("session identity verified and non-auth scope distinct");
  const authA={cookie:cookieA,scope:profileA.scope},authB={cookie:cookieB,scope:profileB.scope};
  assert.equal((await request(lotsPath,{...authB,scope:profileA.scope})).status,409);assert.equal((await request(lotsPath,{cookie:cookieA})).status,409);pass("stale account tab scope blocked");
  const id=randomUUID(), mutationId=randomUUID(), geometry={label:"QA geometry",coordinates:[{lat:5,lng:116},{lat:5.1,lng:116},{lat:5.1,lng:116.1}]};
  const create={id,mutationId,geometry};
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:{...create,owner_id:B}})).status,400);
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:{...create,geometry:{...geometry,documents:[]}}})).status,400);pass("owner and sensitive payload injection denied");
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:{...create,geometry:{...geometry,coordinates:Array(3).fill({lat:5,lng:116})}}})).status,400);pass("invalid geometry rejected");
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:"a".repeat(185001)})).status,413);pass("stream body size capped");
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:create,headers:{"Content-Type":"text/plain"}})).status,415);pass("JSON content type required");
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:create})).status,201);
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:create})).status,200);pass("create and stable idempotent retry");
  assert.equal((await request(lotsPath+"/"+id,authB)).status,404);assert.deepEqual((await (await request(lotsPath,authB)).json()).records,[]);assert.equal((await request(lotsPath+"/"+id,{...authB,method:"DELETE",body:{expectedRevision:1,mutationId:randomUUID()}})).status,404);pass("cross-account list, read and delete isolated");
  assert.equal((await request(lotsPath+"/"+id,{...authB,method:"PUT",body:{expectedRevision:1,mutationId:randomUUID(),geometry}})).status,404);pass("cross-account update isolated");
  const edit={expectedRevision:1,mutationId:randomUUID(),geometry:{...geometry,label:"updated"}};
  assert.equal((await request(lotsPath+"/"+id,{...authA,method:"PUT",body:edit})).status,200);assert.equal((await request(lotsPath+"/"+id,{...authA,method:"PUT",body:{...edit,mutationId:randomUUID()}})).status,409);pass("revision CAS prevents lost update");
  assert.equal((await request(lotsPath+"/"+id,{...authA,method:"DELETE",body:{expectedRevision:2,mutationId:randomUUID()}})).status,200);assert.equal((await request(lotsPath+"/"+id,authA)).status,404);pass("owner delete creates tombstone");
  assert.equal((await request(lotsPath,{...authA,method:"POST",body:{...create,mutationId:randomUUID()}})).status,409);pass("deleted lot cannot resurrect");
  assert.equal((await request("/api/v1/auth/logout",{...authB,scope:profileA.scope,method:"POST"})).status,409);pass("stale tab cannot revoke a different account session");
  const logout=await request("/api/v1/auth/logout",{...authA,method:"POST"});assert.match(logout.headers.getSetCookie()[0],/Max-Age=0/);assert.equal((await request(lotsPath,authA)).status,401);pass("logout revokes cookie server-side");
  db.prepare("UPDATE preview_sessions SET expires_at=?").run(now()-1);assert.equal((await request(lotsPath,authB)).status,401);pass("expired session denied");
  const unavailable=await request(sessionPath,{cookie:cookieA,config:{...env,DB:{prepare(){throw Error("private database trace")}}}});assert.equal(unavailable.status,503);assert.deepEqual(await unavailable.json(),{error:"service_unavailable"});pass("database failures hide internal details");
  console.log("Preview API security (synthetic OIDC + SQLite): "+passed+"/"+passed+" PASS");
} finally {db.close();rmSync(tmp,{recursive:true,force:true})}
