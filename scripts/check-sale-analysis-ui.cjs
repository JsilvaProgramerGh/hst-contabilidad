/* eslint-disable @typescript-eslint/no-require-imports */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict'),path=require('node:path');
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {validateSaleAnalysis}=require('../lib/sale-cost-analysis.ts');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));const store=new Map();let priceRecords=[];
 await page.route('**/api/product-pricing*',route=>route.fulfill({json:{records:priceRecords,more:false}}));
 await page.route('**/api/sale-cost-analyses*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(req.method()==='POST'){const analysis=validateSaleAnalysis(req.postDataJSON());store.set(analysis.id,analysis);priceRecords=analysis.lines.map(r=>({...r,source:'registro'}));return route.fulfill({json:{saved:true,id:analysis.id}});}
   if(url.searchParams.has('id'))return route.fulfill({json:{analysis:store.get(url.searchParams.get('id'))}});
   return route.fulfill({json:{analyses:[...store.values()].map(a=>({id:a.id,invoice:a.invoice,purchase_order:a.purchase_order,customer:a.customer,dated:a.dated,stage:a.stage})),more:false}});
 });
 await page.goto('http://localhost:3022/costos');await page.getByRole('button',{name:'+ Nueva venta',exact:true}).click();
 await page.getByLabel('Factura de venta (ej.: 157)',{exact:true}).fill('157');await page.getByLabel('Orden de compra del cliente').fill('OC-245');await page.getByLabel('Cliente / empresa',{exact:true}).fill('Cliente de prueba');
 await page.getByRole('button',{name:'+ Agregar producto',exact:true}).click();
 await page.getByLabel('Producto',{exact:true}).fill('Matraz 500 cc');await page.getByLabel('Proveedor / lugar de compra',{exact:true}).fill('Proveedor A');await page.getByLabel('Factura o proforma de compra',{exact:true}).fill('COMPRA-4389');
 await page.getByLabel('Cantidad destinada a esta venta').fill('2');await page.getByLabel('Compra por presentación · sin IVA').fill('10,50');await page.getByLabel('Venta por presentación · sin IVA').fill('15');
 await page.getByLabel('IVA compra (%)',{exact:true}).fill('15');await page.getByLabel('IVA venta (%)',{exact:true}).fill('15');await page.getByLabel('Crédito IVA elegible (%)',{exact:true}).fill('100');
 await page.getByText('Especificaciones, presentación y costos por producto',{exact:true}).click();await page.getByLabel('Otros costos netos por presentación').fill('0,50');
 await page.getByRole('button',{name:'+ Agregar gasto',exact:true}).click();await page.getByLabel('Concepto (envío, embalaje…)').fill('Envío');await page.getByLabel('Valor sin IVA',{exact:true}).fill('2');await page.getByLabel('IVA en dólares').fill('0,30');await page.getByLabel('Crédito IVA elegible (%)',{exact:true}).nth(1).fill('100');
 await page.getByText('$6.00',{exact:true}).waitFor();
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Guardar y descargar PDF',exact:true}).click()]);
 assert.equal(download.suggestedFilename(),'HST-Rentabilidad-157.pdf');await download.saveAs(path.resolve('output/pdf/HST-Informe-descargado-navegador.pdf'));
 assert.equal(store.size,1);const saved=[...store.values()][0];assert.equal(saved.lines[0].buy,10.5);assert.equal(saved.expenses[0].vat,.3);
 await page.getByLabel('Notas de la operación').fill('Conservar al cambiar de sección');await page.getByRole('button',{name:'Precios y proveedores',exact:true}).click();await page.getByRole('button',{name:'Análisis por venta y PDF',exact:true}).click();assert.equal(await page.getByLabel('Notas de la operación').inputValue(),'Conservar al cambiar de sección');
 await page.getByRole('button',{name:'Guardar venta',exact:true}).click();await page.getByText('Venta guardada.',{exact:false}).waitFor();assert.equal(store.size,1);
 await page.getByRole('button',{name:'Cerrar / descartar cambios',exact:true}).click();await page.reload();await page.getByRole('button',{name:'Abrir / editar',exact:true}).click();assert.equal(await page.getByLabel('Factura de venta (ej.: 157)',{exact:true}).inputValue(),'157');
 await page.screenshot({path:'../../outputs/HST-analisis-venta-prueba.png',fullPage:true,animations:'disabled'});
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 await browser.close();console.log('PASS: per-sale form, purchase reference, comma prices, expense VAT, $6 profit, save/reload, PDF download, retained draft and mobile layout.');
})().catch(e=>{console.error(e);process.exitCode=1;});
