import { applyInvoice, type ImportDraft, type InvoiceSource } from './invoice-import';
import { productMatchScore, unitKey } from './product-pricing';

export type PurchaseMatch = { source:number; index:number; target:string; reason:string; expense?:boolean };
const identity=(s:InvoiceSource)=>s.document.number&&s.document.issuer.ruc?`${s.mode}:${s.document.issuer.ruc}:${s.document.number}`:null;
const deliveryCharge=(item:InvoiceSource['document']['items'][number])=>/\b(?:servicio\s+de\s+)?(?:distribucion|envio|flete|transporte|despacho|mensajeria|delivery)\b/.test(`${item.name} ${item.description||''}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
export function duplicateInvoice(a:InvoiceSource,b:InvoiceSource){return a.mode===b.mode&&(a.hash===b.hash||!!identity(a)&&identity(a)===identity(b));}
export function purchaseMatches(draft:ImportDraft,sources:InvoiceSource[]):PurchaseMatch[]{
  const sale=draft.sources?.find(s=>s.mode==='venta');
  if(!sale||!draft.lines.length)throw new Error('Primero carga el XML de tu factura de venta.');
  const matches:PurchaseMatch[]=[];
  sources.forEach((source,s)=>{
    if(source.mode!=='compra')throw new Error('Selecciona XML de facturas de compra.');
    if(draft.sources?.some(old=>duplicateInvoice(old,source))||sources.slice(0,s).some(old=>duplicateInvoice(old,source)))throw new Error(`La factura ${source.document.number||source.fileName} ya fue cargada. No se duplicó.`);
    if(sale.document.issuer.ruc&&source.document.customer.ruc!==sale.document.issuer.ruc)throw new Error(`La compra ${source.document.number||source.fileName} no está emitida al RUC de la empresa que realizó la venta.`);
    source.document.items.forEach((item,index)=>{
      if(deliveryCharge(item)){
        const valid=item.quantity!==null&&item.lineNet!==null&&item.confidence>=.8&&source.document.warnings.length===0;
        matches.push({source:s,index,target:valid?'__expense__':'',expense:valid,reason:valid?'Cargo de envío/distribución: se registrará como gasto de esta venta.':'Cargo detectado; revisa la cantidad o el subtotal antes de aplicarlo.'});
        return;
      }
      const candidates=draft.lines.filter(r=>!r.buy&&!r.supplier&&Number(r.pack)>0&&(!item.baseUnit||unitKey(r.unit)===unitKey(item.baseUnit)))
        .map(row=>({row,score:productMatchScore(row.product,row.details,item.name,item.description||'')}))
        .filter(candidate=>candidate.score>=.68).sort((a,b)=>b.score-a.score);
      const valid=item.quantity!==null&&item.lineNet!==null&&item.vatRate!==null&&item.confidence>=.8&&source.document.warnings.length===0;
      const uniqueBest=candidates.length===1||(candidates.length>1&&candidates[0].score-candidates[1].score>=.12);
      const target=valid&&uniqueBest?candidates[0].row.id:'';
      matches.push({source:s,index,target,reason:!valid?'Faltan cantidad, total neto o tarifa IVA.':target?'Nombre y especificaciones similares.':candidates.length?'Hay varias coincidencias parecidas; elige la correcta.':'Sin coincidencia probable pendiente de costo.'});
    });
  });
  // Two supplier invoices (or two source rows) cannot silently choose the cost of one sale row.
  const counts=new Map<string,number>();for(const m of matches)if(m.target&&!m.expense)counts.set(m.target,(counts.get(m.target)||0)+1);
  return matches.map(m=>m.target&&counts.get(m.target)!>1?{...m,target:'',reason:'Varias compras corresponden al mismo producto; elige cuál utilizar.'}:m);
}
export function applyPurchases<T extends ImportDraft>(draft:T,sources:InvoiceSource[],matches:PurchaseMatch[],credit:''|'0'|'100'):T{
  // Revalidate identity and ownership against the latest draft before changing any field.
  purchaseMatches(draft,sources);
  const chosen=matches.filter(m=>m.target);
  if(!chosen.length)throw new Error('Asocia al menos un producto de compra con una línea de venta.');
  const productChosen=chosen.filter(m=>!m.expense);
  if(new Set(productChosen.map(m=>m.target)).size!==productChosen.length)throw new Error('Dos compras están asignadas al mismo producto. Elige una o divide la línea de venta antes de continuar.');
  const seen=new Set<string>();
  for(const m of chosen){
    const source=sources[m.source];const item=source?.document.items[m.index];if(m.expense){if(!item||item.lineNet===null||seen.has(`${m.source}:${m.index}`))throw new Error('Revisa el cargo de envío detectado en la factura.');seen.add(`${m.source}:${m.index}`);continue;}const row=draft.lines.find(r=>r.id===m.target);
    if(!item||!row||seen.has(`${m.source}:${m.index}`))throw new Error('Asociación inválida o duplicada.');seen.add(`${m.source}:${m.index}`);
    if(row.buy||row.supplier)throw new Error('La línea ya tiene una compra. Edita o divide esa línea para conservar el costo anterior.');
    if(item.quantity===null||item.lineNet===null||item.vatRate===null)throw new Error('Completa cantidad, total neto e IVA del producto antes de asociarlo.');
    const bought=item.quantity*(item.pack??1),sold=Number(row.qty)*Number(row.pack);
    if(!Number.isFinite(sold)||sold<=0||sold>bought+.00001)throw new Error(`La compra de «${item.name}» no cubre la cantidad vendida. Divide la venta entre las compras correspondientes.`);
  }
  let next=draft;
  sources.forEach((source,s)=>{
    const sourceMatches=chosen.filter(m=>m.source===s);
    const selections=sourceMatches.filter(m=>!m.expense).map(m=>({index:m.index,target:m.target}));
    if(sourceMatches.length)next=applyInvoice(next,source,selections,false);
  });
  const expenses=chosen.filter(m=>m.expense).map(m=>{const source=sources[m.source],item=source.document.items[m.index];return {id:crypto.randomUUID(),description:`Envío / distribución · ${item.name}`,supplier:source.document.issuer.name||'',reference:source.document.number||'',net:item.lineNet===null?'':String(item.lineNet),vat:item.vatAmount===null?'':String(item.vatAmount),credit};});
  const ids=new Set(productChosen.map(m=>m.target));
  return {...next,lines:next.lines.map(r=>ids.has(r.id)?{...r,credit}:r),expenses:[...next.expenses,...expenses]};
}


