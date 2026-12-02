"use client";
import { useRef, useState } from 'react';
import { applyInvoice, readSriXML, type ImportDraft, type InvoiceSource } from '@/lib/invoice-import';
import { applyPurchases, purchaseMatches, type PurchaseMatch } from '@/lib/invoice-workflow';
import styles from './pricing.module.css';

export default function XMLWorkflow({draft,onApply,disabled}:{draft:ImportDraft;onApply:(next:ImportDraft)=>void;disabled:boolean}){
  const sale=draft.sources?.find(s=>s.mode==='venta');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [sources,setSources]=useState<InvoiceSource[]>([]),[matches,setMatches]=useState<PurchaseMatch[]>([]);
  const [credit,setCredit]=useState<''|'0'|'100'>('');
  const saleInput=useRef<HTMLInputElement>(null),purchaseInput=useRef<HTMLInputElement>(null);
  async function read(files:File[],mode:'venta'|'compra'){
    if(!files.length)return;setBusy(true);setError('');setMessage('');setSources([]);setMatches([]);
    try{
      if(files.length>19)throw new Error('Selecciona hasta 19 XML de compra por venta.');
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
        const plan=purchaseMatches(draft,incoming);setSources(incoming);setMatches(plan);
        if(plan.length&&plan.every(m=>m.target)){
          onApply(applyPurchases(draft,incoming,plan,credit));setSources([]);setMatches([]);
          setMessage(`${incoming.length} facturas de compra asociadas automáticamente a ${plan.length} productos. Los resultados están calculados abajo; guarda la venta para conservarlos.`);
        }else setMessage('Revisa las filas sin coincidencia. Los demás productos ya tienen su destino propuesto. Los productos no utilizados no se sumarán al costo de esta venta.');
      }
    }catch(e){setError(e instanceof Error?e.message:'No se pudieron leer los XML. No se modificó la venta.');}
    finally{setBusy(false);if(saleInput.current)saleInput.current.value='';if(purchaseInput.current)purchaseInput.current.value='';}
  }
  function apply(){try{setError('');onApply(applyPurchases(draft,sources,matches,credit));setMessage(`${matches.filter(m=>m.target).length} productos asociados. Los que dejaste sin utilizar no se sumaron al costo. Guarda la venta para conservar el análisis.`);setSources([]);setMatches([]);}catch(e){setError(e instanceof Error?e.message:'Revisa las asociaciones.');}}
  return <section className={styles.importBox} aria-label="Flujo automático XML">
    <h3 className={styles.sectionTitle}>Venta y compras: cálculo automático con XML</h3>
    <p>1. Carga tu factura de venta. 2. Selecciona una o varias facturas de compra. Asociamos los productos equivalentes y calculamos costos, aumento, margen e IVA sin cambiar las cantidades vendidas.</p>
    <div className={styles.form}>
      <label>1. XML de mi venta<input ref={saleInput} aria-label="XML de mi venta" type="file" accept=".xml,application/xml,text/xml" disabled={busy||disabled||!!sale} onChange={e=>void read(Array.from(e.target.files||[]),'venta')}/></label>
      <label>IVA de compra que puedes usar como crédito<select aria-label="Crédito IVA de las compras XML" value={credit} disabled={busy||disabled} onChange={e=>setCredit(e.target.value as ''|'0'|'100')}><option value="">Pendiente de confirmar</option><option value="100">100% elegible</option><option value="0">No es elegible (0%)</option></select></label>
      <label>2. XML de mis compras (puedes seleccionar varios)<input ref={purchaseInput} aria-label="XML de mis compras" type="file" multiple accept=".xml,application/xml,text/xml" disabled={busy||disabled||!sale} onChange={e=>void read(Array.from(e.target.files||[]),'compra')}/></label>
    </div>
    <p className={styles.note}>{sale?`Venta cargada: ${sale.document.number||'sin número'}. `:''}El XML indica el IVA pagado, pero no determina si es crédito tributario elegible. Confírmalo una vez para estas compras o complétalo después por producto. Si queda pendiente, la ganancia final y el IVA a pagar también quedarán pendientes. Las presentaciones deben corresponder: una caja y una unidad no siempre son lo mismo.</p>
    {busy&&<p role="status">Leyendo y comparando XML…</p>}{message&&<p role="status">{message}</p>}{error&&<p className={styles.error} role="alert">{error}</p>}
    {sources.length>0&&<><h4>Compras por asociar</h4><div className={styles.tableWrap}><table><thead><tr><th>Compra y proveedor</th><th>Producto comprado</th><th>Producto de la venta</th></tr></thead><tbody>{matches.map((m,i)=>{const source=sources[m.source],item=source.document.items[m.index];return <tr key={`${m.source}-${m.index}`}><td>{source.document.issuer.name}<small>{source.document.number}</small></td><td>{item.name}<small>{m.reason}</small></td><td><select aria-label={`Asociar compra ${i+1}`} disabled={busy||disabled} value={m.target} onChange={e=>setMatches(old=>old.map((row,j)=>j===i?{...row,target:e.target.value}:row))}><option value="">No utilizar en esta venta</option>{draft.lines.filter(r=>!r.buy&&!r.supplier).map((r,j)=><option key={r.id} value={r.id}>{j+1}. {r.product} · cantidad {r.qty}</option>)}</select></td></tr>;})}</tbody></table></div><button type="button" disabled={busy||disabled||!matches.some(m=>m.target)} onClick={apply}>Aplicar compras y calcular</button><button type="button" className={styles.secondary} disabled={busy||disabled} onClick={()=>{setSources([]);setMatches([]);setError('');setMessage('');}}>Descartar esta selección</button></>}
  </section>;
}

