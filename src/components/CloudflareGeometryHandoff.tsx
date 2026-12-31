"use client";
import { useEffect, useState } from "react";
import { getLocalLots } from "@/lib/local-lots";
import { isAnonymousAccountLocalStorage } from "@/lib/account-local-storage";
import { createPreviewLotReceipt, readPreviewSession } from "@/lib/cloudflare-preview-client";
import { enqueueSnapshot, projectSnapshotGeometry, readPendingSnapshot, sendPendingSnapshot, type OutboxPort, type SnapshotOperation } from "@/lib/cloudflare-geometry-outbox";
type Candidate = {id:string;label:string;coordinates:{lat:number;lng:number}[]};
type Props = {owner:string;scope:string;active:()=>boolean;onSent:()=>Promise<void>};
/** The parent only mounts this after verified session. Local work is never
 * copied to an account automatically. Cloud records stay separate. */
export default function CloudflareGeometryHandoff({owner,scope,active,onSent}:Props) {
  const [candidates,setCandidates]=useState<Candidate[]>([]);
  const [selected,setSelected]=useState("");
  const [label,setLabel]=useState("Lot ujian");
  const [pending,setPending]=useState<SnapshotOperation|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [blocked,setBlocked]=useState(false);
  useEffect(()=>{
    let mounted=true;
    const refresh=()=>{
      if(!mounted||!active())return;
      try {
        if(!navigator.locks)throw Error("Pelayar tidak menyokong Web Locks yang diperlukan.");
        const queue=readPendingSnapshot(window.localStorage,owner);
        const local=isAnonymousAccountLocalStorage()?getLocalLots().map(record=>({id:record.id,label:record.lot_name,coordinates:record.coordinates.map(({lat,lng})=>({lat,lng}))})):[];
        // Another tab may switch namespaces. Never switch it from here.
        if(!isAnonymousAccountLocalStorage())throw Error("Ruang kerja setempat berubah. Muat semula halaman.");
        setPending(queue);setCandidates(local);setBlocked(false);
      }catch{setCandidates([]);setBlocked(true);setMessage("Giliran atau ruang kerja tidak tersedia. Rekod setempat tidak diubah.")}
    };
    queueMicrotask(refresh);
    window.addEventListener("storage",refresh);
    return()=>{mounted=false;window.removeEventListener("storage",refresh)};
  },[owner,scope,active]);
  const port=():OutboxPort=>({
    storage:window.localStorage,
    lock:async (name,action)=>{
      if(!navigator.locks)throw Error("Pelayar tidak menyokong giliran selamat.");
      return await navigator.locks.request(name,{mode:"exclusive"},action);
    },
    session:readPreviewSession,
    create:(sessionScope,operation)=>createPreviewLotReceipt(sessionScope,operation.id,operation.mutationId,operation.geometry),
    uuid:()=>crypto.randomUUID(),
    active,
  });
  async function action(type:"queue"|"send") {
    if(busy||blocked||!active())return;
    setBusy(true);setMessage("");
    try {
      if(type==="queue"){
        if(!isAnonymousAccountLocalStorage())throw Error("Ruang kerja setempat berubah.");
        // Re-read the selected saved record at click, never stale hidden-tab data.
        const record=getLocalLots().find(record=>record.id===selected);
        if(!record||!isAnonymousAccountLocalStorage())throw Error("Lot setempat tidak tersedia.");
        const geometry=projectSnapshotGeometry(label,record.coordinates);
        if(!window.confirm("Sediakan geometri lot ujian ini sahaja untuk dihantar ke akaun Cloudflare preview? Nama pemilik, nombor hakmilik dan dokumen tidak disalin."))return;
        await enqueueSnapshot(port(),{owner,scope},geometry);
        if(active())setMessage("Snapshot dalam giliran peranti. Tekan Hantar apabila bersedia.");
      } else {
        const sent=await sendPendingSnapshot(port(),{owner,scope});
        if(active()){
          setMessage(sent?"Snapshot Cloudflare disahkan. Lot GIS setempat tidak diubah.":"Tiada snapshot tertunda.");
          if(sent)await onSent();
        }
      }
    }catch(e){if(active())setMessage(e instanceof Error?e.message:"Operasi tidak berjaya. Cuba semula.")}
    finally{
      if(active()){
        try{setPending(readPendingSnapshot(window.localStorage,owner))}catch{setBlocked(true)}
        setBusy(false);
      }
    }
  }
  return <section aria-label="GIS snapshot outbox" style={{borderTop:"1px solid #94a3b8",paddingTop:16,marginTop:16}}>
    <h3>Snapshot lot dari peta setempat</h3>
    <p>Gunakan lot ujian sintetik sahaja. Pilih lot yang disimpan di peta, kemudian sediakan giliran. Hanya label ujian dan koordinat dihantar selepas anda menekan Hantar. Giliran disimpan pada peranti, bukan disulitkan; jangan guna peranti berkongsi.</p>
    {pending?<><p role="status">Snapshot tertunda: {pending.geometry.label} ({pending.geometry.coordinates.length} titik). Cuba hantar semula menggunakan operasi yang sama jika internet terputus.</p><button type="button" disabled={busy||blocked} onClick={()=>void action("send")}>{busy?"Memproses…":"Hantar / Cuba semula"}</button></>:<>
      <label htmlFor="sl-local-lot">Lot GIS setempat</label>
      <select id="sl-local-lot" value={selected} onChange={e=>setSelected(e.target.value)} disabled={busy||blocked} style={{display:"block",maxWidth:"100%",margin:"8px 0",padding:8}}>
        <option value="">Pilih lot ujian</option>{candidates.map(c=><option value={c.id} key={c.id}>{c.label}</option>)}
      </select>
      {candidates.length===0&&<p>Simpan lot sintetik di peta dahulu, kemudian kembali ke halaman ini.</p>}
      <label htmlFor="sl-snapshot-label">Label ujian (jangan masukkan maklumat peribadi)</label>
      <input id="sl-snapshot-label" value={label} maxLength={160} onChange={e=>setLabel(e.target.value)} disabled={busy||blocked} style={{display:"block",maxWidth:"100%",margin:"8px 0",padding:8}}/>
      <button type="button" disabled={busy||blocked||!selected||!label.trim()} onClick={()=>void action("queue")}>Sediakan giliran snapshot</button>
    </>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
