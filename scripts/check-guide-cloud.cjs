/* eslint-disable @typescript-eslint/no-require-imports */
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {newGuide,emptySender}=require('../lib/delivery-guide.ts');
const {libraryRequest,validateEntries}=require('../lib/guide-library.ts');
(async()=>{
 const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role bypassrls;');await db.exec(fs.readFileSync('docs/guide-cloud.sql','utf8'));
 const entry=(number='')=>{const g={...newGuide(emptySender),id:crypto.randomUUID(),number};return {kind:'guide',key:g.id,payload:g};};
 const save=async(entries,legacy=false,floor=0)=>(await db.query('select public.hst_save_guide_entries($1::jsonb,$2,$3) as result',[JSON.stringify(entries),legacy,floor])).rows[0].result;
 const first=entry('GE-000010');const parsed=libraryRequest.parse({entries:[first],legacy:true,floor:10});validateEntries(parsed.entries);
 await save([first],true,10);
 const second=entry('GE-000010');const migrated=await save([second],true,1);assert.equal(migrated.entries[0].payload.number,'GE-000011');assert.equal(migrated.entries[0].payload.previousNumber,'GE-000010');
 const attempts=Array.from({length:10},()=>entry('GE-999999'));const result=await Promise.all(attempts.map(e=>save([e])));
 assert.equal(new Set(result.map(r=>r.entries[0].payload.number)).size,10);
 assert.equal((await save([attempts[0]])).entries[0].payload.number,result[0].entries[0].payload.number);
 const updated={...first,payload:{...first.payload,observations:'Cloud edit'}};await save([updated]);await save([first],true,10);
 assert.equal((await db.query("select payload->>'observations' as note from public.delivery_guide_records where key=$1",[first.key])).rows[0].note,'Cloud edit');
 const dest={kind:'destination',key:'empresa prueba',payload:{company:'Empresa prueba',ruc:'',address:'Dirección',receiver:''}};await save([dest]);
 assert.equal((await db.query("select count(*)::int n from public.delivery_guide_records where kind='destination'")).rows[0].n,1);
 await db.exec('set role anon');await assert.rejects(save([entry()]));await assert.rejects(db.query('select * from public.delivery_guide_records'));await db.close();
 console.log('PASS: shared counter, concurrent allocation, retry idempotency, legacy floor/collisions, no legacy overwrite, destinations and restricted permissions.');
})().catch(e=>{console.error(e);process.exitCode=1;});

