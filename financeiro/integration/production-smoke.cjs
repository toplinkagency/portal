// Read-only smoke test of the deployed Pages shell and anonymous denial. Never writes financial records.
const assert=require('node:assert/strict');
const {version:expectedVersion}=require('./production-build.cjs');
const root=new URL(process.env.PAGES_URL);if(root.protocol!=='https:'||root.hostname!=='toplinkagency.github.io')throw Error('Unexpected Pages origin');if(!root.pathname.endsWith('/'))root.pathname+='/';
const sha=process.env.GITHUB_SHA;assert.match(sha,/^[a-f0-9]{40}$/);
const read=async file=>{const r=await fetch(new URL(file,root),{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Pages smoke failed: '+file+' status '+r.status);return r.text()};
(async()=>{
 let v;for(let i=0;i<20;i++){try{v=JSON.parse(await read('financeiro/version.json?sha='+sha));if(v.gitSha===sha)break}catch{}await new Promise(r=>setTimeout(r,3000))}
 assert.equal(v?.appVersion,expectedVersion);assert.equal(v?.gitSha,sha);
 const html=await read('financeiro/index.html?sha='+sha);assert.match(html,/noindex,nofollow/);assert.ok(html.includes(expectedVersion+' · Gestão financeira privada'),'Financeiro shell version mismatch');assert.match(html,/id="private" hidden/);assert.match(v.moduleBuildId,/^finance-[a-f0-9]{24}$/);assert.ok(html.includes('name="tla-finance-build-id" content="'+v.moduleBuildId+'"'));assert.ok(v.assets['update.mjs']);assert.ok((await read('financeiro/'+v.assets['update.mjs'])).includes('installFinanceUpdates'));
 const admin=await read('events/admin.html?sha='+sha);assert.match(admin,/<nav id="v5-nav"[\s\S]*?id="finance-menu-link"[^>]*hidden[\s\S]*?<\/nav>/);for(const name of ['tla-logo','tla-admin-shield']){const asset=html.match(new RegExp('\\.\\./events/('+name+'\\.[a-f0-9]{14}\\.(?:png|svg))'))?.[1];assert.ok(asset,'Missing fingerprinted brand asset '+name);const r=await fetch(new URL('events/'+asset,root),{signal:AbortSignal.timeout(20000)});assert.ok(r.ok,'Brand asset failed '+asset);assert.ok((await r.arrayBuffer()).byteLength>0)}assert.match(admin,/hidden=!isSuperAdmin/);assert.match(admin,/<a id="finance-menu-link" href="\.\.\/financeiro\/" target="_blank" rel="noopener noreferrer" hidden>/);
 assert.equal(JSON.parse(await read('events/version.json?sha='+sha)).gitSha,sha);
 const config=await read('financeiro/'+v.assets['config.mjs']);
 const url=JSON.parse(config.match(/export const url=(.+);/)[1]),key=JSON.parse(config.match(/export const key=(.+);/)[1]);
 assert.equal(url,'https://zuhozwndujsnnxkrcopk.supabase.co');assert.ok(key.startsWith('sb_publishable_')||(key.split('.').length===3&&JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon'));
 const response=await fetch(url+'/rest/v1/rpc/tla_finance_view',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_scope:'workbench',p_month:null}),signal:AbortSignal.timeout(20000)});
 assert.ok([401,403].includes(response.status),'Anonymous finance call expected denial; got '+response.status);
 await require('./backend-smoke.cjs').smokeBackend();
 console.log('Official Financeiro shell, exact deployed SHA, existing Events identity and anonymous denial verified.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
