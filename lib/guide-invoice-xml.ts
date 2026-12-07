import { readSriXML } from './invoice-import';
import { emptyDestination, type Destination } from './delivery-guide';
const label=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function additionalPurchaseOrder(fields:{name:string;value:string}[]):string{
  const explicit=fields.filter(f=>/^(oc|ordencompra|ordendecompra|numerodeordendecompra|nroordencompra|ordendecompranro)$/.test(label(f.name)));
  const values=explicit.map(f=>f.value.trim()).filter(Boolean);
  if(values.length)return [...new Set(values)].length===1?values[0]:'';
  const details=fields.filter(f=>/^(detalleadicional|detallesadicionales|informacionadicional)$/.test(label(f.name)));
  const found=details.map(f=>{
    const value=f.value.trim();
    const marked=value.match(/(?:orden\s*(?:de\s*)?compra|\bo\s*\.?\s*c\s*\.?)(?:\s*(?:n[º°o.]|numero|nro\.?))?\s*[:#-]?\s*([a-z0-9][a-z0-9./_-]*)/i);
    if(marked)return marked[1];
    // The user uses the invoice's Detalle adicional field for the order number.
    return /^[a-z0-9][a-z0-9./_-]{0,79}$/i.test(value)&&/\d/.test(value)?value:'';
  }).filter(Boolean);
  return new Set(found).size===1?found[0]:'';
}
export function readGuideInvoiceXML(xml:string,destinations:Destination[]){
  const invoice=readSriXML(xml);
  let root=new DOMParser().parseFromString(xml,'application/xml');
  const embedded=root.querySelector('autorizacion > comprobante');
  if(embedded)root=new DOMParser().parseFromString(embedded.textContent||'','application/xml');
  const fields=[...Array.from(root.querySelectorAll('infoAdicional > campoAdicional')).map(e=>({name:e.getAttribute('nombre')||'',value:e.textContent||''})),
    ...Array.from(root.querySelectorAll('detAdicional')).map(e=>({name:e.getAttribute('nombre')||'',value:e.getAttribute('valor')||e.textContent||''}))];
  const company=invoice.customer.name||'',ruc=invoice.customer.ruc||'';
  const saved=destinations.find(d=>ruc&&d.ruc===ruc)||destinations.find(d=>(!ruc||!d.ruc)&&company&&label(d.company)===label(company));
  const address=root.querySelector('infoFactura > direccionComprador')?.textContent?.trim()||fields.find(f=>/^(direccion|direccioncomprador|direcciondelcomprador|direccioncliente|direcciondeentrega|direccionentrega)$/.test(label(f.name)))?.value.trim()||'';
  return {invoice,order:additionalPurchaseOrder(fields)||invoice.purchaseOrder||'',destination:{...(saved||emptyDestination),company:company||saved?.company||'',ruc:ruc||saved?.ruc||'',address:address||saved?.address||''}};
}

