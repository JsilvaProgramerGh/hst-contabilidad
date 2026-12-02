/* eslint-disable @typescript-eslint/no-require-imports */
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role bypassrls;');await db.exec(fs.readFileSync('docs/invoice-reader-limits.sql','utf8'));await db.exec('set role service_role;');
const claim=async key=>(await db.query('select public.hst_claim_invoice_read($1) as allowed',[key])).rows[0].allowed;
assert.equal(await claim('invalid'),false);
for(let client=0;client<4;client++){const key=String(client).repeat(64);for(let i=0;i<5;i++)assert.equal(await claim(key),true);assert.equal(await claim(key),false);}
assert.equal(await claim('f'.repeat(64)),false);
await db.exec("update public.invoice_read_limits set expires=now()-interval '1 day';");assert.equal(await claim('a'.repeat(64)),true);
await db.exec('reset role;set role anon;');await assert.rejects(claim('a'.repeat(64)));await db.close();console.log('PASS: shared daily/hourly limits, invalid IDs, expiration and anonymous denial.');})().catch(e=>{console.error(e);process.exitCode=1;});
