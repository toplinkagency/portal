// Official Pages output. Explicit opt-in; no fixture, SQL, private document or test is copied.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..','..');
const files=['index.html','finance.css','bootstrap.mjs','api.mjs','app.mjs','layout-ui.mjs','income-ui.mjs','update.mjs','beneficiary-ui.mjs','critical-confirmation.mjs','date-ui.mjs','expense-domain.mjs','expense-ui.mjs','planning-ui.mjs','events-ui.mjs','overview-ui.mjs','payment-list.mjs','payments-ui.mjs','report-domain.mjs','report-export.mjs','reports-ui.mjs','xlsx.mjs','coin-domain.mjs','coin-import.mjs','commercial-ui.mjs'];
const version='1.1.14',project='https://zuhozwndujsnnxkrcopk.supabase.co';
function adminConfig(admin){
 const url=admin.match(/const SUPABASE_URL\s*=\s*"([^"]+)";/)?.[1],key=admin.match(/const SUPABASE_KEY\s*=\s*"([^"]+)";/)?.[1];
 if(url!==project||!key)throw Error('Finance release requires the same production project as Admin');
 if(key.startsWith('sb_publishable_'))return {url,key};
 if(key.split('.').length!==3||JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role!=='anon')throw Error('Only a public key is permitted');
 return {url,key};
}
function integrateFinanceNav(admin){
 const icons={"overview":"<svg class=\"tla-fin-icon\" width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z\"/></svg>","management":"<svg class=\"tla-fin-icon\" width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M10 15v6\"/></svg>","finance":"<svg class=\"tla-fin-icon\" width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M3 5h16a2 2 0 0 1 2 2v12H3z M21 10h-6a2 2 0 0 0 0 5h6M16 12.5h.1\"/></svg>"};
 for(const [view,label] of [['overview','Visão geral'],['management','Gestão']]){const re=new RegExp('(<button[^>]*data-view="'+view+'"[^>]*>)'+label+'(</button>)');if(!re.test(admin))throw Error('Missing Admin navigation: '+view);admin=admin.replace(re,(_,a,b)=>a+icons[view]+'<span>'+label+'</span>'+b)}
 const anchor=/<nav id="v5-nav"[^>]*>[\s\S]*?<\/nav>/;if(!anchor.test(admin))throw Error('Missing Admin navigation');return admin.replace(anchor,nav=>nav.replace('</nav>','<a id="finance-menu-link" href="../financeiro/" target="_blank" rel="noopener noreferrer" hidden>'+icons.finance+'<span>Financeiro</span></a></nav>'));
}
function financeBrand(html,admin){
 for(const [name,pattern] of [['tla-logo.png',/<image href="\.\/((?:tla-logo)(?:\.[a-f0-9]{14})?\.png)"/],['tla-admin-shield.svg',/<link rel="icon" type="image\/svg\+xml" href="\.\/((?:tla-admin-shield)(?:\.[a-f0-9]{14})?\.svg)"/]]){const asset=admin.match(pattern)?.[1];if(!asset)throw Error('Admin branding asset missing: '+name);html=html.replace('../events/'+name,'../events/'+asset)}return html;
}
function addFinanceProduction(target,{sha,buildId}){
 if(process.env.TLA_FINANCE_RELEASE!=='1')return;
 if(process.env.TLA_FINANCE_DEV==='1')throw Error('Cannot combine preview and release');
 if(!/^[a-f0-9]{40}$/.test(sha)||!(/^[a-zA-Z0-9._-]+$/).test(buildId))throw Error('Release requires an exact git SHA and build identity');
 const adminPath=path.join(target,'events','admin.html');let admin=fs.readFileSync(adminPath,'utf8');
 const {url,key}=adminConfig(admin);
 function replaceOnce(pattern,replacement){if(!pattern.test(admin))throw Error('Admin integration anchor missing');admin=admin.replace(pattern,()=>replacement)}
 admin=integrateFinanceNav(admin);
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
 let html=financeBrand(rewrite(source.get('index.html')),admin).replace('<aside class="notice">1.0.0-rc.2 · Ambiente de desenvolvimento isolado. Não utilize dados reais.</aside>','<aside class="notice" hidden></aside>');
 if(!html.includes(version+' · Gestão financeira privada')||!html.includes('noindex,nofollow'))throw Error('Unexpected Finance release HTML');
 // A separate content identity prevents an Events-only deployment from advertising a Finance update.
 const moduleBuildId='finance-'+crypto.createHash('sha256').update(html).update(JSON.stringify([...emitted].sort())).digest('hex').slice(0,24);
 const identity='<meta name="tla-finance-build-id" content="source-'+version+'">';
 if(!html.includes(identity))throw Error('Missing Finance build identity');
 html=html.replace(identity,'<meta name="tla-finance-build-id" content="'+moduleBuildId+'">');
 fs.writeFileSync(path.join(dest,'index.html'),html);
 fs.writeFileSync(path.join(dest,'version.json'),JSON.stringify({appVersion:version,gitSha:sha,buildId,moduleBuildId,assets:Object.fromEntries(emitted)},null,2)+'\n');
 fs.writeFileSync(adminPath,admin);
}
module.exports={addFinanceProduction,adminConfig,files,version,integrateFinanceNav,financeBrand};
