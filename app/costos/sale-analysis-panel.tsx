"use client";
import { useEffect, useState } from 'react';
import { ecuadorDate, money } from '@/lib/accounting';
import { type PriceRecord } from '@/lib/product-pricing';
import { analysisTotals, validateSaleAnalysis, type SaleAnalysis } from '@/lib/sale-cost-analysis';
import styles from './pricing.module.css';
import InvoiceImporter from './invoice-importer';
import type { InvoiceSource } from '@/lib/invoice-import';

type Fields=Record<string,string>;
type Draft={id:string;invoice:string;purchase_order:string;customer:string;dated:string;stage:'prevista'|'realizada';notes:string;lines:Fields[];expenses:Fields[];sources?:InvoiceSource[]};
type Summary=Pick<SaleAnalysis,'id'|'invoice'|'purchase_order'|'customer'|'dated'|'stage'|'account_sale_id'|'legacy_sale_id'>;
const fresh=():Draft=>({id:crypto.randomUUID(),invoice:'',purchase_order:'',customer:'',dated:ecuadorDate(),stage:'prevista',notes:'',lines:[],expenses:[]});
const toFields=(r:object):Fields=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v===null?'':String(v)]));
const line=(date:string):Fields=>({id:crypto.randomUUID(),product:'',details:'',supplier:'',supplier_ruc:'',reference:'',dated:date,unit:'unidad',pack:'1',qty:'1',buy:'',sell:'',buy_vat:'',sell_vat:'',credit:'',extra:'0',availability:'desconocida',status:'oferta',group_key:''});
const pct=(n:number|null)=>n===null?'Sin datos':`${n.toFixed(2)} %`;

export default function SaleAnalysisPanel({records,onSaved}:{records:PriceRecord[];onSaved:()=>Promise<void>}) {
  const [draft,setDraft]=useState<Draft|null>(null),[history,setHistory]=useState<Summary[]>([]);
  const [filter,setFilter]=useState(''),[source,setSource]=useState('');
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [dirty,setDirty]=useState(false);
  const [detailedPDF,setDetailedPDF]=useState(false);
  async function loadHistory(){
    setLoading(true);
    try{const all:Summary[]=[];for(let page=0;;page++){const res=await fetch(`/api/sale-cost-analyses?page=${page}`,{cache:'no-store'});const body=await res.json();if(!res.ok)throw new Error(body.error);all.push(...body.analyses);if(!body.more)break;}setHistory(all);}
    catch(e){setError(e instanceof Error?e.message:'No se pudo cargar el historial.');}
    finally{setLoading(false);}
  }
  useEffect(()=>{void loadHistory();},[]);
  function change(next:Draft){setDraft(next);setDirty(true);setNotice('');}
  function updateLine(index:number,key:string,value:string){if(draft)change({...draft,lines:draft.lines.map((r,i)=>i===index?{...r,[key]:value,...(['product','details'].includes(key)?{group_key:''}:{})}:r)});}
  function inputRow(index:number,key:string,label:string,numeric=false,required=false){return <label key={key}>{label}<input value={draft!.lines[index][key]??''} required={required} maxLength={400} inputMode={numeric?'decimal':undefined}
    onChange={e=>updateLine(index,key,e.target.value)}/></label>;}
  async function download(analysis:SaleAnalysis,detailed=false){const {saleCostPDF,saleCostFilename}=await import('@/lib/pdf/saleCostPDF');saleCostPDF(analysis,{detailed}).save(saleCostFilename(analysis));}
  async function save(pdf=false){
    if(!draft)return;setBusy(true);setError('');setNotice('');
    try{const analysis=validateSaleAnalysis(draft);const res=await fetch('/api/sale-cost-analyses',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(analysis)});const body=await res.json();if(!res.ok)throw new Error(body.error);
      const saved={...analysis,account_sale_id:body.account_sale_id||null,legacy_sale_id:body.legacy_sale_id||null};
      setDraft({...saved,lines:saved.lines.map(toFields),expenses:saved.expenses.map(toFields)});setDirty(false);
      const linked=body.account_sale_id||body.legacy_sale_id?' La factura de venta quedó enlazada con Ventas y cobros.':'';
      const purchases=body.purchases_added?String(' Se sincronizaron '+body.purchases_added+' línea(s) de compras con Compras y pagos; siguen pendientes hasta que registres el pago.'):'';
      setNotice('Informe guardado.'+linked+purchases+' Los costos por proveedor también quedan en el historial de comparación.');
      await Promise.all([loadHistory(),onSaved()]);if(pdf)await download(analysis,detailedPDF);
    }catch(e){setError(e instanceof Error?e.message:'No se pudo guardar o descargar.');}finally{setBusy(false);}
  }
  async function open(id:string,pdf=false){
    setBusy(true);setError('');setNotice('');
    try{const res=await fetch(`/api/sale-cost-analyses?id=${encodeURIComponent(id)}`,{cache:'no-store'});const body=await res.json();if(!res.ok)throw new Error(body.error);
      const analysis=validateSaleAnalysis(body.analysis);if(pdf)await download(analysis);else{setDraft({...analysis,lines:analysis.lines.map(toFields),expenses:analysis.expenses.map(toFields)});setDirty(false);}}
    catch(e){setError(e instanceof Error?e.message:'No se pudo abrir.');}finally{setBusy(false);}
  }
  // A partial live preview still treats empty numeric fields as unknown, never as zero.
  const partial=draft?{...draft,lines:draft.lines.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,['pack','qty','buy','sell','buy_vat','sell_vat','credit','extra'].includes(k)?v.trim()===''?null:Number(v.replace(',','.')):v]))),
    expenses:draft.expenses.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,['net','vat','credit'].includes(k)?v.trim()===''?null:Number(v.replace(',','.')):v])))} as SaleAnalysis:null;
  const validPreview=partial&&partial.lines.length>0&&partial.lines.every(r=>r.qty>0&&r.pack>0&&r.extra!==null&&[r.pack,r.qty,r.buy,r.sell,r.buy_vat,r.sell_vat,r.credit,r.extra].every(n=>n===null||Number.isFinite(n)&&n>=0)&&[r.buy_vat,r.sell_vat,r.credit].every(n=>n===null||n<=100))&&partial.expenses.every(e=>[e.net,e.vat,e.credit].every(n=>n===null||Number.isFinite(n)&&n>=0)&&(e.credit===null||e.credit<=100));
  const totals=validPreview?analysisTotals(partial!):null;
  const filtered=history.filter(h=>`${h.invoice} ${h.purchase_order} ${h.customer}`.toLowerCase().includes(filter.toLowerCase()));
  return <section className={styles.panel}>
    <div className={styles.header}><div><h2>Una venta, un informe claro</h2><p>Identifica la factura y su orden de compra. Reúne lo que compraste, a cuánto lo vendes y los gastos de esa operación.</p></div><button disabled={busy||dirty} title={dirty?'Guarda o descarta los cambios primero':''} onClick={()=>{setDraft(fresh());setDirty(false);setError('');setNotice('');}}>+ Nueva venta</button></div>
    {error&&<p className={styles.error} role="alert">{error}</p>}{notice&&<p className={styles.success} role="status">{notice}</p>}
    {draft&&<form onSubmit={e=>{e.preventDefault();void save();}}><fieldset disabled={busy}>
      <InvoiceImporter key={draft.id} draft={draft} disabled={busy} onApply={next=>{
        const addedSale=next.sources?.find(s=>s.mode==='venta'&&s.document.documentType==='factura'&&!draft.sources?.some(old=>old.hash===s.hash));
        change({...draft,...next,...(addedSale?{stage:'realizada' as const}:{})});
      }}/>
      <h3 className={styles.sectionTitle}>Tu resultado, de un vistazo</h3>
      {totals?<><div className={styles.preview}><div><span>Vendiste sin IVA</span><strong>{money(totals.sell)}</strong></div><div><span>Te costó</span><strong>{money(totals.cost)}</strong></div><div><span>Tu ganancia {draft.stage==='prevista'?'prevista':''}</span><strong className={totals.gain!==null&&totals.gain<0?styles.red:styles.green}>{money(totals.gain)}</strong></div><div><span>Margen</span><strong>{pct(totals.margin)}</strong></div></div>
        <div className={styles.vatSummary}><p>IVA de compras y gastos: <strong>{money(totals.inputVAT)}</strong></p><p>Crédito IVA elegible: <strong>{money(totals.credit)}</strong></p><p>IVA de venta: <strong>{money(totals.outputVAT)}</strong></p><p>Diferencia estimada: <strong>{money(totals.vatBalance)}</strong></p></div>
        {totals.issues.length>0&&<details className={styles.association}><summary>Faltan datos para completar el informe ({totals.issues.length})</summary><ul>{totals.issues.map((s,i)=><li key={i}>{s}</li>)}</ul><p>Puedes guardar y descargar el informe; esos resultados aparecerán como «Sin datos completos».</p></details>}</>:<p>Agrega productos y valores válidos para ver el resultado.</p>}
      <details className={styles.editorDetails}><summary>Datos de la factura, cliente y fecha</summary>
      <div className={styles.form}>{([['invoice','Factura de venta (ej.: 157)'],['purchase_order','Orden de compra del cliente'],['customer','Cliente / empresa'],['dated','Fecha del análisis']] as const).map(([key,label])=><label key={key}>{label}<input maxLength={300} type={key==='dated'?'date':'text'} value={draft[key]} onChange={e=>change({...draft,[key]:e.target.value})}/></label>)}
        <label>Esta operación es<select value={draft.stage} onChange={e=>change({...draft,stage:e.target.value as Draft['stage']})}><option value="prevista">Venta prevista (calcular antes de vender)</option><option value="realizada">Venta realizada (datos de la operación)</option></select></label>
      </div>
      </details>
      <h3 className={styles.sectionTitle}>Productos: compra y venta</h3><p>Los XML completan los valores. Abre un producto solo si necesitas corregirlo; los precios se muestran sin IVA.</p>
      <div className={styles.actions}><button type="button" className={styles.secondary} onClick={()=>change({...draft,lines:[...draft.lines,line(draft.dated)]})}>+ Agregar producto</button>
        <select aria-label="Producto del historial" className={styles.sourceSelect} value={source} onChange={e=>setSource(e.target.value)}><option value="">Elegir del historial de precios y proveedores…</option>{records.map(r=><option value={r.id} key={r.id}>{r.product} · {r.supplier} · {r.dated||'sin fecha'}</option>)}</select>
        <button type="button" className={styles.secondary} disabled={!source} onClick={()=>{const r=records.find(r=>r.id===source);if(r){change({...draft,lines:[...draft.lines,{...toFields(r),id:crypto.randomUUID(),qty:'1',unit:r.unit||'unidad',dated:r.dated||draft.dated}]});setSource('');}}}>Agregar seleccionado</button>
      </div>
      {draft.lines.map((r,index)=><article className={styles.lineCard} key={r.id}><details><summary className={styles.productSummary}><strong>{r.product||`Producto ${index+1}`}</strong><span>{r.qty||'?'} × compra {r.buy?money(Number(r.buy.replace(',','.'))):'pendiente'} → venta {r.sell?money(Number(r.sell.replace(',','.'))):'pendiente'}</span><small>{r.supplier||'Falta factura de compra'} · Ganancia: {totals?money(totals.lines[index].gain):'pendiente'} · Editar</small></summary><div className={styles.lineHeading}><button type="button" className={styles.secondary} onClick={()=>change({...draft,lines:draft.lines.filter((_,i)=>i!==index)})}>Quitar producto {index+1}</button></div>
        <div className={styles.form}>{inputRow(index,'product','Producto',false,true)}{inputRow(index,'supplier','Proveedor / lugar de compra')}{inputRow(index,'supplier_ruc','RUC del proveedor')}{inputRow(index,'reference','Factura o proforma de compra')}
          {inputRow(index,'qty','Cantidad destinada a esta venta',true,true)}{inputRow(index,'buy','Compra por presentación · sin IVA',true)}{inputRow(index,'sell','Venta por presentación · sin IVA',true)}
          {inputRow(index,'buy_vat','IVA compra (%)',true)}{inputRow(index,'sell_vat','IVA venta (%)',true)}{inputRow(index,'credit','Crédito IVA elegible (%)',true)}
        </div><details><summary>Especificaciones, presentación y costos por producto</summary><div className={styles.form}>{inputRow(index,'details','Especificaciones')}{inputRow(index,'unit','Unidad base',false,true)}{inputRow(index,'pack','Contenido por presentación',true,true)}{inputRow(index,'dated','Fecha de compra / precio')}{inputRow(index,'extra','Otros costos netos por presentación',true)}</div></details>
        {totals&&<p className={styles.lineResult}>Venta neta: {money(totals.lines[index].sell)} · Costo: {money(totals.lines[index].cost)} · Ganancia del producto: <strong>{money(totals.lines[index].gain)}</strong> · Aumento: {pct(totals.lines[index].markup)}</p>}
      </details></article>)}
<details className={styles.editorDetails} open={draft.expenses.length>0||undefined}><summary>Gastos adicionales · {draft.expenses.length?`${draft.expenses.length} registrados`:'Sin gastos'}</summary><p>Agrega envío, embalaje o transporte solo cuando corresponda a esta venta.</p>
      <button type="button" className={styles.secondary} onClick={()=>change({...draft,expenses:[...draft.expenses,{id:crypto.randomUUID(),description:'',supplier:'',reference:'',net:'',vat:'',credit:''}]})}>+ Agregar gasto</button>
      {draft.expenses.map((r,index)=><article className={styles.lineCard} key={r.id}><div className={styles.lineHeading}><strong>Gasto {index+1}</strong><button type="button" className={styles.secondary} onClick={()=>change({...draft,expenses:draft.expenses.filter((_,i)=>i!==index)})}>Quitar gasto {index+1}</button></div><div className={styles.form}>
        {([['description','Concepto (envío, embalaje…)'],['supplier','Proveedor del gasto'],['reference','Comprobante del gasto'],['net','Valor sin IVA'],['vat','IVA en dólares'],['credit','Crédito IVA elegible (%)']] as const).map(([key,label])=><label key={key}>{label}<input value={r[key]} maxLength={400} required={key==='description'} inputMode={['net','vat','credit'].includes(key)?'decimal':undefined}
          onChange={e=>change({...draft,expenses:draft.expenses.map((expense,i)=>i===index?{...expense,[key]:e.target.value}:expense)})}/></label>)}
      </div></article>)}
      </details><details className={styles.editorDetails}><summary>Ayuda con IVA y crédito tributario</summary><p className={styles.note}>En impuestos, vacío significa desconocido; escribe 0 cuando confirmes que no hay IVA. El porcentaje de crédito es 100 si todo el IVA registrado es elegible, 0 si no es recuperable, o el porcentaje documentado correspondiente.</p></details>
      <details className={styles.editorDetails}><summary>Agregar una nota al informe</summary><label>Notas de la operación<textarea rows={3} value={draft.notes} maxLength={4000} onChange={e=>change({...draft,notes:e.target.value})}/></label>
      </details><label className={styles.checkLine}><input type="checkbox" checked={detailedPDF} onChange={e=>setDetailedPDF(e.target.checked)}/>Incluir anexos y detalle completo en el PDF (más páginas)</label><p className={styles.note}>El PDF normal es un resumen claro; una venta sencilla cabe en una hoja.</p>
      <div className={styles.actions}><button disabled={busy}>Guardar venta</button><button type="button" disabled={busy} onClick={()=>void save(true)}>Guardar y descargar PDF</button><button type="button" disabled={busy} className={styles.secondary} onClick={()=>{setDraft(null);setDirty(false);setNotice('');setError('');}}>Cerrar / descartar cambios</button></div>
      <p className={styles.note}>{dirty?'Tienes cambios sin guardar. ':''}Al guardar una factura XML de venta como realizada, HST la enlaza con Ventas y cobros. Las facturas XML de compra se comparten con Compras y pagos como pendientes, sin marcar pagos. Este informe no emite una factura al SRI ni registra cobros o pagos.</p>
    </fieldset></form>}
    <h3 className={styles.sectionTitle}>Informes guardados por venta</h3><label>Buscar por factura, orden de compra o cliente<input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Factura 157, OC…"/></label>
    {loading?<p role="status">Cargando ventas…</p>:filtered.length===0?<p className={styles.note}>Todavía no hay informes para esta búsqueda. Usa «Nueva venta» para preparar el primero.</p>:<div className={styles.tableWrap}><table><thead><tr><th>Factura</th><th>Orden de compra</th><th>Cliente</th><th>Fecha y tipo</th><th>Informe</th></tr></thead><tbody>{filtered.map(h=><tr key={h.id}><td><strong>{h.invoice||'Sin número'}</strong><small>{h.account_sale_id||h.legacy_sale_id?'Enlazada con Ventas y cobros':'Informe independiente'}</small></td><td>{h.purchase_order||'No indicada'}</td><td>{h.customer||'No indicado'}</td><td>{h.dated}<small>{h.stage==='prevista'?'Prevista':'Realizada'}</small></td><td><button type="button" className={styles.secondary} disabled={busy||dirty} onClick={()=>void open(h.id)}>Abrir / editar</button><button type="button" disabled={busy} onClick={()=>void open(h.id,true)}>Descargar PDF</button></td></tr>)}</tbody></table></div>}
    <button type="button" disabled={loading||busy} className={styles.secondary} onClick={()=>void loadHistory()}>Actualizar informes</button>
  </section>;
}


