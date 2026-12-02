"use client";
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { candidates, comparable, pricing, productKey, rememberedGroups, type PriceRecord } from '@/lib/product-pricing';
import { similarity, productTerms } from '@/lib/supplier-proformas';
import { ecuadorDate, money } from '@/lib/accounting';
import styles from './pricing.module.css';
import SaleAnalysisPanel from './sale-analysis-panel';

type Draft = Record<string,string>;
const blank = ():Draft => ({id:crypto.randomUUID(),product:'',details:'',supplier:'',reference:'',dated:ecuadorDate(),unit:'unidad',pack:'1',qty:'1',buy:'',sell:'',buy_vat:'',sell_vat:'',credit:'',extra:'0',availability:'desconocida',status:'oferta',group_key:''});
const pct = (n:number|null) => n === null ? 'Sin datos' : `${n.toFixed(2)} %`;
const labels:Record<string,string> = {product:'Nombre del producto',details:'Material, clase, marca u otras especificaciones',supplier:'Proveedor / lugar de compra',reference:'Factura o proforma',dated:'Fecha del precio',unit:'Unidad de comparación (unidad, kg, litro…)',pack:'Contenido de cada presentación',qty:'Cantidad de presentaciones',buy:'Precio de compra por presentación · sin IVA',sell:'Precio de venta por presentación · sin IVA',buy_vat:'IVA de compra (%)',sell_vat:'IVA de venta (%)',credit:'IVA de compra elegible como crédito (%)',extra:'Envío y otros costos por presentación · costo neto'};

export default function CostsPage() {
  const [records,setRecords] = useState<PriceRecord[]>([]);
  const [draft,setDraft] = useState<Draft|null>(null);
  const [query,setQuery] = useState(''); const [supplier,setSupplier] = useState('');
  const [selected,setSelected] = useState<PriceRecord|null>(null);
  const [busy,setBusy] = useState(true); const [error,setError] = useState(''); const [notice,setNotice] = useState('');
  const [tab,setTab] = useState<'historial'|'comparar'>('historial');
  const [showSales,setShowSales] = useState(true);
  async function load() {
    setBusy(true); setError('');
    try {
      const all:PriceRecord[]=[];
      for(let page=0;;page++) {
        const response = await fetch(`/api/product-pricing?page=${page}`,{cache:'no-store'});
        const body = await response.json(); if(!response.ok) throw new Error(body.error);
        all.push(...body.records); if(!body.more) break;
      }
      setRecords(rememberedGroups(all));
    } catch(e) {setError(e instanceof Error ? e.message : 'No se pudo cargar.');}
    finally {setBusy(false);}
  }
  useEffect(()=>{void load();},[]);
  function edit(row?:PriceRecord) {
    setNotice(''); setError('');
    setDraft(row ? {...Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v===null?'':String(v)])),
      id:row.source === 'registro' ? row.id : crypto.randomUUID()} : blank());
  }
  async function save(e:FormEvent) {
    e.preventDefault(); if(!draft) return; setBusy(true);setError('');
    try {
      const response = await fetch('/api/product-pricing',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(draft)});
      const body=await response.json();if(!response.ok)throw new Error(body.error);
      setDraft(null);setNotice('Registro guardado. Puedes consultarlo al volver a abrir este módulo.');await load();
    } catch(e) {setError(e instanceof Error ? e.message : 'No se pudo guardar.');}
    finally {setBusy(false);}
  }
  const filtered=(query.trim()?candidates(query,records):records).filter(r=>!supplier||r.supplier===supplier);
  const canonical=draft ? productKey(draft.product,draft.details) : '';
  const suggestions=draft ? records.filter(r=>r.group_key!==canonical && similarity(productTerms(`${draft.product} ${draft.details}`),productTerms(`${r.product} ${r.details}`))>=.35)
    .filter((r,i,all)=>all.findIndex(a=>a.group_key===r.group_key)===i).slice(0,12) : [];
  const parsedDraft = draft ? Object.fromEntries(Object.entries(draft).map(([k,v])=>[k,['pack','qty','buy','sell','buy_vat','sell_vat','credit','extra'].includes(k)?v.trim()===''?null:Number(v.replace(',','.')):v])) as PriceRecord : null;
  const preview = parsedDraft && ['pack','qty','buy','sell','buy_vat','sell_vat','credit','extra'].every(k=>parsedDraft[k as keyof PriceRecord]===null||Number.isFinite(parsedDraft[k as keyof PriceRecord])) ? pricing(parsedDraft) : null;
  const equivalent = selected ? records.filter(r=>comparable(selected,r)).sort((a,b)=>a.buy!/a.pack-b.buy!/b.pack) : [];
  return <main className={styles.page}>
    <header className={styles.header}><div><Link href="/">← Contabilidad</Link><p className={styles.eyebrow}>HST GLOBAL STORE</p><h1>Costos y rentabilidad</h1><p>Compra mejor. Define tu precio. Conoce lo que ganas.</p></div>{!showSales&&<button onClick={()=>edit()}>+ Registrar precio</button>}</header>
    <nav className={styles.actions} aria-label="Secciones de costos"><button className={showSales?'':styles.secondary} onClick={()=>setShowSales(true)}>Análisis por venta y PDF</button><button className={!showSales?'':styles.secondary} onClick={()=>setShowSales(false)}>Precios y proveedores</button></nav>
    {error&&showSales&&<p className={styles.error} role="alert">{error}</p>}
    <div hidden={!showSales}><SaleAnalysisPanel records={records} onSaved={load}/></div>
    {!showSales&&<>
    <div className={styles.stats}><article><span>Productos identificados</span><strong>{new Set(records.map(r=>r.group_key)).size}</strong></article><article><span>Proveedores en el historial</span><strong>{new Set(records.map(r=>r.supplier.toLowerCase())).size}</strong></article><article><span>Precios y compras registrados</span><strong>{records.length}</strong></article></div>
    <p className={styles.note}>Este módulo analiza precios en USD. Guardar aquí no genera una factura ni duplica movimientos de caja. Una oferta o precio de venta previsto no es una venta cobrada.</p>
    {error&&<p className={styles.error} role="alert">{error}</p>}{notice&&<p className={styles.success} role="status">{notice}</p>}
    {draft&&<section className={styles.panel}><h2>{records.some(r=>r.id===draft.id)?'Editar registro':'Registrar costo y precio de venta'}</h2>
      <p>Los precios son por presentación, antes de IVA. Ejemplo: caja de 10 → contenido 10, unidad «unidad». Deja los impuestos vacíos si no los conoces; 0 significa confirmado sin impuesto.</p>
      <form onSubmit={save}><div className={styles.form}>{Object.entries(labels).map(([name,label])=><label key={name}>{label}<input value={draft[name]??''} type={name==='dated'?'date':'text'} inputMode={['pack','qty','buy','sell','buy_vat','sell_vat','credit','extra'].includes(name)?'decimal':undefined}
        required={['product','supplier','dated','unit','pack','qty','extra'].includes(name)} maxLength={400}
        onChange={e=>setDraft({...draft,[name]:e.target.value,...(['product','details'].includes(name)?{group_key:''}:{})})}/></label>)}
        <label>Tipo de registro<select value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}><option value="oferta">Oferta / precio previsto</option><option value="compra">Compra realizada</option><option value="venta">Venta realizada (análisis)</option></select></label>
        <label>Disponibilidad a la fecha registrada<select value={draft.availability} onChange={e=>setDraft({...draft,availability:e.target.value})}><option value="desconocida">Sin confirmar</option><option value="disponible">Proveedor indicó disponible</option><option value="no disponible">Proveedor indicó no disponible</option></select></label>
      </div>
      <details className={styles.association}><summary>Asociación del producto · {draft.group_key?'asociación elegida':'automática para equivalencias exactas'}</summary><p>500 ml, 500 cc y quinientos mililitros se reconocen como la misma capacidad. Confirma material, clase, marca y presentación antes de elegir una sugerencia.</p><select aria-label="Asociar producto" value={draft.group_key} onChange={e=>setDraft({...draft,group_key:e.target.value})}><option value="">Usar nombre y especificaciones actuales</option>{suggestions.map(r=><option key={r.group_key} value={r.group_key}>{r.product} · {r.details||'sin especificaciones'}</option>)}{draft.group_key&&!suggestions.some(r=>r.group_key===draft.group_key)&&<option value={draft.group_key}>{draft.group_key}</option>}</select></details>
      {preview&&<div className={styles.preview}><div><span>Aumento sobre compra</span><strong>{pct(preview.markup)}</strong></div><div><span>Ganancia por presentación</span><strong className={preview.gain!==null&&preview.gain<0?styles.red:styles.green}>{money(preview.gain)}</strong></div><div><span>Margen sobre venta</span><strong>{pct(preview.margin)}</strong></div><div><span>Ganancia por cantidad indicada</span><strong>{money(preview.totalGain)}</strong></div></div>}
      <div className={styles.actions}><button disabled={busy}>Guardar registro</button><button type="button" className={styles.secondary} disabled={busy} onClick={()=>setDraft(null)}>Cancelar</button></div></form></section>}
    <section className={styles.panel}><div className={styles.actions}><button className={tab==='historial'?'':styles.secondary} onClick={()=>setTab('historial')}>Historial de precios</button><button className={tab==='comparar'?'':styles.secondary} onClick={()=>setTab('comparar')}>Comparar proveedores</button><button className={styles.secondary} disabled={busy} onClick={()=>void load()}>Actualizar</button></div>
    <div className={styles.filters}><label>Buscar producto<input placeholder="Matraz 500 cc…" value={query} onChange={e=>setQuery(e.target.value)}/></label><label>Proveedor<select value={supplier} onChange={e=>setSupplier(e.target.value)}><option value="">Todos los proveedores</option>{[...new Set(records.map(r=>r.supplier))].sort().map(s=><option key={s}>{s}</option>)}</select></label></div>
    {tab==='comparar'&&<div className={styles.comparison}><h2>{selected?`Comparación: ${selected.product}`:'Elige un producto con el botón «Comparar»'}</h2><p>Solo ordenamos precios con producto asociado, unidad e IVA comparables. La comparación usa precio sin IVA dividido entre contenido. La disponibilidad es histórica y debe reconfirmarse.</p>
      {selected&&equivalent.length===0&&<p>No hay precios comparables completos. Completa unidad, precio e IVA en «Analizar / editar».</p>}
      {equivalent.map((r,i)=><article key={r.id}><strong>{i===0?'↓ Menor precio registrado · ':''}{r.supplier}</strong><span>{money(r.buy!/r.pack)} / {r.unit} sin IVA · {r.dated||'sin fecha'}</span><small>{r.availability} · {r.status}{r.expires?` · vence ${r.expires}`:''}</small></article>)}
    </div>}
    {busy&&<p role="status">Cargando historial…</p>}{!busy&&!filtered.length&&<p>No hay registros para esta búsqueda. Registra el primer precio o importa una proforma desde Cotizaciones.</p>}
    <div className={styles.tableWrap}><table><thead><tr><th>Producto y proveedor</th><th>Compra / venta sin IVA</th><th>Aumento y ganancia</th><th>IVA por presentación</th><th>Acciones</th></tr></thead><tbody>{filtered.map(row=>{const p=pricing(row);return <tr key={row.id}>
      <td><strong>{row.product}</strong><small>{row.details}</small><span>{row.supplier}</span><small>{row.dated||'Fecha no indicada'} · {row.reference} · {row.source}</small><small>{row.availability} · {row.status}{row.expires?` · vence ${row.expires}`:''}</small></td>
      <td><span>Compra: {money(row.buy)}</span><span>Venta: {money(row.sell)}</span><small>{row.pack} {row.unit||'unidad sin confirmar'} / presentación · cantidad {row.qty}</small></td>
      <td><span>Aumento: {pct(p.markup)}</span><strong className={p.gain!==null&&p.gain<0?styles.red:p.gain!==null?styles.green:''}>Ganancia: {money(p.gain)}</strong><small>Margen: {pct(p.margin)} · por cantidad: {money(p.totalGain)}</small></td>
      <td><span>Compra: {money(p.inputVAT)}</span><span>Venta: {money(p.outputVAT)}</span><small>Crédito elegible: {money(p.credit)}</small><strong>Saldo estimado: {money(p.vatBalance)}</strong></td>
      <td><button className={styles.secondary} onClick={()=>edit(row)}>Analizar / editar</button><button className={styles.secondary} onClick={()=>{setSelected(row);setTab('comparar');}}>Comparar</button></td>
    </tr>})}</tbody></table></div>
    <p className={styles.note}>Ganancia = venta sin IVA − compra − IVA no recuperable − costos adicionales. Aumento y margen son porcentajes distintos. El saldo de IVA de esta operación es una estimación, no una declaración: no incorpora retenciones, saldos anteriores ni otras operaciones. Las compras y proformas originales se conservan; analizarlas guarda un registro separado.</p>
    </section>
    </>}
  </main>;
}
