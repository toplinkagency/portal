// Build only when explicitly selected for an isolated Supabase test environment.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {integrateFinanceNav,financeBrand}=require('./production-build.cjs');
function addFinancePreview(target){
 if(process.env.TLA_FINANCE_DEV!=='1')return;
 if(process.env.GITHUB_ACTIONS==='true')throw Error('Finance preview must never enter the publishing workflow');
 const url=process.env.TLA_FINANCE_SUPABASE_URL||'',key=process.env.TLA_FINANCE_SUPABASE_KEY||'';
 const u=new URL(url);
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.hostname.replace(/\.$/,'')==='zuhozwndujsnnxkrcopk.supabase.co'||!key)throw Error('An isolated Supabase URL and public key are required');
 if(u.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw Error('Use HTTPS outside localhost');
 if(!(key.startsWith('sb_publishable_')||key.split('.').length===3))throw Error('Use only a public key');
 if(key.split('.').length===3){const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'));if(claims.role!=='anon')throw Error('Use only an anon key')}
 const files=['index.html','finance.css','bootstrap.mjs','api.mjs','app.mjs','layout-ui.mjs','income-ui.mjs','update.mjs','beneficiary-ui.mjs','critical-confirmation.mjs','date-ui.mjs','expense-domain.mjs','expense-ui.mjs','planning-ui.mjs','events-ui.mjs','overview-ui.mjs','payment-list.mjs','payments-ui.mjs','report-domain.mjs','report-export.mjs','reports-ui.mjs','xlsx.mjs','coin-domain.mjs','coin-import.mjs','commercial-ui.mjs'];
 const dest=path.join(target,'financeiro');fs.mkdirSync(dest,{recursive:true});
 for(const f of files)fs.copyFileSync(path.join(root,'financeiro',f),path.join(dest,f));
 fs.writeFileSync(path.join(dest,'config.mjs'),'export const url='+JSON.stringify(url)+';\nexport const key='+JSON.stringify(key)+';\n');
 const adminPath=path.join(target,'events','admin.html');let admin=fs.readFileSync(adminPath,'utf8');
 function replaceOnce(pattern,replacement){if(!pattern.test(admin))throw Error('Admin integration anchor missing');admin=admin.replace(pattern,()=>replacement)}
 replaceOnce(/const SUPABASE_URL\s*=\s*"[^"]+";/,'const SUPABASE_URL = '+JSON.stringify(url)+';');
 replaceOnce(/const SUPABASE_KEY\s*=\s*"[^"]+";/,'const SUPABASE_KEY = '+JSON.stringify(key)+';');
 admin=integrateFinanceNav(admin);
 const htmlPath=path.join(dest,'index.html');fs.writeFileSync(htmlPath,financeBrand(fs.readFileSync(htmlPath,'utf8'),admin));
 replaceOnce(/function showLogin\(message = ""\) \{/,'function showLogin(message = "") {\n  document.getElementById("finance-menu-link").hidden=true;');
 replaceOnce(/function showFirstPassword\(\) \{/,'function showFirstPassword() {\n  document.getElementById("finance-menu-link").hidden=true;');
 const anchor='window.TLASecurity.start(supabase,user.id,isSuperAdmin);';
 replaceOnce(new RegExp(anchor.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')), 'document.getElementById("finance-menu-link").hidden=!isSuperAdmin;\n  if(isSuperAdmin&&new URLSearchParams(location.search).get("return")==="financeiro"){location.replace("../financeiro/");return;}\n  '+anchor);
 fs.writeFileSync(adminPath,admin);
}
module.exports={addFinancePreview};
