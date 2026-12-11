// Official Pages output. Explicit opt-in; no fixture, SQL, private document or test is copied.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..','..');
const files=['index.html','finance.css','bootstrap.mjs','api.mjs','app.mjs','critical-confirmation.mjs','expense-domain.mjs','expense-ui.mjs','planning-ui.mjs','events-ui.mjs','payment-list.mjs','payments-ui.mjs','report-domain.mjs','report-export.mjs','reports-ui.mjs','xlsx.mjs'];
const version='1.0.0',project='https://zuhozwndujsnnxkrcopk.supabase.co';
function adminConfig(admin){
 const url=admin.match(/const SUPABASE_URL\s*=\s*"([^"]+)";/)?.[1],key=admin.match(/const SUPABASE_KEY\s*=\s*"([^"]+)";/)?.[1];
 if(url!==project||!key)throw Error('Finance release requires the same production project as Admin');
 if(key.startsWith('sb_publishable_'))return {url,key};
 if(key.split('.').length!==3||JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role!=='anon')throw Error('Only a public key is permitted');
 return {url,key};
}
function addFinanceProduction(target,{sha,buildId}){
 if(process.env.TLA_FINANCE_RELEASE!=='1')return;
 if(process.env.TLA_FINANCE_DEV==='1')throw Error('Cannot combine preview and release');
 if(!/^[a-f0-9]{40}$/.test(sha)||!(/^[a-zA-Z0-9._-]+$/).test(buildId))throw Error('Release requires an exact git SHA and build identity');
 const adminPath=path.join(target,'events','admin.html');let admin=fs.readFileSync(adminPath,'utf8');
 const {url,key}=adminConfig(admin);
 function replaceOnce(pattern,replacement){if(!pattern.test(admin))throw Error('Admin integration anchor missing');admin=admin.replace(pattern,()=>replacement)}
 replaceOnce(/<div id="v47-account-tools">/,'<div id="v47-account-tools"><a id="finance-menu-link" href="../financeiro/" hidden data-icon="wallet">Financeiro</a>');
 replaceOnce(/function showLogin\(message = ""\) \{/,'function showLogin(message = "") {\n  document.getElementById("finance-menu-link").hidden=true;');
 replaceOnce(/function showFirstPassword\(\) \{/,'function showFirstPassword() {\n  document.getElementById("finance-menu-link").hidden=true;');
 replaceOnce(/window\.TLASecurity\.start\(supabase,user\.id,isSuperAdmin\);/,'document.getElementById("finance-menu-link").hidden=!isSuperAdmin;\n  if(isSuperAdmin&&new URLSearchParams(location.search).get("return")==="financeiro"){location.replace("../financeiro/");return;}\n  window.TLASecurity.start(supabase,user.id,isSuperAdmin);');
 const dest=path.join(target,'financeiro');
 if(fs.existsSync(dest))throw Error('Finance destination already exists');
 fs.mkdirSync(dest,{recursive:true});
 const source=new Map(files.map(f=>[f,fs.readFileSync(path.join(root,'financeiro',f),'utf8')]));
 source.set('config.mjs','export const url='+JSON.stringify(url)+';\nexport const key='+JSON.stringify(key)+';\n');
 const emitted=new Map(),active=new Set();
 const rewrite=text=>text.replace(/\.\/([a-zA-Z0-9._-]+\.(?:mjs|css))/g,(m,f)=>source.has(f)?'./'+emit(f):m);
 function emit(f){if(emitted.has(f))return emitted.get(f);if(active.has(f))throw Error('Finance dependency cycle');active.add(f);const content=rewrite(source.get(f));const ext=path.extname(f),name=f.slice(0,-ext.length)+'.'+crypto.createHash('sha256').update(content).digest('hex').slice(0,14)+ext;fs.writeFileSync(path.join(dest,name),content);emitted.set(f,name);active.delete(f);return name}
 for(const f of source.keys())if(f!=='index.html')emit(f);
 const html=rewrite(source.get('index.html')).replace('1.0.0-rc.2 · Ambiente de desenvolvimento isolado. Não utilize dados reais.','1.0.0 · Gestão financeira privada');
 if(!html.includes('1.0.0 · Gestão financeira privada')||!html.includes('noindex,nofollow'))throw Error('Unexpected Finance release HTML');
 fs.writeFileSync(path.join(dest,'index.html'),html);
 fs.writeFileSync(path.join(dest,'version.json'),JSON.stringify({appVersion:version,gitSha:sha,buildId,assets:Object.fromEntries(emitted)},null,2)+'\n');
 fs.writeFileSync(adminPath,admin);
}
module.exports={addFinanceProduction,adminConfig,files,version};
