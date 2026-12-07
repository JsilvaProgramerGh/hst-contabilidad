import { z } from 'zod';
import { agroSender, validateGuide, type Guide, type Sender, type Vehicle, type Destination } from './delivery-guide';
const text=z.string().max(4000),short=z.string().max(400),image=z.string().max(1500000);
const sender=z.object({name:short,ruc:short,email:short,origin:text,logo:image});
const vehicle=z.object({plate:short,vehicleType:short,color:short,driver:short,driverId:short});
const destination=z.object({company:short,ruc:short,address:text,receiver:short});
export const guideSchema=z.object({id:z.string().uuid(),number:short,previousNumber:short.optional(),brand:z.string().regex(/^(hst|agrosilva|custom-[a-f\d-]+)$/i),sender,vehicle,destination,
  dispatchDate:short,dispatchTime:short,deliveryDate:short,deliveryTime:short,invoice:short,order:short,packages:short,receivedBy:short,receivedDate:short,receivedTime:short,
  condition:z.enum(['','conforme','observaciones']),observations:text,signature:image,items:z.array(z.object({code:short,product:text,details:text,quantity:short,presentation:short})).max(500)});
export const entrySchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('guide'),key:z.string().uuid(),payload:guideSchema}),
  z.object({kind:z.literal('sender'),key:short,payload:sender}),
  z.object({kind:z.literal('vehicle'),key:short,payload:vehicle}),
  z.object({kind:z.literal('destination'),key:short,payload:destination}),
]);
export const libraryRequest=z.object({legacy:z.boolean().default(false),floor:z.number().int().min(0).max(999999999).default(0),entries:z.array(entrySchema).max(2000)});
export type GuideEntry=z.infer<typeof entrySchema>;
export type GuideLibrary={guides:Guide[];vehicles:Vehicle[];destinations:Destination[];agro:Sender;sequence:number;hst?:Sender;customSenders?:{id:`custom-${string}`;sender:Sender}[]};
export const emptyGuideLibrary:GuideLibrary={guides:[],vehicles:[],destinations:[],agro:agroSender,sequence:0};
export const plateKey=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,'');
export const companyKey=(s:string)=>s.trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
export function libraryEntries(lib:GuideLibrary):GuideEntry[]{return [
  ...lib.guides.map(g=>({kind:'guide' as const,key:g.id,payload:g})),
  ...lib.vehicles.map(v=>({kind:'vehicle' as const,key:plateKey(v.plate),payload:v})),
  ...lib.destinations.map(d=>({kind:'destination' as const,key:companyKey(d.company),payload:d})),
  ...(lib.hst?[{kind:'sender' as const,key:'hst',payload:lib.hst}]:[]),
  {kind:'sender' as const,key:'agrosilva',payload:lib.agro},
  ...(lib.customSenders||[]).map(s=>({kind:'sender' as const,key:s.id,payload:s.sender})),
];}
export function entriesLibrary(entries:GuideEntry[],sequence:number):GuideLibrary{
  const lib:GuideLibrary={...emptyGuideLibrary,guides:[],vehicles:[],destinations:[],customSenders:[],sequence};
  for(const e of entries){if(e.kind==='guide')lib.guides.push(e.payload as Guide);else if(e.kind==='vehicle')lib.vehicles.push(e.payload);else if(e.kind==='destination')lib.destinations.push(e.payload);else if(e.key==='hst')lib.hst=e.payload;else if(e.key==='agrosilva')lib.agro=e.payload;else lib.customSenders!.push({id:e.key as `custom-${string}`,sender:e.payload});}
  return lib;
}
export function validateEntries(entries:GuideEntry[]){for(const e of entries){if(!e.key.trim())throw new Error('Falta la identificación del registro.');if(e.kind==='guide'){if(e.key!==e.payload.id)throw new Error('Identificador de guía inválido.');const issue=validateGuide(e.payload as Guide);if(issue)throw new Error(issue);}else if(e.kind==='vehicle'&&e.key!==plateKey(e.payload.plate)||e.kind==='destination'&&e.key!==companyKey(e.payload.company))throw new Error('Identificación de catálogo inválida.');}}

