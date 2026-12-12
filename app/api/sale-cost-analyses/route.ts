import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { supabaseServer } from '@/lib/supabase-server';
import { validateSaleAnalysis, type SaleAnalysis } from '@/lib/sale-cost-analysis';
import type { ExtractedInvoice } from '@/lib/invoice-import';
export const dynamic='force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function stableUuid(seed:string,tag:string){
  const bytes=createHash('sha256').update(seed+':'+tag).digest('hex').slice(0,32).split('');
  bytes[12]='5';bytes[16]=((parseInt(bytes[16],16)&3)|8).toString(16);
  const hex=bytes.join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
const deliveryCharge=(item:ExtractedInvoice['items'][number])=>/\b(?:servicio\s+de\s+)?(?:distribucion|envio|flete|transporte|despacho|mensajeria|delivery)\b/.test(`${item.name} ${item.description||''}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
function lineReference(item:ExtractedInvoice['items'][number],index:number,seen:Map<string,number>){
  const code=item.code?.trim()||String(index+1),count=(seen.get(code)||0)+1;seen.set(code,count);return count===1?code:`${code}-${count}`;
}
async function synchronizeAccounting(analysis:SaleAnalysis,db:ReturnType<typeof supabaseServer>){
  let accountSaleId=analysis.account_sale_id||null,legacySaleId=analysis.legacy_sale_id||null;
  const sources=analysis.sources||[];
  const {data:company,error:companyError}=await db.from('quote_company_profile').select('ruc').eq('id','default').maybeSingle();
  if(companyError)throw companyError;
  const companyRuc=String(company?.ruc||'').replace(/\D/g,'');
  const issuedSale=sources.find(source=>source.mode==='venta'&&source.document.documentType==='factura')?.document;
  if(analysis.stage==='realizada'&&issuedSale){
    const doc=issuedSale;
    if(!doc.number||!doc.issued||!doc.customer.name||doc.total===null)throw new Error('La factura XML no trae número, fecha, cliente o total; no se sincronizó con Ventas y cobros.');
    if(companyRuc&&doc.issuer.ruc&&doc.issuer.ruc.replace(/\D/g,'')!==companyRuc)throw new Error('El RUC emisor del XML no coincide con HST Global Store. No se registró como una venta de HST.');
    const {data:existing,error:existingError}=await db.from('account_sales').select('id,customer,customer_ruc').eq('number',doc.number).maybeSingle();
    if(existingError)throw existingError;
    if(existing){
      const sameCustomer=existing.customer_ruc&&doc.customer.ruc?existing.customer_ruc===doc.customer.ruc:normalize(String(existing.customer||''))===normalize(doc.customer.name);
      if(!sameCustomer)throw new Error('Ese número de factura ya está en Ventas y cobros con otro cliente o RUC. Revisa el XML antes de continuar.');
      accountSaleId=existing.id;legacySaleId=null;
    }else{
      const {data:legacy,error:legacyError}=await db.from('facturas').select('id,cliente,numero').eq('numero',doc.number).maybeSingle();
      if(legacyError)throw legacyError;
      if(legacy){
        if(normalize(String(legacy.cliente||''))!==normalize(doc.customer.name))throw new Error('Ese número ya existe en las facturas históricas con otro cliente. No se creó un duplicado.');
        legacySaleId=String(legacy.id);accountSaleId=null;
      }else{
        const id=stableUuid(sources.find(source=>source.mode==='venta')!.hash,'hst-account-sale');
        const saleData={action:'sale',number:doc.number,customer:doc.customer.name,customer_ruc:doc.customer.ruc||'',issued:doc.issued,due:'',gross:String(doc.total),vat:doc.vatTotal===null?'':String(doc.vatTotal),
          discount:String(doc.items.reduce((sum,item)=>sum+(item.discount||0),0)),lines:doc.items.map(item=>({product:item.name,qty:item.quantity===null?'':String(item.quantity)}))};
        const {error}=await db.rpc('hst_account_write',{p_id:id,p_data:saleData});
        if(error){
          const {data:raced}=await db.from('account_sales').select('id,customer,customer_ruc').eq('number',doc.number).maybeSingle();
          const sameCustomer=raced&&(raced.customer_ruc&&doc.customer.ruc?raced.customer_ruc===doc.customer.ruc:normalize(String(raced.customer||''))===normalize(doc.customer.name));
          if(!raced||!sameCustomer)throw new Error('No se pudo enlazar la factura de venta con Ventas y cobros. '+error.message);
          accountSaleId=raced.id;legacySaleId=null;
        }else{accountSaleId=id;legacySaleId=null;}
      }
    }
  }
  let purchasesAdded=0;
  for(const source of sources){
    if(!['compra','gasto'].includes(source.mode)||source.document.documentType!=='factura')continue;
    const doc=source.document;
    if(!doc.number||!doc.issued||!doc.issuer.name||!doc.items.length)throw new Error('Una factura de compra no trae proveedor, número, fecha o productos; revisa el XML.');
    if(companyRuc&&doc.customer.ruc&&doc.customer.ruc.replace(/\D/g,'')!==companyRuc)throw new Error(`La factura ${doc.number} no está emitida a HST Global Store; no se registró en Compras y pagos.`);
    const grouped=new Map<'producto'|'gasto',Array<{line_reference:string;description:string;qty:string;gross:string;vat:string;eligible:string}>>([['producto',[]],['gasto',[]]]);
    const seen=new Map<string,number>();
    doc.items.forEach((item,index)=>{
      const qty=item.quantity,net=item.lineNet??(item.unitPrice!==null&&qty!==null?Math.max(0,item.unitPrice*qty-(item.discount||0)):null);
      if(qty===null||net===null||qty<=0)throw new Error(`La factura ${doc.number} tiene una línea sin cantidad o subtotal legible. Corrígela en la importación antes de sincronizarla.`);
      const vat=item.vatAmount,kind=source.mode==='gasto'||deliveryCharge(item)?'gasto':'producto';
      grouped.get(kind)!.push({line_reference:lineReference(item,index,seen),description:item.name,qty:String(qty),gross:String(Math.round((net+(vat||0)+Number.EPSILON)*100)/100),vat:vat===null?'':String(vat),eligible:''});
    });
    for(const [kind,lines] of grouped){
      if(!lines.length)continue;
      const requestId=stableUuid(source.hash,`hst-account-purchase-${kind}`);
      const p_data={action:'purchase_batch',kind,supplier:doc.issuer.name,supplier_ruc:doc.issuer.ruc||'',reference:doc.number,issued:doc.issued,lines};
      const {error}=await db.rpc('hst_account_purchase_batch',{p_id:requestId,p_data});
      if(error)throw new Error(`No se pudo sincronizar la factura de compra ${doc.number} con Compras y pagos: ${error.message}`);
      purchasesAdded+=lines.length;
    }
  }
  return {account_sale_id:accountSaleId,legacy_sale_id:legacySaleId,purchases_added:purchasesAdded};
}
export async function GET(request:Request) {
  try {
    const url=new URL(request.url),id=url.searchParams.get('id');const db=supabaseServer();
    if(id){if(!/^[a-f\d-]{36}$/i.test(id))return reply({error:'Identificador inválido.'},400);
      const {data,error}=await db.from('sale_cost_analyses').select('payload').eq('id',id).maybeSingle();
      if(error)throw error;return data?reply({analysis:data.payload}):reply({error:'No se encontró el análisis.'},404);
    }
    const page=Number(url.searchParams.get('page')||0);
    if(!Number.isSafeInteger(page)||page<0||page>10000)return reply({error:'Página inválida.'},400);
    const {data,error}=await db.from('sale_cost_analyses').select('id,invoice,purchase_order,customer,dated,stage,account_sale_id,legacy_sale_id,updated_at').order('dated',{ascending:false}).order('id').range(page*50,page*50+49);
    if(error)throw error;return reply({analyses:data,more:data.length===50});
  } catch {return reply({error:'No se pudieron cargar los análisis de ventas.'},502);}
}
export async function POST(request:Request) {
  try {
    const raw=await request.text();if(raw.length>1_200_000)return reply({error:'El análisis supera el tamaño admitido.'},413);
    const analysis=validateSaleAnalysis(JSON.parse(raw));
    const db=supabaseServer();
    const links=await synchronizeAccounting(analysis,db);
    const saleDocument=analysis.sources?.find(source=>source.mode==='venta'&&source.document.documentType==='factura')?.document;
    const linkedAnalysis={...analysis,...links,...(saleDocument?{
      invoice:saleDocument.number||analysis.invoice,
      customer:saleDocument.customer.name||analysis.customer,
      dated:saleDocument.issued||analysis.dated,
      purchase_order:saleDocument.purchaseOrder||analysis.purchase_order,
    }:{})};
    const {error}=await db.rpc('hst_save_sale_analysis',{p_id:analysis.id,p_payload:linkedAnalysis});
    if(error)return reply({error:'No se pudo guardar el análisis. Puedes reintentar sin duplicarlo.'},502);
    return reply({saved:true,id:analysis.id,...links});
  } catch(e){return reply({error:e instanceof Error?e.message:'Revisa el análisis.'},400);}
}

