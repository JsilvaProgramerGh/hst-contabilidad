import { gateway } from 'ai';
import { NextResponse } from 'next/server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(){
  try{const credit=await gateway.getCredits();return reply({available:Number(credit.balance)>0});}
  catch(error){const e=error as {statusCode?:number;name?:string;responseBody?:string};
    const body=e.responseBody||'';
    const reason=body.includes('customer_verification_required')?'verification':body.includes('insufficient_funds')?'credits':body.includes('quota_for_entity_exceeded')?'budget':'unavailable';
    return reply({available:false,reason,status:e.statusCode||null});}
}
