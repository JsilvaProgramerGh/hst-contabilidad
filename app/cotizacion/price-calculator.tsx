"use client";
import { quotePriceFromCost } from '@/lib/quote-price-calculator';
import { decimalInput } from '@/lib/decimal-input';
type Values={cost:string;markup:string};
const field={width:'100%',minWidth:0,border:'1px solid #34445a',borderRadius:8,padding:'8px',background:'#0b1220',color:'#f8fafc'};
const money=(n:number)=>new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'}).format(n);
export default function PriceCalculator({values,onChange,unit,qty,vatRate,taxable}:{values:Values;onChange:(values:Values,price?:string)=>void;unit:string;qty:string;vatRate:number;taxable:boolean}){
  let error='',calculation:ReturnType<typeof quotePriceFromCost>=null,quantity:number|null=null,sale:number|null=null;
  try{calculation=quotePriceFromCost(values.cost,values.markup);}catch(e){error=e instanceof Error?e.message:'Revisa los valores.';}
  try{const q=decimalInput(qty,4),s=decimalInput(unit,4);quantity=q===''?null:Number(q);sale=s===''?null:Number(s);}catch{/* Parent fields remain editable; do not invent a gain for invalid input. */}
  function change(next:Values){try{const result=quotePriceFromCost(next.cost,next.markup);onChange(next,result?String(result.price):undefined);}catch{onChange(next);}}
  const gain=calculation&&sale!==null?sale-calculation.cost:null;
  return <details style={{marginTop:10,textAlign:'left'}}><summary style={{cursor:'pointer',fontSize:12,color:'#93c5fd'}}>Compra + aumento %</summary>
    <div style={{display:'grid',gap:8,minWidth:210,marginTop:8,padding:10,border:'1px solid #304c60',borderRadius:10,background:'#102233'}}>
      <label style={{fontSize:12}}>Precio de compra sin IVA ($)<input aria-label="Precio de compra sin IVA para calcular" inputMode="decimal" style={field} value={values.cost} placeholder="Ej. 1,00" onChange={e=>change({...values,cost:e.target.value})}/></label>
      <label style={{fontSize:12}}>Aumento sobre compra (%)<input aria-label="Porcentaje de aumento sobre compra" inputMode="decimal" style={field} value={values.markup} placeholder="Ej. 15" onChange={e=>change({...values,markup:e.target.value})}/></label>
      {error?<span role="alert" style={{fontSize:12,color:'#fca5a5'}}>{error}</span>:calculation?<div style={{fontSize:12,lineHeight:1.7}}>
        <div>Venta calculada sin IVA: <strong>{money(calculation.price)}</strong></div>
        <div>Con IVA{taxable?` (${Math.round(vatRate*100)}%)`: ' (no aplica)'}: <strong>{money(Math.round((calculation.price*(taxable?1+vatRate:1)+Number.EPSILON)*100)/100)}</strong></div>
        <div style={{color:gain!==null&&gain<0?'#fca5a5':'#86efac'}}>Ganancia estimada por unidad: <strong>{gain===null?'Pendiente':money(gain)}</strong></div>
        <div>Por {qty||'?'} unidades: <strong>{gain!==null&&quantity!==null?money(gain*quantity):'Pendiente'}</strong></div>
        {sale!==null&&Math.abs(sale-calculation.price)>.00001&&<div>El precio unitario fue editado manualmente. La ganancia usa ese precio actual.</div>}
      </div>:<small>Escribe compra y porcentaje; el precio unitario se actualizará automáticamente.</small>}
      <small style={{fontSize:11,color:'#b5c5d7'}}>Estimación antes de gastos, descuentos e impuestos no recuperables. Estos datos de compra no aparecen en el PDF del cliente.</small>
    </div>
  </details>;
}

