import { decimalInput } from './decimal-input';
import { validatePriceRecord, type PriceRecord } from './product-pricing';
import { sourceSchema, type InvoiceSource } from './invoice-import';

export type SaleExpense = { id:string; description:string; supplier:string; reference:string; net:number|null; vat:number|null; credit:number|null };
export type SaleAnalysis = {id:string; invoice:string; purchase_order:string; customer:string; dated:string; stage:'prevista'|'realizada'; notes:string; lines:PriceRecord[]; expenses:SaleExpense[];sources?:InvoiceSource[];account_sale_id?:string|null;legacy_sale_id?:string|null};
export const rounded = (n:number) => Math.round((n+Number.EPSILON)*100)/100;
const sum = (values:(number|null)[]) => values.includes(null) ? null : rounded((values as number[]).reduce((a,b)=>a+b,0));
const add = (...values:(number|null)[]) => sum(values);
const difference = (a:number|null,b:number|null) => a===null||b===null?null:rounded(a-b);
export function lineAnalysis(row:PriceRecord) {
  const buy = row.buy===null?null:rounded(row.buy*row.qty);
  const sell = row.sell===null?null:rounded(row.sell*row.qty);
  const inputVAT=buy===null||row.buy_vat===null?null:rounded(buy*row.buy_vat/100);
  const outputVAT=sell===null||row.sell_vat===null?null:rounded(sell*row.sell_vat/100);
  const credit=inputVAT===0?0:inputVAT===null||row.credit===null?null:rounded(inputVAT*row.credit/100);
  const extra=rounded(row.extra*row.qty);
  const cost=add(buy,difference(inputVAT,credit),extra);
  const gain=difference(sell,cost);
  return {buy,sell,inputVAT,outputVAT,credit,extra,cost,gain,
    markup:row.buy&&row.sell!==null?(row.sell-row.buy)/row.buy*100:null,
    margin:sell&&gain!==null?gain/sell*100:null};
}
export function expenseAnalysis(expense:SaleExpense) {
  const credit=expense.vat===0?0:expense.vat===null||expense.credit===null?null:rounded(expense.vat*expense.credit/100);
  return {credit,cost:add(expense.net,difference(expense.vat,credit)),gross:add(expense.net,expense.vat)};
}
export function analysisTotals(analysis:SaleAnalysis) {
  const lines=analysis.lines.map(lineAnalysis); const expenses=analysis.expenses.map(expenseAnalysis);
  const sell=sum(lines.map(l=>l.sell)),buy=sum(lines.map(l=>l.buy));
  const productCost=sum(lines.map(l=>l.cost)),expenseCost=sum(expenses.map(e=>e.cost));
  const cost=add(productCost,expenseCost), gain=difference(sell,cost);
  const outputVAT=sum(lines.map(l=>l.outputVAT));
  const inputVAT=sum([...lines.map(l=>l.inputVAT),...analysis.expenses.map(e=>e.vat)]);
  const credit=sum([...lines.map(l=>l.credit),...expenses.map(e=>e.credit)]);
  const issues:string[]=[];
  analysis.lines.forEach((r,i)=>{for(const [key,label] of [['buy','compra'],['sell','venta'],['buy_vat','IVA de compra'],['sell_vat','IVA de venta']] as const)if(r[key]===null)issues.push(`Producto ${i+1}: falta ${label}.`);if(r.buy_vat!==0&&r.credit===null)issues.push(`Producto ${i+1}: falta elegibilidad del crédito IVA.`);});
  analysis.expenses.forEach((e,i)=>{if(e.net===null)issues.push(`Gasto ${i+1}: falta valor sin IVA.`);if(e.vat===null)issues.push(`Gasto ${i+1}: falta IVA.`);if(e.vat!==0&&e.credit===null)issues.push(`Gasto ${i+1}: falta elegibilidad del crédito IVA.`);});
  if(!analysis.lines.length)issues.push('No hay productos registrados.');
  return {lines,expenses,buy,sell,productCost,expenseCost,cost,gain,outputVAT,inputVAT,credit,
    invoiceTotal:add(sell,outputVAT), vatBalance:difference(outputVAT,credit),
    margin:sell&&gain!==null?gain/sell*100:null,
    markup:buy&&sell!==null?(sell-buy)/buy*100:null,issues};
}
export function validateSaleAnalysis(value:unknown):SaleAnalysis {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Análisis inválido.');
  const input=value as Record<string,unknown>;
  const text=(key:string,max=300)=>String(input[key]??'').trim().slice(0,max);
  const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  if(!uuid.test(text('id')))throw new Error('Identificador inválido.');
  const dated=text('dated');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dated)||!Number.isFinite(Date.parse(dated))||new Date(dated).toISOString().slice(0,10)!==dated)throw new Error('Indica una fecha válida para el análisis.');
  const stage=text('stage');if(stage!=='prevista'&&stage!=='realizada')throw new Error('Tipo de venta inválido.');
  if(!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>500)throw new Error('Agrega entre 1 y 500 productos.');
  const lines=input.lines.map((r,i)=>{
    try{return validatePriceRecord({...r,dated:r.dated||dated,status:stage==='prevista'?'oferta':'venta'},true);}
    catch(e){throw new Error(`Producto ${i+1}: ${e instanceof Error?e.message:'revisa los datos'}`);}
  });
  if(new Set(lines.map(r=>r.id)).size!==lines.length)throw new Error('Hay productos con identificadores duplicados.');
  if(!Array.isArray(input.expenses)||input.expenses.length>100)throw new Error('Se admiten hasta 100 gastos.');
  const expenses:SaleExpense[]=input.expenses.map((r,i)=>{
    if(!r||typeof r!=='object'||!uuid.test(String(r.id))||!String(r.description??'').trim())throw new Error(`Completa el concepto del gasto ${i+1}.`);
    const amount=(key:string,scale=2)=>{const v=decimalInput(r[key],scale);const n=v===''?null:Number(v);if(n!==null&&(!Number.isFinite(n)||n>1e9))throw new Error(`Valor inválido en gasto ${i+1}.`);return n;};
    const credit=amount('credit',4);if(credit!==null&&credit>100)throw new Error(`El crédito del gasto ${i+1} debe estar entre 0 y 100%.`);
    return {id:String(r.id),description:String(r.description).trim().slice(0,400),supplier:String(r.supplier??'').trim().slice(0,400),reference:String(r.reference??'').trim().slice(0,400),net:amount('net'),vat:amount('vat'),credit};
  });
  if(new Set(expenses.map(e=>e.id)).size!==expenses.length)throw new Error('Hay gastos duplicados.');
  if(input.sources!==undefined&&(!Array.isArray(input.sources)||input.sources.length>20))throw new Error('Se admiten hasta 20 comprobantes por venta.');
  const sources=(input.sources as unknown[]|undefined)?.map(s=>sourceSchema.parse(s))||[];
  const accountSaleId=input.account_sale_id==null?null:String(input.account_sale_id);
  const legacySaleId=input.legacy_sale_id==null?null:String(input.legacy_sale_id);
  if(accountSaleId&&!uuid.test(accountSaleId))throw new Error('Vínculo de factura contable inválido.');
  if(legacySaleId&&!/^\d{1,18}$/.test(legacySaleId))throw new Error('Vínculo de factura histórica inválido.');
  return {id:text('id'),invoice:text('invoice'),purchase_order:text('purchase_order'),customer:text('customer'),dated,stage,notes:text('notes',4000),lines,expenses,sources,account_sale_id:accountSaleId,legacy_sale_id:legacySaleId};
}


