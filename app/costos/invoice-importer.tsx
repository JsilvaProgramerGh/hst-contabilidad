"use client";
import { useEffect, useRef, useState } from 'react';
import { money } from '@/lib/accounting';
import { applyInvoice, checkedInvoice, readSriXML, suggestedTarget, type ImportDraft, type ImportMode, type InvoiceSource } from '@/lib/invoice-import';
import styles from './pricing.module.css';

export default function InvoiceImporter({draft,onApply,disabled}:{draft:ImportDraft;onApply:(next:ImportDraft)=>void;disabled:boolean}){
  const [mode,setMode]=useState<ImportMode>('venta'),[file,setFile]=useState<File|null>(null);
  const [reading,setReading]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState<{available:boolean;reason?:string}|null>(null);
  const [source,setSource]=useState<InvoiceSource|null>(null),[selected,setSelected]=useState<{index:number;target:string;include:boolean}[]>([]);
  const [replace,setReplace]=useState(false);const request=useRef<AbortController|null>(null);
  const [confirmUSD,setConfirmUSD]=useState(false);
  const fileInput=useRef<HTMLInputElement|null>(null);
  const isXML=file?.name.toLowerCase().endsWith('.xml');
  async function availability(){try{const res=await fetch('/api/invoice-reader',{cache:'no-store'});if(res.ok)setStatus(await res.json());}catch{setStatus({available:false,reason:'unavailable'});}}
  useEffect(()=>{void availability();return()=>request.current?.abort();},[]);
  async function read(){
    if(!file)return;setReading(true);setSource(null);setError('');const controller=new AbortController();request.current=controller;
    try{
      if(file.size>3_000_000)throw new Error('Usa un archivo de hasta 3 MB.');
      const bytes=await file.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
      let document;
      if(isXML)document=readSriXML(new TextDecoder().decode(bytes));
      else{const body=new FormData();body.append('file',file);const res=await fetch('/api/invoice-reader',{method:'POST',body,signal:controller.signal});const result=await res.json();if(!res.ok)throw new Error(result.error||'No se pudo leer el archivo.');document=checkedInvoice(result.invoice);}
      if(controller.signal.aborted)return;
      setSource({hash,fileName:file.name.slice(0,200),mode,document});setSelected(document.items.map((item,index)=>({index,include:true,target:suggestedTarget(item,draft.lines,mode)})));
      setConfirmUSD(false);
      setReplace(mode==='venta'&&!draft.invoice&&!draft.customer);
    }catch(e){setError(controller.signal.aborted?'Lectura cancelada. No se modificó la venta.':e instanceof Error?e.message:'No se pudo leer el archivo.');}
    finally{setReading(false);request.current=null;}
  }
  function apply(){if(!source)return;setError('');try{const confirmed=!source.document.currency&&confirmUSD?{...source,document:{...source.document,currency:'USD',warnings:[...source.document.warnings,'Moneda USD confirmada por el usuario.']}}:source;onApply(applyInvoice(draft,confirmed,selected.filter(s=>s.include).map(({index,target})=>({index,target})),replace));setSource(null);setFile(null);if(fileInput.current)fileInput.current.value='';}catch(e){setError(e instanceof Error?e.message:'Revisa la selección.');}}
  return <section className={styles.importBox}>
    <h3 className={styles.sectionTitle}>Rellenar desde una factura</h3><p>Sube la venta, las compras o un gasto. Revisa la lectura y elige qué productos aplicar. Los datos seguirán editables y se guardarán al pulsar «Guardar venta».</p>
    <div className={styles.form}><label>Este comprobante corresponde a<select value={mode} disabled={reading||disabled} onChange={e=>{setMode(e.target.value as ImportMode);setSource(null);}}><option value="venta">Mi factura de venta</option><option value="compra">Factura de compra de un proveedor</option><option value="gasto">Gasto de esta operación</option></select></label>
      <label>Factura PDF, imagen o XML del SRI<input ref={fileInput} aria-label="Archivo de factura" type="file" disabled={reading||disabled} accept=".pdf,.xml,.png,.jpg,.jpeg,.webp,application/pdf,application/xml,text/xml,image/png,image/jpeg,image/webp" onChange={e=>{setFile(e.target.files?.[0]||null);setSource(null);setError('');}}/></label></div>
    {status&&!status.available&&<p className={styles.note}>La lectura de PDFs e imágenes con IA {status.reason==='credits'?'no tiene créditos disponibles en Vercel':'todavía no está disponible'}. Puedes importar el <strong>XML del SRI sin créditos de IA</strong>. <a href="https://vercel.com/jsilvatobar22-7352s-projects/~/ai-gateway" target="_blank" rel="noopener noreferrer">Abrir activación en Vercel</a>. <button type="button" className={styles.secondary} onClick={()=>void availability()}>Comprobar acceso a PDF</button></p>}
    <div className={styles.actions}><button type="button" disabled={!file||reading||disabled||(!isXML&&status?.available===false)} onClick={()=>void read()}>{reading?'Leyendo comprobante…':'Leer archivo'}</button>{reading&&<button type="button" className={styles.secondary} onClick={()=>request.current?.abort()}>Cancelar lectura</button>}</div>
    <p className={styles.note}>PDF e imágenes: hasta 3 MB y 10 páginas; se procesan con el servicio de IA de Vercel y consumen sus créditos. XML del SRI: lectura directa en este navegador. El archivo no se adjunta automáticamente; se conservan los datos extraídos que apliques.</p>
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {source&&<div><h3 className={styles.sectionTitle}>Revisar antes de aplicar</h3>
      <div className={styles.vatSummary}><p>Comprobante: <strong>{source.document.number||'No leído'}</strong> · {source.document.issued||'Fecha no leída'}</p><p>Emisor: <strong>{source.document.issuer.name||'No leído'}</strong><br/>RUC: {source.document.issuer.ruc||'No leído'}</p><p>Comprador: {source.document.customer.name||'No leído'}<br/>Identificación: {source.document.customer.ruc||'No leída'}</p><p>Subtotal: {money(source.document.subtotal)} · IVA del documento: {money(source.document.vatTotal)} · Total: {money(source.document.total)}</p></div>
      {source.document.documentType!=='factura'&&<p className={styles.error}>El archivo se identificó como {source.document.documentType}. Una proforma solo aporta precios previstos.</p>}
      {source.document.warnings.length>0&&<ul className={styles.warningList}>{source.document.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>}
      {!source.document.currency&&<label className={styles.checkLine}><input type="checkbox" checked={confirmUSD} onChange={e=>setConfirmUSD(e.target.checked)}/>Confirmo que estos importes están en dólares USD.</label>}
      {source.mode==='venta'&&<label className={styles.checkLine}><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>Usar el número de factura, cliente, orden y fecha leídos, reemplazando esos campos si ya tienen datos.</label>}
      {source.mode!=='gasto'&&<><p className={styles.note}>{source.mode==='compra'?'Si compras más unidades de las que vendes, asignar a una línea existente conserva la cantidad de venta.':'Puedes completar el precio de venta de un producto que ya tenga su compra registrada.'} Revisa las presentaciones al asociar: caja de diez y unidad se convierten según el contenido indicado, siempre con la misma unidad base.</p>
        <div className={styles.tableWrap}><table><thead><tr><th>Incluir</th><th>Producto leído</th><th>Cantidad</th><th>Precio / total sin IVA</th><th>IVA</th><th>Aplicar a</th></tr></thead><tbody>{source.document.items.map((item,index)=><tr key={index}>
          <td><input aria-label={`Incluir producto leído ${index+1}`} type="checkbox" checked={selected[index]?.include||false} onChange={e=>setSelected(selected.map((s,i)=>i===index?{...s,include:e.target.checked}:s))}/></td>
          <td><strong>{item.name}</strong><small>{item.code} · {item.description}</small><small>{item.presentation||'Presentación no indicada'} · contenido {item.pack??'sin indicar'} {item.baseUnit||''}</small></td>
          <td>{item.quantity??'No leída'}</td><td>{money(item.unitPrice)}<small>Total de línea: {money(item.lineNet)} · descuento: {money(item.discount)}</small></td><td>{item.vatRate===null?'Tarifa no leída':`${item.vatRate}%`}<small>IVA leído: {money(item.vatAmount)}</small></td>
          <td><select aria-label={`Destino del producto leído ${index+1}`} value={selected[index]?.target||''} onChange={e=>setSelected(selected.map((s,i)=>i===index?{...s,target:e.target.value}:s))}><option value="">Agregar como producto nuevo</option>{draft.lines.map((r,i)=><option key={r.id} value={r.id}>Línea {i+1}: {r.product||'sin nombre'} · {r.pack} {r.unit} / presentación</option>)}</select></td>
        </tr>)}</tbody></table></div></>}
      <p className={styles.note}>Se usa el precio efectivo después de descuentos: total neto de línea dividido para cantidad. El IVA completo de la compra queda como referencia. El resultado de esta venta utiliza solo la cantidad asignada y los gastos aplicados. El crédito elegible se deja vacío para que confirmes el porcentaje correspondiente.</p>
      <button type="button" disabled={disabled||source.document.documentType==='otro'} onClick={apply}>Aplicar datos a esta venta</button>
    </div>}
    {draft.sources&&draft.sources.length>0&&<details className={styles.association}><summary>Comprobantes aplicados ({draft.sources.length})</summary><ul>{draft.sources.map(s=><li key={`${s.hash}-${s.mode}`}>{s.mode} · {s.document.number||s.fileName} · {s.document.issuer.name||'Emisor no leído'} · RUC {s.document.issuer.ruc||'sin dato'} · IVA del documento {money(s.document.vatTotal)}</li>)}</ul></details>}
  </section>;
}
