import { checkedInvoice, type ExtractedInvoice } from './invoice-import';

export type TextSpan={text:string;x:number;y:number;width:number;height:number;page:number};
type Column='code'|'name'|'details'|'quantity'|'unitPrice'|'discount'|'lineNet'|'vatRate'|'vatAmount'|'presentation';
const normalized=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[._:/-]/g,' ').replace(/\s+/g,' ').trim();
export function invoiceColumn(s:string):Column|null{
  const n=normalized(s).replace(/\b(?:sin iva|sin impuestos)\b/g,'').trim();
  if(/^(?:cod(?:igo)?(?: principal| auxiliar)?|referencia|ref|sku)$/.test(n))return 'code';
  if(/^detalle adicional$/.test(n))return 'details';
  if(/^(?:producto(?: (?:y )?descripcion)?|descripcion|detalle|concepto)$/.test(n))return 'name';
  if(/^(?:cantidad|cant|qty)$/.test(n))return 'quantity';
  if(/^(?:(?:precio|valor|vr|v|p) )?(?:unitario|unit|u)$/.test(n)||/^precio$/.test(n))return 'unitPrice';
  if(/^(?:descuento|descto|dcto|desc)(?: %)?$/.test(n))return 'discount';
  if(/^(?:(?:precio|valor|vr|v|p) )?total$|^importe$|^subtotal$/.test(n))return 'lineNet';
  if(/^(?:iva|tarifa)(?: %| porcentaje)?$|^% iva$/.test(n))return 'vatRate';
  if(/^(?:valor iva|importe iva|iva valor|iva usd|iva dolares)$/.test(n))return 'vatAmount';
  if(/^(?:unidad(?: presentacion)?|presentacion|medida|u medida)$/.test(n))return 'presentation';
  return null;
}
export function invoiceNumber(raw:string,quantity=false):number|null{
  let s=raw.trim().replace(/^(?:USD|US\$|\$)\s*/i,'').replace(/\s*(?:USD|%|\$)$/i,'').trim();
  if(!s||s==='-'||!/^\d[\d.,]*$/.test(s))return null;
  if(s.includes('.')&&s.includes(',')){const decimal=s.lastIndexOf('.')>s.lastIndexOf(',')?'.':',';s=s.replace(decimal==='.'?/,/g:/\./g,'').replace(',','.');}
  else if((s.match(/[.,]/g)||[]).length>1){if(!/^\d{1,3}(?:[.,]\d{3})+$/.test(s))return null;s=s.replace(/[.,]/g,'');}
  else {if(!quantity&&/^[1-9]\d*[.,]\d{3}$/.test(s))return null;s=s.replace(',','.');}
  const n=Number(s);return Number.isFinite(n)&&n>=0&&n<=1e9?n:null;
}
function splitRow(line:string,delimiter:string){
  if(delimiter==='spaces')return line.trim().split(/\s{2,}/);
  if(delimiter==='|')line=line.trim().replace(/^\|/,'').replace(/\|$/,'');
  const cells:string[]=[];let cell='',quote=false;
  for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quote&&line[i+1]==='"'){cell+='"';i++;}else quote=!quote;}else if(c===delimiter&&!quote){cells.push(cell.trim());cell='';}else cell+=c;}
  cells.push(cell.trim());return cells;
}
const summary=(s:string)=>/^(?:subtotal|total\s+(?:sin|con|documento|factura|a pagar)|importe total|iva\b|valor\s+(?:total|a pagar)|descuento\s+total|forma de pago)/i.test(normalized(s));
export function positionedInvoiceText(spans:TextSpan[]):string{
  const rows:{page:number;y:number;spans:TextSpan[]}[]=[];
  for(const span of [...spans].filter(s=>s.text.trim()).sort((a,b)=>a.page-b.page||a.y-b.y||a.x-b.x)){
    let row=rows.at(-1);if(!row||row.page!==span.page||Math.abs(row.y-span.y)>Math.max(2,Math.min(span.height*.3,3.5))){row={page:span.page,y:span.y,spans:[]};rows.push(row);}row.spans.push(span);
  }
  const lines:string[]=[];
  const plain=(row:typeof rows[number])=>{const cells:{text:string;x:number;width:number}[]=[];for(const s of row.spans.sort((a,b)=>a.x-b.x)){const prev=cells.at(-1);if(prev&&s.x-prev.x-prev.width<3){prev.text+=` ${s.text}`;prev.width=Math.max(prev.width,s.x+s.width-prev.x);}else cells.push({text:s.text,x:s.x,width:s.width});}return cells.map(c=>c.text).join('\t');};
  for(let i=0;i<rows.length;i++){
    const row=rows[i];if(i&&row.page!==rows[i-1].page)lines.push(`--- Página ${row.page} ---`);
    // Fiscal RIDE headers often span 2-3 baselines. Read them as one band.
    let end=i;
    const complete=()=>{const roles=rows.slice(i,end+1).flatMap(r=>r.spans).map(s=>invoiceColumn(s.text));return roles.includes('name')&&roles.includes('quantity')&&(roles.includes('unitPrice')||roles.includes('lineNet'));};
    while(!complete()&&end+1<rows.length&&rows[end+1].page===row.page&&rows[end+1].y-row.y<=12)end++;
    while(complete()&&end+1<rows.length&&rows[end+1].page===row.page&&rows[end+1].y-row.y<=12&&rows[end+1].spans.every(s=>/^(principal|auxiliar|subsidio|unitario|precio|total|detalle|adicional)$/i.test(s.text.trim())))end++;
    const band=rows.slice(i,end+1).flatMap(r=>r.spans),roles=band.map(s=>invoiceColumn(s.text));
    if(!roles.includes('name')||!roles.includes('quantity')||!roles.includes('unitPrice')&&!roles.includes('lineNet')){lines.push(plain(row));continue;}
    const groups:{center:number;spans:TextSpan[]}[]=[];
    for(const span of band){const center=span.x+span.width/2;const group=groups.find(g=>Math.abs(g.center-center)<12);if(group)group.spans.push(span);else groups.push({center,spans:[span]});}
    const headers=groups.sort((a,b)=>a.center-b.center).map(g=>({center:g.center,text:g.spans.sort((a,b)=>a.y-b.y).map(s=>s.text).join(' ')}));
    const numeric=(s:string)=>['code','quantity','unitPrice','discount','lineNet','vatRate','vatAmount'].includes(invoiceColumn(s)||'');
    const cuts=headers.slice(1).map((h,j)=>{const prev=headers[j],gap=h.center-prev.center,left=j?prev.center-headers[j-1].center:gap,right=headers[j+2]?headers[j+2].center-h.center:gap;return numeric(prev.text)?prev.center+Math.min(gap,left)/2:numeric(h.text)?h.center-Math.min(gap,right)/2:(prev.center+h.center)/2;});
    const column=(x:number)=>cuts.filter(c=>x>=c).length;
    const qtyColumn=headers.findIndex(h=>invoiceColumn(h.text)==='quantity');
    let stop=end+1;while(stop<rows.length&&rows[stop].page===row.page&&!rows[stop].spans.some(s=>summary(s.text)))stop++;
    const data=rows.slice(end+1,stop).flatMap(r=>r.spans);
    const anchors=data.filter(s=>column(s.x+s.width/2)===qtyColumn&&invoiceNumber(s.text,true)!==null).sort((a,b)=>a.y-b.y);
    if(!anchors.length){lines.push(plain(row));continue;}
    lines.push(headers.map(h=>h.text).join('\t'));
    const table=anchors.map(()=>headers.map(()=>[] as TextSpan[]));
    for(const span of data){let anchor=0;for(let a=1;a<anchors.length;a++)if(Math.abs(span.y-anchors[a].y)<Math.abs(span.y-anchors[anchor].y))anchor=a;const c=column(span.x+Math.min(span.width/2,3));table[anchor][c].push(span);}
    for(const cells of table)lines.push(cells.map(c=>c.sort((a,b)=>a.y-b.y||a.x-b.x).map(s=>s.text).join(' ')).join('\t'));
    i=stop-1;
  }
  return lines.join('\n');
}
export function parseInvoiceText(text:string):ExtractedInvoice{
  if(text.length>500_000)throw new Error('El texto es demasiado extenso. Divide el documento en partes.');
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).map(s=>s.replace(/\u00a0/g,' ').trimEnd()).filter(s=>s.trim()&&!/^```/.test(s.trim()));
  const raw=lines.join('\n');const warnings=['Lectura automática por etiquetas y columnas. Revisa los datos antes de aplicarlos; los campos no reconocidos quedan vacíos.'];
  let columns:(Column|null)[]|null=null,headerTexts:string[]=[],delimiter='\t';const items:ExtractedInvoice['items']=[];
  for(const line of lines){
    if(/^--- Página \d+ ---$/.test(line)){columns=null;continue;}
    let found=false;
    for(const d of ['\t',';','|',',','spaces']){const cells=splitRow(line,d),roles=cells.map(invoiceColumn);if(roles.includes('name')&&roles.includes('quantity')&&(roles.includes('unitPrice')||roles.includes('lineNet'))){columns=roles;headerTexts=cells;delimiter=d;found=true;break;}}
    if(found)continue;
    if(!columns)continue;if(summary(line)){columns=null;continue;}
    if(/^\s*[:| -]+\s*$/.test(line))continue;
    const cells=splitRow(line,delimiter);const at=(role:Column)=>columns!.map((r,i)=>r===role?cells[i]||'':'').find(s=>s.trim())||'';
    const name=at('name').trim();const qty=invoiceNumber(at('quantity'),true);
    if(qty===null){const prev=items.at(-1);if(prev&&name&&cells.length<=columns.length&&!/factura|ruc|fecha|autorizacion/i.test(name)){prev.description=[prev.description,name].filter(Boolean).join(' ').slice(0,400);if(at('code'))prev.code=[prev.code,at('code')].filter(Boolean).join(' ').slice(0,400);}continue;}
    if(!name||qty<=0){warnings.push('Se encontró una fila que requiere revisión de producto y cantidad.');continue;}
    const included=headerTexts.some((h,i)=>(columns![i]==='unitPrice'||columns![i]==='lineNet')&&/con\s*iva|inclu/i.test(h));
    let unitPrice=included?null:invoiceNumber(at('unitPrice'));const lineNet=included?null:invoiceNumber(at('lineNet'));
    if(included)warnings.push('Hay importes con IVA incluido. Completa manualmente su base sin IVA antes de calcular la rentabilidad.');
    let discount=invoiceNumber(at('discount'));const percentDiscount=headerTexts[columns.indexOf('discount')]?.includes('%');
    if(unitPrice===null&&!included&&!percentDiscount&&discount!==null&&lineNet!==null){const candidate=invoiceNumber(at('unitPrice'),true);if(candidate!==null){if(Math.abs(qty*candidate-discount-lineNet)<.03)unitPrice=candidate;else if(Math.abs(qty*candidate*1000-discount-lineNet)<.03)unitPrice=candidate*1000;}}
    if(percentDiscount)discount=discount!==null&&unitPrice!==null?Math.round(qty*unitPrice*discount)/100:null;
    const rate=invoiceNumber(at('vatRate'),true);const presentation=at('presentation')||null;
    items.push({code:at('code')||null,name:name.slice(0,400),description:at('details')?.slice(0,400)||null,quantity:qty,unitPrice,discount,lineNet,vatRate:rate!==null&&rate<=100?rate:null,vatAmount:invoiceNumber(at('vatAmount')),presentation,baseUnit:presentation&&/^(?:und\.?|unidad(?:es)?)$/i.test(presentation)?'unidad':null,pack:presentation&&/^(?:und\.?|unidad(?:es)?)$/i.test(presentation)?1:null,confidence:.8});
    if(items.length>200)throw new Error('Se admiten hasta 200 productos por lectura. Divide el documento en partes.');
  }
  const field=(label:string)=>{const pattern=new RegExp(`(?:^|\\n)[ \\t]*(?:${label})(?:[ \\t]*[:#=-][ \\t]*|\\t+|[ ]{2,}|[ \\t]*\\n)([^\\n]*)`,'i');const match=raw.match(pattern);if(!match)return null;let result=match[1].trim();if(!result){const following=raw.slice((match.index||0)+match[0].length).match(/^\n\s*([^\n]+)/);result=following?.[1]?.trim()||'';}return result.split(/\t|\s{3,}/)[0]?.trim()||null;};
  const invoiceMatch=raw.match(/(?:factura|proforma)\s*(?:n[.º°o]*|n[uú]mero|no\.?|#)?\s*[:.]?\s*(\d{3}\s*-\s*\d{3}\s*-\s*\d{1,9}|\d{1,12})(?!\d)/i)||raw.match(/(?<!\d)(\d{3}-\d{3}-\d{9})(?!\d)/);
  const dateValue=field('fecha\s*(?:de\s*)?(?:emisi[oó]n|factura)|fecha');const dateMatch=dateValue?.match(/\b(\d{2})[/-](\d{2})[/-](\d{4})\b/);const iso=dateValue?.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]||null;
  const customerIndex=raw.search(/(?:cliente\s*:|raz[oó]n\s*social\s*\/\s*nombres y apellidos|raz[oó]n\s*social[^\n]*(?:comprador|cliente))/i);
  const rucs=[...raw.matchAll(/(?:r\.?u\.?c\.?|identificaci[oó]n)(?:\s*\/\s*c\.?i\.?)?\s*[:#-]?\s*(\d{10,13})(?!\d)/gi)];
  const issuerRuc=rucs.find(m=>customerIndex<0||(m.index||0)<customerIndex)?.[1]||null;
  const customerRuc=customerIndex>=0?rucs.find(m=>(m.index||0)>customerIndex)?.[1]||null:null;
  let issuer=field('proveedor|emisor|raz[oó]n social del emisor|empresa emisora');
  if(!issuer){const before=lines.slice(0,Math.min(12,customerIndex>=0?raw.slice(0,customerIndex).split('\n').length:12));issuer=before.map(s=>s.split('\t')[0].trim()).find(s=>s.length>=5&&/[a-záéíóúñ]/i.test(s)&&!/factura|proforma|ruc|r\.u\.c|fecha|direcci[oó]n|autorizaci[oó]n|clave|ambiente|producci[oó]n|obligado|contabilidad|contribuyente|representaci[oó]n|electr[oó]nico|\bRIDE\b|c[oó]digo|descripci[oó]n|\t|@|www\.|http|^\d/i.test(s))||null;if(issuer)warnings.push('El emisor se sugirió desde el encabezado. Confirma el nombre del proveedor.');}
  const lastAmount=(s:string)=>{const last=s.match(/(?:USD|\$)?\s*\d[\d.,]*(?:\s*(?:USD|\$))?\s*$/i)?.[0];return last?invoiceNumber(last):null;};
  const taxes:ExtractedInvoice['taxes']=[];let vatTotal:number|null=null,subtotal:number|null=null,total:number|null=null;
  const bases=new Map<number,number>();
  for(const line of lines){const n=normalized(line);const amount=lastAmount(line);if(amount===null)continue;
    if(/^(?:subtotal sin (?:impuestos|iva)|total sin impuestos|subtotal\s*(?:\t|[:=]))/i.test(line.trim())||/^subtotal\s+\d/.test(n)&&!line.includes('%'))subtotal=amount;
    const base=line.match(/^\s*subtotal\s*(\d+(?:[.,]\d+)?)\s*%/i);if(base)bases.set(Number(base[1].replace(',','.')),amount);
    const vat=line.match(/^\s*(?:iva|i\.v\.a\.?)(?:\s*[:=])?\s*(\d+(?:[.,]\d+)?)\s*%/i);if(vat){const rate=Number(vat[1].replace(',','.'));taxes.push({rate,base:bases.get(rate)??null,amount});}
    if(/^(?:iva|i v a)(?: total)?\s*[:\t=]/i.test(line.trim()))vatTotal=amount;
    if(/^(?:total(?: documento| factura| a pagar| con iva)?|importe total|valor total)(?:\s*[:\t=]|\s+(?=[\d$]))/i.test(line.trim()))total=amount;
  }
  if(vatTotal===null&&taxes.length)vatTotal=Math.round(taxes.reduce((a,t)=>a+(t.amount||0),0)*100)/100;
  for(const tax of taxes)tax.base=bases.get(tax.rate!)??(taxes.length===1?subtotal:null);
  if(subtotal===null&&bases.size)subtotal=Math.round([...bases.values()].reduce((a,b)=>a+b,0)*100)/100;
  const forbidden=/gu[ií]a de entrega|informe de rentabilidad|estado de cuenta|nota de cr[eé]dito/i.test(raw);
  const documentType=forbidden?'otro':/\bproforma\b/i.test(raw)?'proforma':/\bfactura\b/i.test(raw)?'factura':items.length?'listado':'otro';
  if(documentType==='listado')for(const item of items){if(item.lineNet===null&&item.unitPrice!==null&&item.quantity!==null&&item.discount===null&&!headerTexts.some(h=>invoiceColumn(h)==='discount')){item.discount=0;item.lineNet=Math.round(item.unitPrice*item.quantity*100)/100;warnings.push('En el listado sin columna de descuento se calculó el total como cantidad por precio. Confirma que no haya descuentos.');}}
  if(!items.length)warnings.push('No se reconoció una tabla de productos. Puedes corregir el texto o registrar las líneas manualmente.');
  return checkedInvoice({documentType,number:invoiceMatch?.[1]?.replace(/\s/g,'')||null,issued:dateMatch?`${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`:iso,purchaseOrder:field('orden(?: de compra)?|o\.?c\.?'),currency:/\bUSD\b|d[oó]lares?|\$/i.test(raw)?'USD':null,issuer:{name:issuer?.slice(0,400)||null,ruc:issuerRuc},customer:{name:field('cliente|raz[oó]n social\s*\/\s*nombres y apellidos|raz[oó]n social(?: del)? comprador'),ruc:customerRuc},subtotal,vatTotal,total,taxes,items,warnings});
}
