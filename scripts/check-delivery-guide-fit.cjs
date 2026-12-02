/* eslint-disable @typescript-eslint/no-require-imports */
const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict'),path=require('node:path');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {generateDeliveryGuide}=require('../lib/pdf/deliveryGuidePdf.ts');
const {newGuide,emptySender}=require('../lib/delivery-guide.ts');
const output=path.resolve('output/pdf/guide-fit');fs.mkdirSync(output,{recursive:true});
const base=newGuide({...emptySender,name:'EMPRESA DE DEMOSTRACIÓN',ruc:'0000000000001',email:'ejemplo@example.com',origin:'Avenida de demostración y calle de ejemplo, ciudad de demostración - Ecuador'});
Object.assign(base,{number:'GE-DEMO',vehicle:{plate:'DEMO-001',vehicleType:'Sedán',color:'Azul',driver:'Conductor de demostración',driverId:'0000000000'},destination:{company:'Cliente de demostración',ruc:'0000000000002',address:'Dirección de entrega de demostración',receiver:''},dispatchDate:'2026-12-02',dispatchTime:'07:00',deliveryDate:'2026-12-02',deliveryTime:'08:00',invoice:'151',order:'451',packages:'1',receivedBy:'Persona de recepción',receivedDate:'2026-12-02',receivedTime:'09:00'});
const products=[['Frasco graduado 250 ml','Graduado con tapa azul'],['Frasco graduado 500 ml','Graduado con tapa azul'],['Matraz Erlenmeyer 500 ml','De vidrio'],['Pipeta aforada','Capacidad de 10 ml'],['Embudo extragrande','De plástico'],['Encendedor de mango','Presentación individual'],['Desinfectante','Un litro'],['Algodón hidrófilo 450 g','Rollo de 450 g'],['Algodón hidrófilo 500 g','Rollo de 500 g'],['Plástico Stretch Film','Ancho de 12 cm'],['Jeringa descartable 10 cc','Estéril'],['Motor de demostración','Voltaje de 110 V'],['Filtros de jeringa','Membrana PTFE de 0.45 micras']];
for(const n of [0,1,5,13,30,100,300]){
 const guide={...base,items:Array.from({length:n},(_,i)=>({code:`FIT${String(i+1).padStart(3,'0')}`,product:products[i%products.length][0],details:products[i%products.length][1],quantity:String(i+1),presentation:i%2?'Paquete por 3 unidades':'Unidad'}))};
 const doc=generateDeliveryGuide(guide);assert.equal(doc.getNumberOfPages(),1,`${n} products must fit`);assert.ok(Math.abs(doc.internal.pageSize.getHeight()-297)<.1);doc.save(path.join(output,`guide-${n}.pdf`));
}
const long={...base,observations:'Observaciones extensas para comprobar que el texto completo se mantiene. '.repeat(100),items:[{code:'LONG001',product:'Producto con especificaciones extensas '.repeat(12),details:'Descripción completa '.repeat(20),quantity:'1',presentation:'Unidad'}]};
const realistic={...base,items:products.map(([product,details],i)=>({code:`CODIGO LABORATORIO ${String(i+1).padStart(3,'0')}`,product,details,quantity:String(i+1),presentation:i%2?'Paquete por 3 unidades':'Rollo de 500 g'}))};
const realisticDoc=generateDeliveryGuide(realistic);assert.equal(realisticDoc.getNumberOfPages(),1);realisticDoc.save(path.join(output,'guide-realistic-13.pdf'));
const longDoc=generateDeliveryGuide(long);assert.equal(longDoc.getNumberOfPages(),1);longDoc.save(path.join(output,'guide-long.pdf'));
console.log('PASS: A4 single page for blank, 1, 5, 13, 30, 100, 300 products and extensive notes.');
