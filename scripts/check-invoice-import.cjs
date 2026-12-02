/* eslint-disable @typescript-eslint/no-require-imports */
const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {applyInvoice,checkedInvoice,suggestedTarget}=require('../lib/invoice-import.ts');
const {validateSaleAnalysis,analysisTotals}=require('../lib/sale-cost-analysis.ts');
const {jsPDF}=require('jspdf');
const make=(purchase)=>({documentType:'factura',number:purchase?'001-001-000000012':'001-001-000000157',issued:'2026-12-01',purchaseOrder:purchase?null:'OC-245',currency:'USD',issuer:{name:purchase?'Proveedor de ejemplo':'HST Global Store',ruc:purchase?'0000000000001':'0000000000002'},customer:{name:purchase?'HST Global Store':'Cliente de ejemplo',ruc:'0000000000003'},subtotal:purchase?105:30,vatTotal:purchase?15.75:4.5,total:purchase?120.75:34.5,taxes:[{rate:15,base:purchase?105:30,amount:purchase?15.75:4.5}],warnings:[],items:[{code:'00017',name:purchase?'Matraz 500cc':'Matraces quinientos mililitros',description:null,quantity:purchase?10:2,unitPrice:purchase?12:15,discount:purchase?15:0,lineNet:purchase?105:30,vatRate:15,vatAmount:purchase?15.75:4.5,presentation:'Unidad',baseUnit:'unidad',pack:1,confidence:1}]});
const sale=make(false),buy=make(true);const empty={id:crypto.randomUUID(),invoice:'',purchase_order:'',customer:'',dated:'2026-12-02',stage:'prevista',notes:'',lines:[],expenses:[]};
const source=(doc,mode)=>({hash:(mode==='venta'?'a':'b').repeat(64),fileName:`${mode}.pdf`,mode,document:doc});
const selling=applyInvoice(empty,source(sale,'venta'),[{index:0,target:''}],true);
assert.equal(selling.invoice,sale.number);assert.equal(selling.customer,'Cliente de ejemplo');assert.equal(selling.lines[0].sell,'15');assert.equal(selling.lines[0].supplier,'');
const target=suggestedTarget(buy.items[0],selling.lines,'compra');assert.equal(target,selling.lines[0].id);
const both=applyInvoice(selling,source(buy,'compra'),[{index:0,target}],false);
assert.equal(both.lines.length,1);assert.equal(both.lines[0].qty,'2');assert.equal(both.lines[0].buy,'10.5');assert.equal(both.lines[0].supplier,'Proveedor de ejemplo');assert.equal(both.lines[0].credit,'');assert.equal(both.customer,'Cliente de ejemplo');
both.lines[0].credit='100';const validated=validateSaleAnalysis(both),totals=analysisTotals(validated);
assert.equal(totals.inputVAT,3.15);assert.equal(totals.gain,9);assert.equal(totals.vatBalance,1.35);assert.equal(validated.sources[1].document.vatTotal,15.75);
assert.throws(()=>applyInvoice(both,source(buy,'compra'),[{index:0,target}],false));
const noTariff=checkedInvoice({...buy,taxes:[],items:[{...buy.items[0],vatRate:null,vatAmount:null}]});assert.equal(noTariff.items[0].vatRate,null);
const uniform=checkedInvoice({...buy,items:[{...buy.items[0],vatRate:null}]});assert.equal(uniform.items[0].vatRate,15);
assert.ok(checkedInvoice({...buy,subtotal:104}).warnings.length>0);
assert.equal(checkedInvoice({...buy,issued:'2026-02-30'}).issued,null);
assert.throws(()=>applyInvoice(empty,source({...buy,currency:'EUR'},'compra'),[{index:0,target:''}],false));
const packDraft={...selling,lines:[{...selling.lines[0],pack:'10'}]};const packed=applyInvoice(packDraft,source(buy,'compra'),[{index:0,target}],false);assert.equal(packed.lines[0].buy,'105');
assert.throws(()=>applyInvoice({...selling,lines:[{...selling.lines[0],unit:'kg'}]},source(buy,'compra'),[{index:0,target}],false));
const gasto=applyInvoice(empty,source(buy,'gasto'),[],false);assert.equal(gasto.expenses[0].vat,'15.75');assert.equal(gasto.expenses[0].credit,'');
fs.mkdirSync('output/invoice-import',{recursive:true});fs.writeFileSync('output/invoice-import/fixture.json',JSON.stringify({sale,buy},null,2));
for(const purchase of [false,true]){
 const doc=make(purchase),n=purchase?10:2,net=purchase?105:30,vat=purchase?15.75:4.5;
 const xml=`<?xml version="1.0" encoding="UTF-8"?><factura id="comprobante" version="1.1.0"><infoTributaria><razonSocial>${purchase?'Proveedor de ejemplo':'HST Global Store'}</razonSocial><ruc>${doc.issuer.ruc}</ruc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>${purchase?'999999997':'999999998'}</secuencial></infoTributaria><infoFactura><fechaEmision>01/12/2026</fechaEmision><razonSocialComprador>${purchase?'HST Global Store':'__HST_OCR_TEST__'}</razonSocialComprador><identificacionComprador>0000000000003</identificacionComprador><totalSinImpuestos>${net}</totalSinImpuestos><totalDescuento>${purchase?15:0}</totalDescuento><totalConImpuestos><totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje><baseImponible>${net}</baseImponible><valor>${vat}</valor></totalImpuesto></totalConImpuestos><importeTotal>${net+vat}</importeTotal><moneda>DOLAR</moneda></infoFactura><detalles><detalle><codigoPrincipal>00017</codigoPrincipal><descripcion>${doc.items[0].name}</descripcion><cantidad>${n}</cantidad><precioUnitario>${doc.items[0].unitPrice}</precioUnitario><descuento>${purchase?15:0}</descuento><precioTotalSinImpuesto>${net}</precioTotalSinImpuesto><impuestos><impuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje><tarifa>15</tarifa><baseImponible>${net}</baseImponible><valor>${vat}</valor></impuesto></impuestos></detalle></detalles><infoAdicional><campoAdicional nombre="Orden de compra">OC-245</campoAdicional></infoAdicional></factura>`;
 fs.writeFileSync(`output/invoice-import/${purchase?'compra':'venta'}.xml`,xml);
}
const pdf=new jsPDF();pdf.setFontSize(18).text('FACTURA 001-001-000000012',15,20);pdf.setFontSize(11).text(['Proveedor de ejemplo - RUC 0000000000001','Fecha: 01/12/2026','Cliente: HST Global Store','Codigo 00017 - Matraz 500cc','Cantidad: 10 unidades','Precio unitario sin IVA: 12.00','Descuento: 15.00','Total neto de linea: 105.00','Subtotal: 105.00','IVA 15%: 15.75','TOTAL: 120.75'],15,33);pdf.save('output/invoice-import/factura-demo.pdf');
console.log('PASS: sale/purchase separation, supplier, equivalent names, quantities sold vs bought, discounts, exact input VAT, duplicates, package conversion and unknown tax.');
