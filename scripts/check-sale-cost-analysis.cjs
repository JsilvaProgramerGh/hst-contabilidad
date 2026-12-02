/* eslint-disable @typescript-eslint/no-require-imports */
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {validateSaleAnalysis,analysisTotals}=require('../lib/sale-cost-analysis.ts');
const {saleCostPDF}=require('../lib/pdf/saleCostPDF.ts');
const id=()=>crypto.randomUUID();
const draft={id:id(),invoice:'157',purchase_order:'OC-245',customer:'CLIENTE DE DEMOSTRACIÓN',dated:'2026-12-01',stage:'prevista',notes:'Ejemplo de prueba con datos ficticios.',
 lines:[{id:id(),product:'Matraz 500 ml',details:'Borosilicato, clase A',supplier:'Proveedor de ejemplo',reference:'COMPRA-4389',dated:'2026-12-01',unit:'unidad',pack:'1',qty:'2',buy:'10,50',sell:'15',buy_vat:'15',sell_vat:'15',credit:'100',extra:'0,50',availability:'desconocida',status:'oferta'}],
 expenses:[{id:id(),description:'Envío y embalaje',supplier:'Transportista de ejemplo',reference:'ENV-001',net:'2',vat:'0,30',credit:'100'}]};
const a=validateSaleAnalysis(draft),t=analysisTotals(a);
assert.equal(t.buy,21);assert.equal(t.sell,30);assert.equal(t.inputVAT,3.45);assert.equal(t.outputVAT,4.5);
assert.equal(t.credit,3.45);assert.equal(t.invoiceTotal,34.5);assert.equal(t.cost,24);assert.equal(t.gain,6);assert.equal(t.vatBalance,1.05);assert.equal(t.margin,20);
assert.equal(t.issues.length,0);assert.equal(analysisTotals({...a,expenses:[{...a.expenses[0],credit:0}]}).gain,5.7);
assert.equal(analysisTotals({...a,lines:[{...a.lines[0],credit:null,buy_vat:0}],expenses:[]}).gain,8);
assert.equal(analysisTotals({...a,lines:[{...a.lines[0],buy:null}]}).gain,null);
assert.equal(analysisTotals({...a,lines:[{...a.lines[0],sell_vat:null}]}).vatBalance,null);
assert.throws(()=>validateSaleAnalysis({...draft,lines:[draft.lines[0],draft.lines[0]]}));
assert.throws(()=>validateSaleAnalysis({...draft,expenses:[{...draft.expenses[0],net:'-1'}]}));
assert.throws(()=>validateSaleAnalysis({...draft,dated:'2026-02-30'}));
const output=path.resolve('output/pdf');fs.mkdirSync(output,{recursive:true});
assert.equal(saleCostPDF(a).getNumberOfPages(),1);
saleCostPDF(a).save(path.join(output,'HST-Informe-rentabilidad-muestra.pdf'));
saleCostPDF(a,{detailed:true}).save(path.join(output,'HST-Informe-rentabilidad-anexos.pdf'));
assert.equal(saleCostPDF({...a,lines:[{...a.lines[0],buy:null}],expenses:[]}).getNumberOfPages(),1);
const many={...a,lines:Array.from({length:100},(_,i)=>({...a.lines[0],id:id(),product:`Producto ${String(i+1).padStart(3,'0')} - Matraz 500 ml`,supplier:`Proveedor ${i%5+1} de materiales de laboratorio`,details:'Borosilicato clase A, presentación individual, especificaciones de prueba para verificar la continuidad del detalle.'}))};
saleCostPDF(many).save(path.join(output,'HST-Informe-rentabilidad-100-productos.pdf'));
fs.writeFileSync(path.join(output,'analysis-fixture.json'),JSON.stringify(a,null,2));
console.log('PASS: invoice-level profit, expenses, exact line VAT rounding, credit, missing values, validation and PDF fixtures (1/100 products).');

