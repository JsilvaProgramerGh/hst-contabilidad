import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase-server';
import { validateSaleAnalysis } from '@/lib/sale-cost-analysis';
export const dynamic='force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:Request) {
  try {
    const url=new URL(request.url),id=url.searchParams.get('id');const db=supabaseServer();
    if(id){if(!/^[a-f\d-]{36}$/i.test(id))return reply({error:'Identificador inválido.'},400);
      const {data,error}=await db.from('sale_cost_analyses').select('payload').eq('id',id).maybeSingle();
      if(error)throw error;return data?reply({analysis:data.payload}):reply({error:'No se encontró el análisis.'},404);
    }
    const page=Number(url.searchParams.get('page')||0);
    if(!Number.isSafeInteger(page)||page<0||page>10000)return reply({error:'Página inválida.'},400);
    const {data,error}=await db.from('sale_cost_analyses').select('id,invoice,purchase_order,customer,dated,stage,updated_at').order('dated',{ascending:false}).order('id').range(page*50,page*50+49);
    if(error)throw error;return reply({analyses:data,more:data.length===50});
  } catch {return reply({error:'No se pudieron cargar los análisis de ventas.'},502);}
}
export async function POST(request:Request) {
  try {
    const raw=await request.text();if(raw.length>1_200_000)return reply({error:'El análisis supera el tamaño admitido.'},413);
    const analysis=validateSaleAnalysis(JSON.parse(raw));
    const {error}=await supabaseServer().rpc('hst_save_sale_analysis',{p_id:analysis.id,p_payload:analysis});
    if(error)return reply({error:'No se pudo guardar el análisis. Puedes reintentar sin duplicarlo.'},502);
    return reply({saved:true,id:analysis.id});
  } catch(e){return reply({error:e instanceof Error?e.message:'Revisa el análisis.'},400);}
}
