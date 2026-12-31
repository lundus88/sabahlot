"use client";
import Link from "next/link";
import CloudflareGeometryHandoff from "@/components/CloudflareGeometryHandoff";
import { useCallback, useEffect, useRef, useState } from "react";
import { isCloudflarePreviewMode } from "@/lib/runtime-profile";
import { readPreviewSession, startPreviewLogin, endPreviewLogin, listPreviewLots, createPreviewLot, updatePreviewLot, deletePreviewLot, type PreviewLot, type PreviewSession, type PreviewGeometry } from "@/lib/cloudflare-preview-client";

type Challenge = {render: (element: HTMLElement, options: {sitekey: string; action: string; callback: (token:string)=>void; "expired-callback":()=>void; "error-callback":()=>void})=>string; remove:(id:string)=>void; reset:(id:string)=>void};
const turnstile = () => (window as Window & {turnstile?:Challenge}).turnstile;
const emptyGeometry = '{"label":"","coordinates":[]}';
const fieldStyle = {display:"block", width:"100%", margin:"8px 0", border:"1px solid #94a3b8", borderRadius:8, padding:10};
function CloudflareAccount() {
  const [session,setSession] = useState<PreviewSession|null>(null);
  const [lots,setLots] = useState<PreviewLot[]>([]);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [challenge,setChallenge] = useState("");
  const [geometry,setGeometry] = useState(emptyGeometry);
  const [editing,setEditing] = useState<PreviewLot|null>(null);
  const [attempt,setAttempt] = useState<{ id:string; mutationId:string; body:string; revision:number|null }|null>(null);
  const host=useRef<HTMLDivElement>(null);
  const widget=useRef<string|null>(null);
  const generation=useRef(0);
  const currentScope=useRef<string|null>(null);
  useEffect(()=>{
    let active=true;let controller:AbortController|undefined;
    const refresh=async()=>{
      controller?.abort(); controller=new AbortController(); const thisGeneration=++generation.current; const signal=controller.signal;
      currentScope.current=null;setSession(null);setLots([]);setEditing(null);setGeometry(emptyGeometry);setAttempt(null);setChallenge("");setError("");
      try {
        const profile=await readPreviewSession(signal);
        const records=profile.scope?await listPreviewLots(profile.scope,signal):[];
        if(active&&thisGeneration===generation.current){currentScope.current=profile.scope;setSession(profile);setLots(records);}
      } catch{if(active&&thisGeneration===generation.current)setError("Cloudflare Preview belum tersedia. Cuba muat semula. Data setempat tidak dihantar.");}
    };
    const onHide=()=>{++generation.current;currentScope.current=null;controller?.abort();setSession(null);setLots([]);setEditing(null);setGeometry(emptyGeometry);setAttempt(null);};
    const onVisibility=()=>{ if(document.visibilityState==="visible")void refresh();else onHide(); };
    void refresh();
    window.addEventListener("pageshow",onVisibility);window.addEventListener("pagehide",onHide);document.addEventListener("visibilitychange",onVisibility);
    return ()=>{active=false;controller?.abort();currentScope.current=null;window.removeEventListener("pageshow",onVisibility);window.removeEventListener("pagehide",onHide);document.removeEventListener("visibilitychange",onVisibility);};
  },[]);
  const siteKey=session?.user===null?session.turnstileSiteKey:null;
  useEffect(()=>{
    if(!siteKey||!host.current)return;
    let active=true;
    const render=()=>{
      if(!active||!host.current||!turnstile()||widget.current!==null)return;
      widget.current=turnstile()!.render(host.current,{sitekey:siteKey,action:"sabahlot_preview_login",callback:token=>{if(active)setChallenge(token)},"expired-callback":()=>{if(active)setChallenge("")},"error-callback":()=>{if(active)setError("Pengesahan Turnstile belum tersedia.")}});
    };
    const script=document.createElement("script");
    script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";script.async=true;script.defer=true;script.onload=render;script.onerror=()=>{if(active)setError("Turnstile gagal dimuat.")};
    if(turnstile())render();else document.head.append(script);
    return ()=>{active=false;script.remove();if(widget.current!==null)turnstile()?.remove(widget.current);widget.current=null;};
  },[siteKey]);
  async function withAction(action:()=>Promise<void>){
    setBusy(true);setError("");try{await action()}catch(e){setError(e instanceof Error?e.message:"Permintaan tidak berjaya.")}finally{setBusy(false)}
  }
  async function refreshRecords(scope:string){
    const records=await listPreviewLots(scope);
    if(currentScope.current===scope)setLots(records);
  }
  const scope=session?.scope;
  const handoffActive=useCallback(()=>!!scope && currentScope.current===scope && document.visibilityState==="visible",[scope]);
  return <section aria-label="Cloudflare isolated preview account" style={{border:"1px solid #94a3b8",padding:18,borderRadius:12,margin:"20px 0"}}>
    <h2>Cloudflare — akaun preview terasing</h2>
    <p>Ujian terhad kepada geometri. Gunakan data sintetik sahaja. Tiada migrasi automatik rekod peranti, dokumen atau identiti pelanggan. Sesi ini berasingan daripada peta setempat.</p>
    {error&&<p role="alert">{error}</p>}
    {!session?<button onClick={()=>window.location.reload()}>Semak semula sesi</button>:!session.user?<><div ref={host}/><button disabled={!challenge||busy} onClick={()=>void withAction(async()=>{try{await startPreviewLogin(challenge)}catch(e){setChallenge("");if(widget.current!==null)turnstile()?.reset(widget.current);throw e}})}>Log masuk Google (preview)</button></>:<>
      <div style={{display:"flex",gap:12,flexWrap:"wrap"}}><button disabled={busy} onClick={()=>scope&&void withAction(async()=>{currentScope.current=null;setLots([]);setEditing(null);setGeometry(emptyGeometry);setSession(null);await endPreviewLogin(scope);window.location.reload();})}>Log keluar</button><button disabled={busy} onClick={()=>scope&&void withAction(()=>refreshRecords(scope))}>Muat semula senarai</button></div>
      {scope&&<CloudflareGeometryHandoff key={scope} owner={session.user.id} scope={scope} active={handoffActive} onSent={()=>refreshRecords(scope)}/>}
      <h3>Geometri akaun (maksimum 50 rekod terkini)</h3>
      {lots.length===0?<p>Tiada rekod.</p>:<ul>{lots.map(lot=><li key={lot.id}><button disabled={busy} onClick={()=>{setEditing(lot);setGeometry(lot.payload);setAttempt(null);}}>{(()=>{try{return (JSON.parse(lot.payload) as PreviewGeometry).label}catch{return lot.id}})()} — v{lot.revision}</button></li>)}</ul>}
      <label htmlFor="preview-geometry">{editing?"Sunting geometri (JSON)":"Geometri baharu (JSON)"}</label>
      <textarea id="preview-geometry" value={geometry} onChange={e=>{setGeometry(e.target.value);setAttempt(null)}} rows={7} style={fieldStyle} disabled={busy}/>
      <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
        <button disabled={busy||!scope} onClick={()=>scope&&void withAction(async()=>{
          if(currentScope.current!==scope)throw Error("Session changed");
          const value=JSON.parse(geometry) as PreviewGeometry;
          const revision=editing?.revision??null;
          const operation=attempt&&attempt.body===geometry&&attempt.revision===revision?attempt:{id:editing?.id??crypto.randomUUID(),mutationId:crypto.randomUUID(),body:geometry,revision};
          setAttempt(operation);
          if(editing)await updatePreviewLot(scope,operation.id,editing.revision,operation.mutationId,value);else await createPreviewLot(scope,operation.id,operation.mutationId,value);
          if(currentScope.current===scope){setEditing(null);setGeometry(emptyGeometry);setAttempt(null);await refreshRecords(scope);}
        })}>{editing?"Simpan versi":"Cipta snapshot"}</button>
        <button disabled={busy} onClick={()=>{setEditing(null);setGeometry(emptyGeometry);setAttempt(null)}}>Rekod baharu</button>
        {editing&&<button disabled={busy||!scope} onClick={()=>{if(scope&&window.confirm("Padam snapshot cloud ini? Rekod peranti tidak berubah."))void withAction(async()=>{if(currentScope.current!==scope)throw Error("Session changed");await deletePreviewLot(scope,editing.id,editing.revision,crypto.randomUUID());if(currentScope.current===scope){setEditing(null);setGeometry(emptyGeometry);setAttempt(null);await refreshRecords(scope);}})}}>Padam snapshot</button>}
      </div>
    </>}
  </section>;
}
export default function LocalFirstNotice() {
  return (
    <main style={{ maxWidth: 580, margin: "48px auto", padding: 24, lineHeight: 1.6 }}>
      <h1>SabahLot — Local-First Preview</h1>
      <p>Plot, planning, measurements and local land records are the focus of this preview. Interactive OSM reference maps only; satellite maps and bulk offline tile downloads remain pending provider approval.</p>
      <p>Direktori hartanah dan pentadbiran belum tersedia. Rekod peta disimpan pada peranti, bukan dalam akaun awan.</p>
      {isCloudflarePreviewMode() ? <CloudflareAccount/> : <p>Akaun awan belum tersedia dalam profil setempat.</p>}
      <p>Do not use a shared device for sensitive information. Keep original documents and export a backup of your work.</p>
      <Link href="/">Kembali ke peta / Return to map</Link>
    </main>
  );
}
