/* eslint-disable @typescript-eslint/no-require-imports */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {validatePriceRecord}=require('../lib/product-pricing.ts');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let saved;let records=[{id:'12345678-1234-1234-1234-123456789012',product:'Matraz 500 ml',details:'',group_key:'500ml matraz',supplier:'Proveedor A',reference:'A-001',dated:'2026-12-01',unit:'unidad',pack:1,qty:2,buy:10,sell:15,buy_vat:15,sell_vat:15,credit:100,extra:0,availability:'disponible',status:'oferta',source:'registro'},
 {id:'12345678-1234-1234-1234-123456789013',product:'Matraces quinientos mililitros',details:'',group_key:'500ml matraz',supplier:'Proveedor B',reference:'B-001',dated:'2026-12-01',unit:'unidad',pack:10,qty:1,buy:90,sell:null,buy_vat:15,sell_vat:null,credit:100,extra:0,availability:'desconocida',status:'oferta',source:'registro'}];
 await page.route('**/api/product-pricing*',async route=>{
  if(route.request().method()==='POST'){saved=route.request().postDataJSON();records.push({...validatePriceRecord(saved),source:'registro'});await route.fulfill({json:{saved:true,id:saved.id}});}
  else await route.fulfill({json:{records,more:false}});
 });
 await page.goto('http://localhost:3022/costos');
 await page.getByRole('button',{name:'Precios y proveedores',exact:true}).click();
 await page.locator('tbody').getByText('Proveedor A',{exact:true}).waitFor();
 await page.getByLabel('Buscar producto').fill('matraz 500cc');
 assert.equal(await page.locator('tbody tr').count(),2);
 await page.getByRole('button',{name:'Comparar',exact:true}).first().click();
 assert.match(await page.locator('article').filter({hasText:'Menor precio registrado'}).innerText(),/Proveedor B/);
 await page.getByRole('button',{name:'+ Registrar precio'}).click();
 await page.getByLabel('Nombre del producto',{exact:true}).fill('matraz 500 cc');
 await page.getByLabel('Proveedor / lugar de compra').fill('Proveedor C');
 await page.getByLabel('Precio de compra por presentación').fill('10,50');
 await page.getByLabel('Precio de venta por presentación').fill('15');
 await page.getByLabel('IVA de compra (%)',{exact:true}).fill('15');
 await page.getByLabel('IVA de venta (%)',{exact:true}).fill('15');
 await page.getByLabel('IVA de compra elegible').fill('100');
 await page.getByRole('button',{name:'Guardar registro',exact:true}).click();
 await page.getByText('Registro guardado.',{exact:false}).waitFor();
 assert.equal(saved.buy,'10,50');assert.equal(saved.product,'matraz 500 cc');
 await page.reload();await page.getByRole('button',{name:'Precios y proveedores',exact:true}).click();await page.locator('tbody').getByText('Proveedor C',{exact:true}).waitFor();
 assert.ok(!(await page.locator('tbody').innerText()).includes('NaN'));
 await page.screenshot({path:'../../outputs/HST-costos-rentabilidad-prueba.png',fullPage:true,animations:'disabled'});
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 await browser.close();console.log('PASS: equivalent search, cheapest per unit, comma input, save/reload, mobile layout and no page errors.');
})().catch(e=>{console.error(e);process.exitCode=1;});
