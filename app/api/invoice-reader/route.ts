import { NextResponse } from 'next/server';
export const dynamic='force-dynamic';
export async function GET(){return NextResponse.json({available:true,mode:'local',paidAI:false},{headers:{'Cache-Control':'no-store'}});}
// Old clients must not invoke the former paid reader after an application update.
export async function POST(){return NextResponse.json({error:'La lectura ahora se realiza gratuitamente en el navegador. Actualiza HST y carga el PDF o pega el texto de nuevo.'},{status:410,headers:{'Cache-Control':'no-store'}});}
