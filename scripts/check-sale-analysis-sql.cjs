/* eslint-disable @typescript-eslint/no-require-imports */
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite();await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
 await db.exec(fs.readFileSync('docs/product-pricing.sql','utf8'));await db.exec(fs.readFileSync('docs/sale-cost-analyses.sql','utf8'));
 await db.exec(fs.readFileSync('docs/sale-cost-pending-purchases.sql','utf8'));
 await db.exec('set role service_role;');
 const a=JSON.parse(fs.readFileSync('output/pdf/analysis-fixture.json','utf8'));
 const save=(v)=>db.query('select public.hst_save_sale_analysis($1,$2::jsonb)',[v.id,JSON.stringify(v)]);
 await save(a);await save(a);
 assert.equal((await db.query('select * from public.sale_cost_analyses')).rows.length,1);
 assert.equal((await db.query('select * from public.product_price_history')).rows.length,1);
 const changed={...a,invoice:'158',lines:[{...a.lines[0],buy:11}]};await save(changed);
 assert.equal(Number((await db.query('select buy from public.product_price_history')).rows[0].buy),11);
 const collision={...a,id:crypto.randomUUID(),invoice:'COLLISION'};
 await assert.rejects(save(collision));
 assert.equal((await db.query('select * from public.sale_cost_analyses')).rows.length,1);
 assert.equal((await db.query('select invoice from public.sale_cost_analyses')).rows[0].invoice,'158');
 const added={...changed,lines:[...changed.lines,{...changed.lines[0],id:crypto.randomUUID()}]};await save(added);
 assert.equal((await db.query('select * from public.product_price_history')).rows.length,2);
 await save(changed);assert.equal((await db.query('select * from public.product_price_history')).rows.length,1);
 const pending={...changed,lines:[{...changed.lines[0],supplier:'',buy:null,buy_vat:null}]};await save(pending);
 assert.equal((await db.query('select * from public.product_price_history')).rows.length,0);
 assert.equal((await db.query('select payload from public.sale_cost_analyses')).rows[0].payload.lines[0].buy,null);
 await save(changed);assert.equal((await db.query('select * from public.product_price_history')).rows.length,1);
 await db.exec('reset role;set role anon;');await assert.rejects(db.query('select * from public.sale_cost_analyses'));await assert.rejects(save(a));
 await db.close();console.log('PASS: atomic save, stable IDs, repeated save, update/removal, collision rollback and anonymous access denial.');
})().catch(e=>{console.error(e);process.exitCode=1;});

