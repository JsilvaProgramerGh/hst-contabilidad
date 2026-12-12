"use client";
import { useRef, useState } from 'react';
import { applyInvoice, readSriXML, type ImportDraft, type InvoiceSource } from '@/lib/invoice-import';
import { applyPurchases, purchaseMatches, type PurchaseMatch } from '@/lib/invoice-workflow';
import { normalizeText } from '@/lib/supplier-proformas';
import styles from './pricing.module.css';

export default function XMLWorkflow({draft,onApply,disabled}:{draft:ImportDraft;onApply:(next:ImportDraft)=>void;disabled:boolean}){
  const sale=draft.sources?.find(s=>s.mode==='venta');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [sources,setSources]=useState<InvoiceSource[]>([]),[matches,setMatches]=useState<PurchaseMatch[]>([]);
  const [credit,setCredit]=useState<''|'0'|'100'>('');
  const [queries,setQueries]=useState<Record<string,string>>({});
  const pending=draft.lines.filter(r=>r.buy==='');
  const saleInput=useRef<HTMLInputElement>(null),purchaseInput=useRef<HTMLInputElement>(null);
  async function read(files:File[],mode:'venta'|'compra'){
    if(!files.length)return;setBusy(true);setError('');setMessage('');if(mode==='venta'){setSources([]);setMatches([]);}
    try{
      if(mode==='compra'&&files.length>1)throw new Error('Agrega una factura de compra a la vez; las anteriores se conservarán en la lista.');
      if((draft.sources?.filter(s=>s.mode==='compra').length||0)+sources.length+files.length>20)throw new Error('Se admiten hasta 20 facturas de compra por venta.');
      const incoming=await Promise.all(files.map(async file=>{
        if(!/\.xml$/i.test(file.name)||file.size>10_000_000)throw new Error('Selecciona archivos XML de hasta 10 MB cada uno.');
        const bytes=await file.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
        return {hash,fileName:file.name.slice(0,200),mode,document:readSriXML(new TextDecoder().decode(bytes))};
      }));
      if(mode==='venta'){
        if(draft.lines.length||draft.sources?.length)throw new Error('Para cargar otra venta, crea un análisis nuevo. Así conservas los costos ya registrados.');
        const source=incoming[0];onApply(applyInvoice(draft,source,source.document.items.map((_,index)=>({index,target:''})),true));
        setMessage(`Venta ${source.document.number}: ${source.document.items.length} productos cargados. Ahora selecciona los XML de tus compras.`);
      }else{
        const combined=[...sources,...incoming];const suggested=purchaseMatches(draft,combined);const previous=new Map(matches.map(m=>[`${m.source}:${m.index}`,m.target]));const plan=suggested.map(m=>m.source<sources.length&&previous.get(`${m.source}:${m.index}`)?{...m,target:previous.get(`${m.source}:${m.index}`)!}:m);setSources(combined);setMatches(plan);
        if(plan.length&&plan.every(m=>m.target)){
          onApply(applyPurchases(draft,combined,plan,credit));setSources([]);setMatches([]);
          setMessage(`${combined.length} factura(s) de compra asociada(s) automáticamente. Quedaron guardadas en este análisis; guarda la venta para conservarlas.`);
        }else setMessage(`${combined.length} factura(s) cargada(s). Puedes agregar otra XML y HST conservará esta selección; cuando termines, revisa las asociaciones y aplica.`);
      }
    }catch(e){setError(e instanceof Error?e.message:'No se pudieron leer los XML. No se modificó la venta.');}
    finally{setBusy(false);if(saleInput.current)saleInput.current.value='';if(purchaseInput.current)purchaseInput.current.value='';}
  }
  function apply(){try{setError('');onApply(applyPurchases(draft,sources,matches,credit));setMessage(`${matches.filter(m=>m.target).length} productos asociados. Los que dejaste sin utilizar no se sumaron al costo. Guarda la venta para conservar el análisis.`);setSources([]);setMatches([]);}catch(e){setError(e instanceof Error?e.message:'Revisa las asociaciones.');}}
  return <section className={styles.importBox} aria-label="Flujo automático XML">
    <h3 className={styles.sectionTitle}>Empieza aquí: carga tus facturas</h3>
    <p>Sube tu venta y luego tus compras. HST completa los costos y te muestra qué productos faltan. Los cargos identificados como envío o distribución se agregan a los gastos de esta venta con su IVA.</p>
    <div className={styles.form}>
      <label>1. XML de mi venta<input ref={saleInput} aria-label="XML de mi venta" type="file" accept=".xml,application/xml,text/xml" disabled={busy||disabled||!!sale} onChange={e=>void read(Array.from(e.target.files||[]),'venta')}/></label>
      <label>¿Puedes descontar el IVA de estas compras?<select aria-label="Crédito IVA de las compras XML" value={credit} disabled={busy||disabled} onChange={e=>setCredit(e.target.value as ''|'0'|'100')}><option value="">Pendiente de confirmar</option><option value="100">Sí, todo el IVA (100%)</option><option value="0">No, se incluye como costo (0%)</option></select></label>
      <label>2. Agregar XML de compra (una por vez)<input ref={purchaseInput} aria-label="Agregar XML de compra" type="file" accept=".xml,application/xml,text/xml" disabled={busy||disabled||!sale} onChange={e=>void read(Array.from(e.target.files||[]),'compra')}/></label>
    </div>
    <details className={styles.editorDetails}><summary>¿Qué significa el crédito IVA?</summary><p className={styles.note}>{sale?`Venta cargada: ${sale.document.number||'sin número'}. `:''}El XML indica el IVA pagado, pero no determina si es crédito tributario elegible. Confírmalo una vez para estas compras o complétalo después por producto. Si queda pendiente, la ganancia final y el IVA a pagar también quedarán pendientes. Las presentaciones deben corresponder: una caja y una unidad no siempre son lo mismo.</p></details>
    {sale&&<div role="status" className={pending.length?styles.pendingStatus:styles.completeStatus}><strong>{draft.lines.length-pending.length} de {draft.lines.length} productos con costo · {pending.length} pendientes</strong>{pending.length>0?<ul>{pending.map(r=><li key={r.id}>{r.product} — falta factura de compra / costo</li>)}</ul>:<p>Todos los productos tienen su costo de compra. Puedes agregar gastos y guardar el informe.</p>}</div>}
    {busy&&<p role="status">Leyendo y comparando XML…</p>}{message&&<p role="status">{message}</p>}{error&&<p className={styles.error} role="alert">{error}</p>}
    {sources.length>0&&<><h4>{sources.length} factura(s) de compra cargada(s)</h4><p>Las facturas permanecerán aquí mientras agregas otras. Al aplicarlas, sus datos quedarán en el análisis de esta venta.</p><h4>Proveedores detectados automáticamente</h4><ul>{[...new Map(sources.map(s=>[`${s.document.issuer.ruc}:${s.document.number}`,s])).values()].map(s=><li key={`${s.document.issuer.ruc}:${s.document.number}`}>{s.document.issuer.name} · RUC {s.document.issuer.ruc} · Factura {s.document.number||'sin número'}</li>)}</ul><p>Al aplicar una compra, HST guardará estos datos del emisor como proveedor del producto. El cliente que aparece como comprador no se usa como proveedor.</p><h4>Ayúdanos con los productos que no coincidieron</h4><p>Busca cómo aparece el producto en la factura de compra y selecciona la coincidencia para el producto de tu venta. Solo se aplicará cuando pulses «Aplicar compras y calcular».</p>{pending.map(row=>{const query=queries[row.id]||'';const results=matches.filter(m=>{const item=sources[m.source].document.items[m.index];return (!m.target||m.target===row.id)&&normalizeText(`${item.name} ${item.description||''} ${item.code||''}`).includes(normalizeText(query));});return <div key={row.id} className={styles.form}><label>{row.product}: nombre en la factura de compra<input aria-label={`Buscar compra para ${row.product}`} value={query} disabled={busy||disabled} onChange={e=>setQueries(old=>({...old,[row.id]:e.target.value}))} placeholder="Escribe el nombre o código del proveedor"/></label><label>Producto encontrado<select aria-label={`Compra encontrada para ${row.product}`} disabled={busy||disabled} value={matches.find(m=>m.target===row.id)?`${matches.find(m=>m.target===row.id)!.source}:${matches.find(m=>m.target===row.id)!.index}`:''} onChange={e=>{const chosen=e.target.value;setMatches(old=>old.map(m=>`${m.source}:${m.index}`===chosen?{...m,target:row.id}:m.target===row.id?{...m,target:''}:m));}}><option value="">Seleccionar compra / dejar pendiente</option>{results.map(m=><option key={`${m.source}:${m.index}`} value={`${m.source}:${m.index}`}>{sources[m.source].document.items[m.index].name} · {sources[m.source].document.issuer.name} · {sources[m.source].document.number}</option>)}</select></label>{query&&!results.length&&<p>No se encontró ese nombre en los XML seleccionados. Puedes cambiar la búsqueda o cargar otra factura después.</p>}</div>;})}
    <h4>Compras y cargos por asociar</h4><div className={styles.tableWrap}><table><thead><tr><th>Compra y proveedor</th><th>Producto o servicio comprado</th><th>Destino en este análisis</th></tr></thead><tbody>{matches.map((m,i)=>{const source=sources[m.source],item=source.document.items[m.index];return <tr key={`${m.source}-${m.index}`}><td>{source.document.issuer.name}<small>{source.document.number}</small></td><td>{item.name}<small>{m.reason}</small></td><td><select aria-label={`Asociar compra ${i+1}`} disabled={busy||disabled} value={m.target} onChange={e=>{const target=e.target.value;setMatches(old=>old.map((row,j)=>j===i?{...row,target,expense:target==='__expense__'}:row));}}><option value="">No utilizar en esta venta</option>{m.expense&&<option value="__expense__">Registrar como gasto de envío/distribución</option>}{draft.lines.filter(r=>!r.buy&&!r.supplier).map((r,j)=><option key={r.id} value={r.id}>{j+1}. {r.product} · cantidad {r.qty}</option>)}</select></td></tr>;})}</tbody></table></div><button type="button" disabled={busy||disabled||!matches.some(m=>m.target)} onClick={apply}>Aplicar compras y calcular</button><button type="button" className={styles.secondary} disabled={busy||disabled} onClick={()=>{setSources([]);setMatches([]);setError('');setMessage('');}}>Descartar esta selección</button></>}
  </section>;
}


