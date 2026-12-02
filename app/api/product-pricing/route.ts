import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase-server';
import { productKey, validatePriceRecord, type PriceRecord } from '@/lib/product-pricing';
import type { SupplierProforma } from '@/lib/supplier-proformas';

export const dynamic = 'force-dynamic';
const reply = (body: object, status = 200) => NextResponse.json(body, {status, headers:{'Cache-Control':'no-store'}});
// Same access model as the accounting panel, at the owner's explicit request.
export async function GET(request: Request) {
  try {
    const db = supabaseServer();
    const page = Number(new URL(request.url).searchParams.get('page') || 0);
    if (!Number.isSafeInteger(page) || page < 0 || page > 10000) return reply({error:'Página inválida.'},400);
    const from = page * 100;
    const [saved, purchases, proformas] = await Promise.all([
      db.from('product_price_history').select('*').order('dated',{ascending:false}).order('id').range(from,from+99),
      db.from('account_purchases').select('*').eq('kind','producto').order('issued',{ascending:false}).order('id').range(from,from+99),
      db.from('supplier_proformas').select('id,source').order('created_at',{ascending:false}).order('id').range(from,from+99),
    ]);
    if (saved.error || purchases.error || proformas.error) throw new Error('No se pudo cargar el historial completo.');
    const records: PriceRecord[] = (saved.data || []).map(r => ({...r, source:'registro',
      pack:Number(r.pack),qty:Number(r.qty), buy:r.buy === null ? null : Number(r.buy),sell:r.sell === null ? null : Number(r.sell),
      buy_vat:r.buy_vat === null ? null : Number(r.buy_vat),sell_vat:r.sell_vat === null ? null : Number(r.sell_vat),
      credit:r.credit === null ? null : Number(r.credit),extra:Number(r.extra)}));
    for (const p of purchases.data || []) {
      const qty = Number(p.qty); const vat = p.vat === null ? null : Number(p.vat); const gross = Number(p.gross);
      const net = vat === null ? null : gross-vat;
      records.push({id:`compra:${p.id}`, product:p.description,details:'',group_key:productKey(p.description),supplier:p.supplier,
        reference:p.reference,dated:p.issued,unit:'',pack:1,qty,buy:net === null ? null : Number((net/qty).toFixed(4)),sell:null,
        buy_vat:net === null ? null : net > 0 ? Number((vat! / net * 100).toFixed(4)) : vat === 0 ? 0 : null,
        sell_vat:null,credit:p.eligible === null ? null : Number(p.eligible),extra:0,availability:'desconocida',status:'compra',source:'contabilidad'});
    }
    for (const p of proformas.data || []) {
      const source = p.source as SupplierProforma;
      source.items.forEach((o,i) => {
        // Foreign currency offers cannot silently become USD prices.
        const price = source.currency === 'USD' && source.tax === 'sin IVA' && o.price !== null ? Number(o.price) : null;
        records.push({id:`proforma:${p.id}:${i}`,product:o.product,details:o.details,group_key:productKey(o.product,o.details),
          supplier:source.supplier,reference:source.reference,dated:source.issued || '',expires:source.expires,
          unit:o.pack ? o.unit : '',pack:Number(o.pack || 1),qty:Number(o.quantity || 1),buy:price,sell:null,buy_vat:null,sell_vat:null,
          credit:null,extra:0,availability:o.availability,status:'oferta',source:'proforma'});
      });
    }
    return reply({records, more:[saved,purchases,proformas].some(r => r.data!.length === 100)});
  } catch {return reply({error:'No se pudo cargar el historial. Intenta actualizar.'},502);}
}
export async function POST(request: Request) {
  try {
    const raw = await request.text();
    if (raw.length > 12000) return reply({error:'Registro demasiado extenso.'},413);
    const record = validatePriceRecord(JSON.parse(raw));
    const {error} = await supabaseServer().from('product_price_history').upsert(record,{onConflict:'id'});
    if (error) return reply({error:'No se pudo guardar. Tus datos siguen en el formulario.'},502);
    return reply({saved:true,id:record.id});
  } catch (error) {return reply({error:error instanceof Error ? error.message : 'Datos inválidos.'},400);}
}
