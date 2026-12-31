/** Validate generated Pages files and the service worker policy in a sandboxed
 * Node VM with a simulated Cache API. This is not Chromium/Android QA. */
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
const out=resolve(process.argv[2] || (()=>{throw new Error('Provide static artifact directory')})());
const handlers=new Map(), storage=new Map(), removed=[];
let fetched=0, claimed=false;
const cache={async addAll(urls){for(const url of urls){assert.ok(url.startsWith('/')&&!url.startsWith('//'));assert.ok(!/^\/(auth|admin|listings|listing-partners)(\/|$)/.test(url));const path=join(out,url.endsWith('/')?`${url.slice(1)}index.html`:url.slice(1));assert.ok((await stat(path)).isFile(),`Missing precache asset ${url}`);storage.set(url,`cached:${url}`)}},async match(url){return storage.get(url)}};
const context=vm.createContext({self:{location:{origin:'https://preview.example'},addEventListener:(type,fn)=>handlers.set(type,fn),clients:{claim:async()=>{claimed=true}}},caches:{open:async()=>cache,keys:async()=>['sabahlot-local-first-shell-old','unrelated'],delete:async k=>removed.push(k)},URL,Response,fetch:async()=>{fetched++;throw new Error('offline')}});
vm.runInContext(await readFile(join(out,'sw.js'),'utf8'),context);
let task;handlers.get('install')({waitUntil:p=>task=p});await task;assert.ok(storage.size>10);console.log(`PASS: ${storage.size} same-origin precache entries exist`);
handlers.get('activate')({waitUntil:p=>task=p});await task;assert.deepEqual(removed,['sabahlot-local-first-shell-old']);assert.equal(claimed,true);console.log('PASS: unrelated caches preserved');
function response(url,{method='GET',mode='navigate'}={}){let p;handlers.get('fetch')({request:{url,method,mode},respondWith:x=>p=x});return p}
assert.equal(await response('https://preview.example/'),'cached:/');assert.equal(await response('https://preview.example/manual-beta/'),'cached:/manual-beta/');assert.equal(fetched,2);console.log('PASS: simulated offline shell fallback');
const asset=[...storage.keys()].find(x=>x.startsWith('/_next/static/'));assert.ok(asset);assert.equal(await response('https://preview.example'+asset,{mode:'no-cors'}),'cached:'+asset);assert.equal(fetched,2);console.log('PASS: immutable own static assets cached');
for(const request of ['https://tile.openstreetmap.org/10/1/1.png','https://preview.example/admin/','https://preview.example/auth/','https://preview.example/?token=test','https://preview.example/api/private']) assert.equal(response(request),undefined);assert.equal(response('https://preview.example/',{method:'POST'}),undefined);console.log('PASS: no caching cross-origin, private routes, query or POST');
let count=0, bytes=0;
async function inspect(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const path=join(dir,entry.name);if(entry.isDirectory())await inspect(path);else if(entry.isFile()){count++; const size=(await stat(path)).size;bytes+=size;assert.ok(size<=25*1024*1024);if(/\.(js|html|txt|json|webmanifest)$/.test(path)){const text=await readFile(path,'utf8');assert.ok(!/sb_secret_[A-Za-z0-9_-]{20,}|sb_publishable_[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{25,}\.[A-Za-z0-9_-]{20,}/.test(text),'Potential key pattern');}}}}
await inspect(out);assert.ok(count<=20000);const redirects=await readFile(join(out,'_redirects'),'utf8');for(const route of ['auth','admin','listing-partners','listings']){assert.ok(redirects.includes(`/${route}/* /local-first/ 302`));assert.match(await readFile(join(out,route,'index.html'),'utf8'),/Perkhidmatan awan belum tersedia/)}console.log(`PASS: ${count} files (${bytes} bytes), preview limits, redirects and limited credential-pattern scan`);

const rules=JSON.parse(await readFile(join(out,"_routes.json"),"utf8"));
assert.deepEqual(rules.include,["/api/v1/*"]);assert.equal(rules.version,1);
const profile=process.argv[3]??"local-first";assert.ok(["local-first","cloudflare-preview"].includes(profile));
assert.deepEqual(rules.exclude,profile==="local-first"?["/*"]:[]);
console.log("PASS: static asset requests bypass Pages Functions; local profile can exclude all API routes");
