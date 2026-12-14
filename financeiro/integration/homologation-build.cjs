// Local synthetic-data homologation only. No production config, no Events source copied.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const files=['index.html','finance.css','bootstrap.mjs','api.mjs','app.mjs','layout-ui.mjs','income-ui.mjs','update.mjs','beneficiary-ui.mjs','critical-confirmation.mjs','date-ui.mjs','expense-domain.mjs','expense-ui.mjs','planning-ui.mjs','events-ui.mjs','overview-ui.mjs','payment-list.mjs','payments-ui.mjs','report-domain.mjs','report-export.mjs','reports-ui.mjs','xlsx.mjs','coin-domain.mjs','coin-import.mjs','commercial-ui.mjs'];
const loginHtml='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Financeiro · Homologação local</title><link rel="stylesheet" href="../financeiro/finance.css"></head><body><header><div><span class="eyebrow">TLA FINANCEIRO · HOMOLOGAÇÃO</span><h1>Entrar</h1></div></header><main><aside class="notice">Ambiente local, descartável. Dados e contas fictícias. Não é o Admin de produção. Não introduza dados reais.</aside><section class="panel"><h2>Conta de teste</h2><form id="login"><label>Email de teste<input name="email" type="email" autocomplete="username" required></label><label>Senha de teste<input name="password" type="password" autocomplete="current-password" required></label><div class="actions"><button type="submit" class="primary">Entrar no Financeiro</button><button type="button" id="logout">Encerrar sessão</button></div><p id="status" role="status" aria-live="polite"></p></form></section></main><script type="module" src="./login.mjs"></script></body></html>';
const loginJs=`import {createClient} from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.0/+esm';
import {url,key} from '../financeiro/config.mjs';
const db=createClient(url,key),form=document.querySelector('#login'),status=document.querySelector('#status'),button=form.querySelector('[type=submit]');
form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;status.textContent='Verificando conta…';
 try{const values=new FormData(form);const {error}=await db.auth.signInWithPassword({email:String(values.get('email')),password:String(values.get('password'))});form.elements.password.value='';if(error)throw Error('Conta ou senha inválida.');
 const r=await db.rpc('tla_finance_view',{p_scope:'workbench',p_month:null});if(r.error){await db.auth.signOut({scope:'local'});throw Error('Acesso exclusivo ao Super Admin.')}
 location.replace('../financeiro/')}catch(e){status.textContent=e.message||'Falha de conexão.'}finally{button.disabled=false}});
document.querySelector('#logout').addEventListener('click',async()=>{await db.auth.signOut({scope:'local'});status.textContent='Sessão encerrada.'});`;
function buildLocal(target,url,key){
 const u=new URL(url);
 if(u.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('Only local Supabase URL allowed');
 if(typeof key!=='string'||!(key.startsWith('sb_publishable_')||key.split('.').length===3))throw Error('Public key required');
 if(key.split('.').length===3&&JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role!=='anon')throw Error('Only anon key allowed');
 if(fs.existsSync(target))throw Error('Target must be a new directory');
 fs.mkdirSync(path.join(target,'financeiro'),{recursive:true,mode:0o700});fs.mkdirSync(path.join(target,'events'));
 for(const f of files)fs.copyFileSync(path.join(root,f),path.join(target,'financeiro',f));
 for(const f of ['tla-logo.png','tla-admin-shield.svg'])fs.copyFileSync(path.join(root,'..','events',f),path.join(target,'events',f));
 fs.writeFileSync(path.join(target,'financeiro','config.mjs'),'export const url='+JSON.stringify(url)+';\nexport const key='+JSON.stringify(key)+';\n');
 fs.writeFileSync(path.join(target,'events','admin.html'),loginHtml);
 fs.writeFileSync(path.join(target,'events','login.mjs'),loginJs);
 fs.writeFileSync(path.join(target,'index.html'),'<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Homologação TLA</title><p>Ambiente local fictício. <a href="./events/admin.html">Entrar</a> · <a href="./financeiro/">Financeiro</a></p></html>');
}
module.exports={buildLocal,files};
