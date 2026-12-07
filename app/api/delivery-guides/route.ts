import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase-server';
import { entriesLibrary,libraryRequest,validateEntries,type GuideEntry } from '@/lib/guide-library';
export const dynamic='force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(){try{
  const db=supabaseServer(),entries:GuideEntry[]=[];
  for(let page=0;;page++){const {data,error}=await db.from('delivery_guide_records').select('kind,key,payload').order('kind').order('key').range(page*100,page*100+99);if(error)throw error;entries.push(...data as GuideEntry[]);if(data.length<100)break;}
  const {data,error}=await db.from('delivery_guide_counter').select('value').eq('id',true).single();if(error)throw error;
  return reply({library:entriesLibrary(entries,Number(data.value))});
}catch{return reply({error:'No se pudo sincronizar con Supabase. Reintenta antes de guardar una guía.'},502);}}
export async function POST(req:Request){try{
  const raw=await req.text();if(raw.length>12000000)return reply({error:'Los registros superan el tamaño admitido.'},413);
  const body=libraryRequest.parse(JSON.parse(raw));validateEntries(body.entries);
  const {data,error}=await supabaseServer().rpc('hst_save_guide_entries',{p_entries:body.entries,p_legacy:body.legacy,p_floor:body.floor});if(error)throw error;
  return reply(data);
}catch(e){return reply({error:e instanceof Error?e.message:'No se pudo guardar en Supabase. No se asignó un número local.'},400);}}

