// Verify dump coverage without printing any SQL, rows or personal data.
const fs=require('node:fs'),readline=require('node:readline');
const commercialTables=['saved_fields','coin_price_tables','coin_cost_rates','coin_preferences','coin_sales','coin_imports'];
const incomeTables=['financial_partners','income_categories','income_entries','income_receipts'];
const tables=['methods','categories','beneficiaries','settings','audit','expenses','payments','reversals','requests','financial_events','event_presentations','event_sponsors','prize_allocations','prize_movements','prize_reversals','payment_profiles','reminders','confirmations','confirmation_attempts','beneficiary_categories','beneficiary_methods'];
async function inventory(path,kind){
 const found=new Set();
 const reader=readline.createInterface({input:fs.createReadStream(path),crlfDelay:Infinity});
 const prefix=kind==='schema'?/^CREATE TABLE (?:IF NOT EXISTS )?(?:"tla_finance"|tla_finance)\.(?:"([a-z_]+)"|([a-z_]+))\s*\(/i:/^COPY (?:"tla_finance"|tla_finance)\.(?:"([a-z_]+)"|([a-z_]+))\s*\(/i;
 // Data rows may themselves begin with COPY text; skip until PostgreSQL's terminator.
 let inCopy=false;
 for await(const line of reader){
  if(kind==='data'&&inCopy){if(line==='\\.')inCopy=false;continue}
  if(kind==='data'&&/^COPY .+ FROM stdin;$/i.test(line))inCopy=true;
  const m=prefix.exec(line);if(m)found.add(m[1]||m[2]);
 }
 return found;
}
async function verify(schema,data){
 const s=await inventory(schema,'schema'),d=await inventory(data,'data');
 const required=commercialTables.some(t=>s.has(t)||d.has(t))?[...tables,...incomeTables,...commercialTables]:incomeTables.some(t=>s.has(t)||d.has(t))?[...tables,...incomeTables]:tables;
 const missing=required.filter(t=>!s.has(t)||!d.has(t));
 if(missing.length)throw Error('Financeiro backup coverage incomplete: '+missing.join(', '));
 return required.length;
}
module.exports={verify,tables,incomeTables,commercialTables};
if(require.main===module)verify(process.argv[2],process.argv[3]).then(n=>console.log('Financeiro backup coverage: '+n+' required tables in schema and COPY data.')).catch(e=>{console.error(e.message);process.exitCode=1});
