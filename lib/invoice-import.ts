import { z } from 'zod';
import { productKey, unitKey } from './product-pricing';

const text=z.string().max(400).nullable();
const amount=z.number().min(0).max(1e9).nullable();
export const invoiceSchema=z.object({
  documentType:z.enum(['factura','proforma','listado','otro']),number:text,issued:text,purchaseOrder:text,currency:text,
  issuer:z.object({name:text,ruc:text}),customer:z.object({name:text,ruc:text}),
  subtotal:amount,vatTotal:amount,total:amount,
  taxes:z.array(z.object({rate:z.number().min(0).max(100).nullable(),base:amount,amount})).max(10),
  items:z.array(z.object({code:text,name:z.string().min(1).max(400),description:text,
    quantity:z.number().positive().max(1e9).nullable(),unitPrice:amount,discount:amount,lineNet:amount,
    vatRate:z.number().min(0).max(100).nullable(),vatAmount:amount,presentation:text,
    baseUnit:text,pack:z.number().positive().max(1e9).nullable(),confidence:z.number().min(0).max(1),
  })).max(200),warnings:z.array(z.string().max(400)).max(30),
});
export type ExtractedInvoice=z.infer<typeof invoiceSchema>;
export type ImportMode='venta'|'compra'|'gasto';
export type InvoiceSource={hash:string;fileName:string;mode:ImportMode;document:ExtractedInvoice};
export const sourceSchema=z.object({hash:z.string().regex(/^[a-f0-9]{64}$/),fileName:z.string().max(200),mode:z.enum(['venta','compra','gasto']),document:invoiceSchema});
export type PricingFields=Record<string,string>;
export type ImportDraft={invoice:string;purchase_order:string;customer:string;dated:string;lines:PricingFields[];expenses:PricingFields[];sources?:InvoiceSource[]};
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const value=(n:number|null)=>n===null?'':String(n);
export function checkedInvoice(input:unknown):ExtractedInvoice {
  const invoice=invoiceSchema.parse(input);const warnings=[...invoice.warnings];
  if(invoice.issued&&(!/^\d{4}-\d{2}-\d{2}$/.test(invoice.issued)||!Number.isFinite(Date.parse(invoice.issued))||new Date(invoice.issued).toISOString().slice(0,10)!==invoice.issued)){warnings.push('Revisa la fecha del comprobante.');invoice.issued=null;}
  if(invoice.currency&&!['USD','DOLAR','DÓLAR','DOLARES','DÓLARES','DOLLAR'].includes(invoice.currency.toUpperCase()))warnings.push('La moneda del documento no es USD. No se realizará conversión automática.');
  if(!invoice.currency)warnings.push('La moneda no se pudo leer. Confirma que los importes están en USD antes de aplicarlos.');
  const known=invoice.items.every(i=>i.lineNet!==null);
  const lineSum=known?round(invoice.items.reduce((n,i)=>n+i.lineNet!,0)):null;
  if(invoice.subtotal!==null&&lineSum!==null&&Math.abs(invoice.subtotal-lineSum)>.03)warnings.push('El subtotal no coincide con la suma de los productos leídos. Revisa si faltan líneas, descuentos u otros impuestos.');
  if(invoice.total!==null&&invoice.subtotal!==null&&invoice.vatTotal!==null&&Math.abs(invoice.total-invoice.subtotal-invoice.vatTotal)>.03)warnings.push('El total no coincide con subtotal más IVA; revisa otros impuestos, propinas o cargos.');
  const uniform=invoice.taxes.length===1&&invoice.taxes[0].rate!==null&&invoice.subtotal!==null&&invoice.taxes[0].base!==null&&Math.abs(invoice.taxes[0].base-invoice.subtotal)<.03&&lineSum!==null&&Math.abs(lineSum-invoice.subtotal)<.03?invoice.taxes[0]:null;
  invoice.items=invoice.items.map((i,index)=>{
    if(i.quantity===null||i.confidence<.8)warnings.push(`Producto ${index+1}: revisa la cantidad o la lectura antes de aplicarla.`);
    if(i.unitPrice!==null&&i.quantity!==null&&i.lineNet!==null&&i.discount!==null&&Math.abs(i.unitPrice*i.quantity-i.discount-i.lineNet)>.03)warnings.push(`Producto ${index+1}: revisa precio, descuento y total de la línea.`);
    const vatRate=i.vatRate??uniform?.rate??null;
    if(i.lineNet!==null&&i.vatAmount!==null&&vatRate!==null&&Math.abs(round(i.lineNet*vatRate/100)-i.vatAmount)>.03)warnings.push(`Producto ${index+1}: el IVA leído no coincide con su base y tarifa.`);
    return {...i,vatRate};
  });
  return {...invoice,warnings:[...new Set(warnings)].slice(0,30)};
}
export function suggestedTarget(item:ExtractedInvoice['items'][number],lines:PricingFields[],mode:ImportMode){
  const key=productKey(item.name,item.description||'');
  const matches=lines.filter(r=>productKey(r.product,r.details)===key&&
    unitKey(r.unit)===unitKey(item.baseUnit||'unidad')&&
    (mode==='compra'?!r.buy&&!r.supplier:!r.sell));
  return matches.length===1?matches[0].id:'';
}
export function applyInvoice<T extends ImportDraft>(draft:T,source:InvoiceSource,selections:{index:number;target:string}[],replaceHeader:boolean):T{
  if(draft.sources?.some(s=>s.hash===source.hash&&s.mode===source.mode))throw new Error('Este archivo ya fue aplicado a esta venta. Edita los datos existentes para evitar duplicarlos.');
  if((draft.sources?.length||0)>=20)throw new Error('Se admiten hasta 20 comprobantes por venta.');
  const doc=checkedInvoice(source.document);
  if(!doc.currency)throw new Error('Confirma que los importes están en USD antes de aplicarlos.');
  if(doc.documentType==='otro')throw new Error('El documento no se identificó como factura o proforma. Revisa el archivo.');
  if(doc.currency&&!['USD','DOLAR','DÓLAR','DOLARES','DÓLARES','DOLLAR'].includes(doc.currency.toUpperCase()))throw new Error('Confirma manualmente la conversión a USD antes de registrar estos importes.');
  const next={...draft,lines:draft.lines.map(r=>({...r})),expenses:draft.expenses.map(r=>({...r})),sources:[...(draft.sources||[]),{...source,document:doc}]};
  if(source.mode==='gasto'){
    next.expenses.push({id:crypto.randomUUID(),description:doc.items.map(i=>i.name).join(', ').slice(0,400)||'Gasto del comprobante',supplier:doc.issuer.name||'',reference:doc.number||'',net:value(doc.subtotal),vat:value(doc.vatTotal),credit:''});
    return next;
  }
  if(!selections.length){if(source.mode==='compra')return next;throw new Error('Selecciona al menos un producto.');}
  const targets=selections.map(s=>s.target).filter(Boolean);if(new Set(targets).size!==targets.length)throw new Error('No asignes dos productos distintos a la misma línea; sepáralos para conservar sus costos.');
  if(source.mode==='venta')for(const [key,incoming] of [['invoice',doc.number],['purchase_order',doc.purchaseOrder],['customer',doc.customer.name],['dated',doc.issued]] as const){if(incoming&&(replaceHeader||!next[key]))next[key]=incoming;}
  for(const {index,target} of selections){
    const item=doc.items[index];if(!item)throw new Error('Producto seleccionado inválido.');
    const position=target?next.lines.findIndex(r=>r.id===target):-1;if(target&&position<0)throw new Error('La línea de destino ya no existe.');
    const existing=position>=0?next.lines[position]:null;
    const netUnit=item.lineNet!==null&&item.quantity?Number((item.lineNet/item.quantity).toFixed(4)):item.discount===0?item.unitPrice:null;
    if(existing&&unitKey(existing.unit)!==unitKey(item.baseUnit||'unidad'))throw new Error(`Revisa la unidad de «${item.name}». Agrégalo como línea nueva si la presentación es distinta.`);
    const factor=existing?Number(existing.pack)/(item.pack??1):1;
    if(!Number.isFinite(factor)||factor<=0)throw new Error(`Completa el contenido por presentación de «${item.name}» antes de asociarlo.`);
    const convertedUnit=netUnit===null?null:Number((netUnit*factor).toFixed(4));
    const convertedQty=item.quantity===null?null:Number((item.quantity/factor).toFixed(4));
    const row:PricingFields=existing?{...existing}:{id:crypto.randomUUID(),product:item.name,details:item.description||'',supplier:'',reference:'',dated:doc.issued||draft.dated,
      qty:value(item.quantity),unit:item.baseUnit||'unidad',pack:value(item.pack??1),buy:'',sell:'',buy_vat:'',sell_vat:'',credit:'',extra:'0',availability:'desconocida',status:'oferta',group_key:''};
    if(source.mode==='compra')Object.assign(row,{supplier:doc.issuer.name||'',supplier_ruc:doc.issuer.ruc||'',reference:doc.number||'',dated:doc.issued||draft.dated,buy:value(convertedUnit),buy_vat:value(item.vatRate),credit:''});
    else Object.assign(row,{sell:value(convertedUnit),sell_vat:value(item.vatRate),qty:value(convertedQty)});
    if(position>=0)next.lines[position]=row;else next.lines.push(row);
  }
  return next;
}
// Native SRI XML supplies exact fields without an AI request or OCR ambiguity.
export function readSriXML(xml:string):ExtractedInvoice {
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('El XML contiene declaraciones no admitidas.');
  const parse=(s:string)=>{const d=new DOMParser().parseFromString(s,'application/xml');if(d.querySelector('parsererror'))throw new Error('No se pudo leer el XML.');return d;};
  let root=parse(xml);const all=(node:Element|Document,name:string)=>Array.from(node.getElementsByTagName('*')).filter(el=>el.localName===name);const first=(node:Element|Document,name:string)=>all(node,name)[0]||null;
  const embedded=all(root,'comprobante');if(embedded.length>1)throw new Error('Sube un comprobante XML por archivo.');if(embedded[0])root=parse(embedded[0].textContent||'');
  const invoice=first(root,'factura');if(!invoice)throw new Error('Solo se admiten XML de factura del SRI.');
  const get=(node:Element|Document,query:string)=>first(node,query)?.textContent?.trim()||null;
  const number=(s:string|null)=>s!==null&&/^\d+(?:\.\d+)?$/.test(s)?Number(s):null;
  const issuer=first(invoice,'infoTributaria')!,info=first(invoice,'infoFactura')!;if(!issuer||!info)throw new Error('La factura XML no contiene los datos esperados.');
  const issuerName=get(issuer,'razonSocial'),issuerRuc=get(issuer,'ruc');if(!issuerName||!issuerRuc)throw new Error('No se pudieron extraer el nombre y RUC del proveedor desde el XML. Verifica que sea el XML autorizado del SRI.');
  const taxes=all(info,'totalImpuesto').filter(t=>get(t,'codigo')==='2').map(t=>({rate:number(get(t,'tarifa')),base:number(get(t,'baseImponible')),amount:number(get(t,'valor'))}));
  const vatKnown=taxes.every(t=>t.amount!==null);
  const date=get(info,'fechaEmision');const parts=date?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const items=all(invoice,'detalle').map(r=>{
    const tax=all(r,'impuesto').find(t=>get(t,'codigo')==='2');
    return {code:get(r,'codigoPrincipal'),name:get(r,'descripcion')||'Producto sin descripción',description:null,quantity:number(get(r,'cantidad')),unitPrice:number(get(r,'precioUnitario')),discount:number(get(r,'descuento')),lineNet:number(get(r,'precioTotalSinImpuesto')),vatRate:tax?number(get(tax,'tarifa')):null,vatAmount:tax?number(get(tax,'valor')):null,presentation:null,baseUnit:null,pack:null,confidence:1};
  });
  const extra=all(invoice,'campoAdicional').find(e=>/orden.*compra|^oc$/i.test(e.getAttribute('nombre')||''));
  return checkedInvoice({documentType:'factura',number:[get(issuer,'estab'),get(issuer,'ptoEmi'),get(issuer,'secuencial')].filter(Boolean).join('-')||null,issued:parts?`${parts[3]}-${parts[2]}-${parts[1]}`:null,purchaseOrder:extra?.textContent||null,currency:get(info,'moneda'),issuer:{name:issuerName,ruc:issuerRuc},customer:{name:get(info,'razonSocialComprador'),ruc:get(info,'identificacionComprador')},subtotal:number(get(info,'totalSinImpuestos')),vatTotal:taxes.length&&vatKnown?round(taxes.reduce((n,t)=>n+t.amount!,0)):null,total:number(get(info,'importeTotal')),taxes,items,warnings:[]});
}

