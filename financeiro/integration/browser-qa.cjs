// Synthetic browser API only; no real user data, no network to production.
const {chromium,firefox,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const fixture={
 today:'2026-12-11',nextRollover:'2026-12-13T13:00',settings:{version:'1',coinsPerUsd:'9900',payableAfterDays:1,dueAfterDays:5,reminderLeadDays:1,reminderTime:'09:00'},
 methods:[{id:'m',name:'PIX',type:'money',active:true,detailKind:'pix',version:'1'},{id:'coins',name:'Moedas Poppo',type:'coins',active:true,detailKind:'poppo',version:'1'}],
 categories:[{id:'c',name:'Eventos',active:true,version:'1'}],
 beneficiaries:[{id:'b',name:'Beneficiário Demo',active:true,version:'1',categoryId:'c',methodId:'m',poppo:'0000123',profileMethods:['m']}],
 expenses:[{id:'e',version:'2',beneficiaryId:'b',beneficiaryName:'Beneficiário Demo',poppo:'0000123',categoryId:'c',categoryName:'Eventos',methodId:'m',methodName:'PIX',purpose:'Apresentação Demo',activityDate:'2026-12-05',payableDate:'2026-12-06',dueDate:'2026-12-10',currency:'USD',rate:'1',planned:'50',due:'50',balance:'50',plannedUsd:'50',dueUsd:'50',balanceUsd:'50',paidUsd:'0',workState:'fulfilled',paymentState:'unpaid',payments:[]}],financialEvents:[],operationalEvents:[]
};
const boot=(state,denied=false)=>`import {mount} from './app.mjs';
let state=${JSON.stringify(state)},callback,denied=${denied};window.qaProfileReads=0;window.qaPaidDate=null;
const ok=data=>({data,error:null});
const db={functions:{invoke:async()=>ok({proof:'fixture-proof'})},auth:{getSession:async()=>({data:{session:{user:{id:'demo'}}},error:null}),onAuthStateChange:fn=>{callback=fn;return {data:{subscription:{unsubscribe(){}}}}}},rpc:async(name,args)=>{
 if(denied)return {data:null,error:{code:'42501'}};
 if(name==='tla_finance_expense_page')return ok({items:args.p_view==='agenda'?[]:state.expenses,next:null});
 if(name==='tla_finance_reminders')return ok({items:[],history:[],rollover:'2026-12-13T13:00',localTime:'2026-12-11T09:00'});
 if(name==='tla_finance_payment_list')return ok({method:'PIX',detailKind:'pix',today:state.today,until:args.p_until,from:args.p_from,rows:[{id:'e',beneficiaryId:'b',name:'Beneficiário Demo',dueDate:'2026-12-10',currency:'USD',balance:'50',identifierType:'Email',identifier:'demo@example.invalid',holder:'Titular Demo'}]});
 if(name==='tla_finance_profile_read'||(name==='tla_finance_profile'&&args.p_action==='read')){window.qaProfileReads++;return ok({profile:{version:'1',identifierType:'Email',identifier:'demo@example.invalid',holder:'Titular Demo',extra:''}})};
 if((name==='tla_finance_expense'||(name==='tla_finance_workbench_mutation'&&args.p_domain==='expense'))&&args.p_action==='pay'){window.qaPaidDate=args.p_values.paidDate;state.expenses[0]={...state.expenses[0],version:'3',balance:'0',balanceUsd:'0',paymentState:'paid',paidUsd:'50',payments:[{id:'p',methodId:'m',methodName:'PIX',currency:'USD',rate:'1',amount:'50',allocated:'50',usd:'50',paidDate:state.today,reversal:null}]};return ok(state)}
 return ok(state)
}};
window.testSignout=()=>callback('SIGNED_OUT',null);
mount(db);`;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');const name=u.pathname.split('/').pop()||'index.html';
 if(name==='bootstrap.mjs'){res.setHeader('Content-Type','text/javascript');return res.end(boot(fixture,u.searchParams.get('deny')==='1'))}
 if(!/^[a-z0-9.-]+$/.test(name))return res.writeHead(404).end();
 const brand=['tla-logo.png','tla-admin-shield.svg'].includes(name);const f=brand?path.join(root,'..','events',name):path.join(root,name);if(!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();
 res.setHeader('Content-Type',name.endsWith('.mjs')?'text/javascript':name.endsWith('.css')?'text/css':name.endsWith('.png')?'image/png':name.endsWith('.svg')?'image/svg+xml':'text/html');
 res.end(fs.readFileSync(f));
});
async function updateCheck(page,url){
 const old='finance-'+'a'.repeat(24),next='finance-'+'b'.repeat(24);
 let release=old,served=old,probes=0;
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 await page.route('**/version.json?*',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({appVersion:release===old?'1.1.4':'1.1.5',moduleBuildId:release})}));
 await page.route('**/index.html*',route=>{const u=new URL(route.request().url());if(u.searchParams.has('tla_finance_html_probe'))probes++;const body=html.replace('content="source-1.1.4"','content="'+served+'"');return route.fulfill({contentType:'text/html',body});});
 await page.goto(url);await page.locator('#private').waitFor({state:'visible'});
 const check=page.getByRole('button',{name:'Verificar atualizações do Financeiro'});await check.waitFor();await check.click();await page.getByText('O Financeiro está atualizado.',{exact:true}).waitFor();
 release=next;await check.click();await page.locator('#finance-update').waitFor();await noOverflow(page,'finance update banner');
 const apply=page.getByRole('button',{name:'Atualizar agora',exact:true});await apply.click();await page.getByText('A publicação ainda está em andamento. Tente novamente.',{exact:true}).waitFor();assert.equal(probes,1);
 await page.locator('nav').getByRole('button',{name:'Beneficiários',exact:true}).click();await page.getByRole('button',{name:'Editar',exact:true}).first().click();await page.locator('#editor').waitFor({state:'visible'});const input=page.locator('#editor input[type=text]').first();await input.fill('Alteração não guardada');
 // A programmatic click verifies the handler's own guard even if the native modal blocks background pointer events.
 await apply.evaluate(n=>n.click());assert.equal(probes,1);assert.equal(await input.inputValue(),'Alteração não guardada');assert.ok(await page.locator('#editor').isVisible());
 await page.locator('#editor').getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Mais tarde',exact:true}).click();assert.equal(await page.locator('#finance-update').isVisible(),false);await check.click();await page.locator('#finance-update').waitFor();
 served=next;const navigation=page.waitForURL(u=>u.searchParams.get('tla_finance_build')===next);await apply.click();await navigation;await page.locator('#private').waitFor({state:'visible'});assert.equal(await page.locator('#finance-update').isVisible(),false);assert.equal(probes,2);
 await page.unroute('**/version.json?*');await page.unroute('**/index.html*');
}
async function noOverflow(page,label){const d=await page.evaluate(()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth}));assert.ok(d.s<=d.w+1,label+' overflow: '+JSON.stringify(d))}
const makeCalendarFixture=()=>{
 const e=fixture.expenses[0],forecast=(id,date,extra={})=>({...e,id,dueDate:date,activityDate:date,payableDate:date,workState:'pending',planned:'30',plannedUsd:'30',due:null,dueUsd:null,balance:'0',balanceUsd:'0',payments:[],...extra});
 return {...fixture,categories:[...fixture.categories,{id:'c2',name:'Design',active:true,version:'1'}],beneficiaries:[...fixture.beneficiaries,{id:'b2',name:'Outro Demo',active:true,categoryId:'c2',methodId:'coins',version:'1'}],expenses:[
 {...e,id:'paid',dueDate:'2026-12-05',balance:'0',balanceUsd:'0',paymentState:'paid',payments:[{id:'p1',methodId:'m',methodName:'PIX',currency:'USD',rate:'1',amount:'50',allocated:'50',usd:'50',paidDate:'2026-12-05',reversal:null}]},
 {...e,id:'overdue',dueDate:'2026-12-10'}, {...e,id:'due',dueDate:'2026-12-11'},
 forecast('forecast','2026-12-23',{beneficiaryId:'b2',beneficiaryName:'Outro Demo',categoryId:'c2',categoryName:'Design',methodId:'coins',methodName:'Moedas Poppo',currency:'COINS',planned:'250000',plannedUsd:'25.25',rate:'9900'}),
 forecast('mixed','2026-12-11'),forecast('unknown','2026-12-15',{planned:null,plannedUsd:null}),forecast('shifted','2026-12-20',{activityDate:'2026-12-15',payableDate:'2026-12-16',purpose:'Balloon Challenge'}),forecast('cross','2027-01-01'),forecast('last','2026-12-31')
 ],financialEvents:[{id:'ev',name:'Evento Demo',activityDate:'2026-12-14',presentationIds:['forecast'],allocations:[{id:'prize',winner:'Vencedor Demo',payBeneficiaryId:'b2',payMethodId:'m',payDueDate:'2026-12-18',tlaTargetUsd:'20'}],movements:[]}]}};
async function calendarCheck(page,width,browserName,url){
 await page.unroute('**/bootstrap.mjs');await page.route('**/bootstrap.mjs',route=>route.fulfill({contentType:'text/javascript',body:boot(makeCalendarFixture())}));await page.goto(url);
 await page.locator('#private').waitFor({state:'visible'});await page.locator('nav').getByRole('button',{name:'Calendário',exact:true}).click();
 const grid=page.locator('.finance-calendar-display');await grid.waitFor();
 const cell=d=>page.locator('[data-date="'+d+'"]');assert.equal(await page.getByRole('button',{name:'Atividades',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await cell('2026-12-15').getAttribute('data-kind'),'forecast');assert.equal(await cell('2026-12-20').getAttribute('data-kind'),'empty');await cell('2026-12-15').click();const shifted=page.locator('.finance-calendar-detail').filter({hasText:'Balloon Challenge'});assert.match(await shifted.innerText(),/Atividade: 15\/12\/26.*Vencimento: 20\/12\/26/s);if(width===1440){await shifted.getByText('Ver lançamento',{exact:true}).click();await shifted.getByRole('button',{name:'Corrigir',exact:true}).click();const editor=page.locator('#editor'),date=editor.getByLabel('Data da atividade',{exact:true});assert.equal(await date.inputValue(),'15/12/26');await date.fill('16/12/26');await date.press('Tab');assert.equal(await editor.locator('input[name=activityDate]').inputValue(),'2026-12-16');await editor.getByText('Configurações avançadas',{exact:true}).click();assert.equal(await editor.getByLabel('Vencimento',{exact:true}).inputValue(),'21/12/26');await editor.getByRole('button',{name:'Cancelar',exact:true}).click()}await page.getByRole('button',{name:'Pagamentos',exact:true}).click();assert.equal(await cell('2026-12-20').getAttribute('data-kind'),'forecast');if(width===1440){await page.reload();await page.locator('#private').waitFor({state:'visible'});await page.locator('nav').getByRole('button',{name:'Calendário',exact:true}).click();await grid.waitFor();assert.equal(await page.getByRole('button',{name:'Pagamentos',exact:true}).getAttribute('aria-pressed'),'true')}await cell('2026-12-11').click();for(const [d,kind] of [['05','paid'],['10','overdue'],['11','mixed'],['23','forecast'],['01','empty'],['15','forecast'],['18','due']])assert.equal(await cell('2026-12-'+d).getAttribute('data-kind'),kind);
 const backgrounds=await page.locator('.finance-calendar-day:not(.empty)').evaluateAll(nodes=>[...new Set(nodes.map(n=>getComputedStyle(n).backgroundColor))]);assert.ok(backgrounds.length>=5,'All five populated calendar states must have distinct backgrounds');
 assert.equal(await cell('2026-12-11').getAttribute('aria-current'),'date');assert.equal(await cell('2026-12-11').getAttribute('aria-pressed'),'true');
 await cell('2026-12-05').click();assert.equal(await cell('2026-12-05').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.finance-calendar-detail.paid').count(),1);
 await cell('2026-12-23').click();assert.match(await page.locator('.finance-calendar-detail').innerText(),/250,000 Coins/);
 await cell('2026-12-15').click();assert.match(await page.locator('.finance-calendar-detail').innerText(),/A definir/);
 await cell('2026-12-18').click();await page.getByRole('button',{name:'Ver evento',exact:true}).waitFor();assert.match(await page.locator('.finance-calendar-detail').innerText(),/Evento Demo/);
 const filters=page.locator('.finance-calendar-filters');await filters.locator('summary').click();
 for(const [label,value] of [['Beneficiário','b2'],['Categoria','c2'],['Método','coins'],['Evento','ev'],['Estado','forecast']]){
  await filters.getByLabel(label,{exact:true}).selectOption(value);assert.equal(await cell('2026-12-23').getAttribute('data-kind'),'forecast');assert.equal(await cell('2026-12-05').getAttribute('data-kind'),'empty');await filters.getByLabel(label,{exact:true}).selectOption('');
 }
 await filters.locator('summary').click();await cell('2026-12-11').click();await noOverflow(page,'calendar monthly '+width);
 if(width<=390){const mobile=await page.locator('.finance-calendar-amount-compact').first().evaluate(n=>({visible:getComputedStyle(n).display!=='none',nowrap:getComputedStyle(n).whiteSpace,over:n.scrollWidth>n.clientWidth+1}));assert.deepEqual(mobile,{visible:true,nowrap:'nowrap',over:false});const modes=await page.locator('.finance-calendar-modes button>span').evaluateAll(nodes=>nodes.map(n=>({nowrap:getComputedStyle(n).whiteSpace,over:n.scrollWidth>n.clientWidth+1})));assert.ok(modes.every(n=>n.nowrap==='nowrap'&&!n.over),'Mobile mode labels must fit on one line');}
 if(process.env.TLA_CALENDAR_EVIDENCE&&(width===390||width===1440)){fs.mkdirSync(process.env.TLA_CALENDAR_EVIDENCE,{recursive:true});await page.locator('.finance-overview').screenshot({path:path.join(process.env.TLA_CALENDAR_EVIDENCE,browserName+'-'+width+'-monthly.png')})}
 await cell('2026-12-31').click();await page.getByRole('button',{name:'Semanal',exact:true}).click();await cell('2027-01-01').waitFor();assert.equal(await cell('2027-01-01').getAttribute('data-kind'),'forecast');assert.equal(await cell('2026-12-31').getAttribute('data-kind'),'forecast');await noOverflow(page,'calendar cross-month week '+width);
 await page.getByRole('button',{name:'Próxima semana',exact:true}).click();await cell('2027-01-04').waitFor();await page.getByRole('button',{name:'Hoje',exact:true}).click();await cell('2026-12-11').waitFor();await page.getByRole('button',{name:'Lista',exact:true}).click();await page.locator('.finance-calendar-date-heading').first().waitFor();assert.ok(await page.locator('.finance-calendar-date-heading').count()>1);await noOverflow(page,'calendar list '+width);
}
async function check(browserType,width,full){
 const browser=await browserType.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,locale:'en-US',timezoneId:'America/New_York'});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const url='http://127.0.0.1:'+server.address().port+'/index.html';
 await page.route('**/bootstrap.mjs',route=>route.fulfill({contentType:'text/javascript',body:boot(fixture)}));
 await page.goto(url);await page.locator('#private').waitFor({state:'visible'});await page.getByRole('heading',{name:'Dashboard financeiro'}).waitFor();await page.locator('nav').getByRole('button',{name:'A pagar',exact:true}).click();await page.getByText('Nenhum lembrete ativo.').waitFor();
 assert.equal(await page.locator('nav button svg').count(),9);assert.equal(await page.locator('.finance-logo image').count(),1);assert.equal(await page.locator('.metrics .tla-fin-icon').count(),4);await noOverflow(page,'finance branding');
 for(const tab of ['Visão geral','A pagar','Lançamentos','Calendário','Beneficiários','Lista WhatsApp','Eventos','Relatórios','Configurações']){
  await page.locator('nav').getByRole('button',{name:tab,exact:true}).click();
  if(tab==='Visão geral'){await page.getByRole('heading',{name:'Matriz financeira por beneficiário'}).waitFor();await page.getByText('Valores nas moedas originais',{exact:true}).click();await page.getByText('Previsão anual · 2026',{exact:true}).click();await noOverflow(page,'annual and currency breakdown')}if(tab==='Calendário')await page.locator('.finance-calendar-grid').waitFor();await noOverflow(page,browserType.name()+' '+width+' '+tab)
 }
 await page.locator('nav').getByRole('button',{name:'Beneficiários'}).click();await page.getByRole('button',{name:'Editar',exact:true}).click();const sections=page.locator('#editor .finance-beneficiary-disclosure');assert.equal(await sections.count(),3);assert.equal(await page.locator('#editor .finance-beneficiary-disclosure[open]').count(),0);assert.equal(await page.evaluate(()=>window.qaProfileReads),0);await sections.nth(0).locator('summary').click();const category=sections.nth(0).getByRole('checkbox',{name:'Eventos'});assert.equal(await category.isChecked(),true);await category.uncheck();await sections.nth(0).locator('summary').click();await sections.nth(0).locator('summary').click();assert.equal(await category.isChecked(),false);await category.check();await sections.nth(0).locator('summary').click();await sections.nth(1).locator('summary').click();assert.equal(await sections.nth(1).getByRole('checkbox',{name:'PIX'}).isChecked(),true);await sections.nth(1).locator('summary').click();await sections.nth(2).locator(':scope > summary').click();await sections.nth(2).locator('.finance-profile > summary').click();await page.getByLabel('Chave PIX',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.qaProfileReads),1);assert.equal(await page.getByLabel('Chave PIX',{exact:true}).inputValue(),'demo@example.invalid');await page.locator('#editor').getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Dados de recebimento'}).click();await page.locator('input[name=identifier]').waitFor();assert.equal(await page.locator('input[name=identifier]').inputValue(),'demo@example.invalid');await noOverflow(page,'profile modal');await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.locator('nav').getByRole('button',{name:'Lista WhatsApp'}).click();await page.getByRole('button',{name:'Gerar lista'}).click();await page.getByLabel('Prévia WhatsApp').waitFor();assert.match(await page.getByLabel('Prévia WhatsApp').inputValue(),/demo@example.invalid/);await noOverflow(page,'payment list');
 if(full){
  await page.locator('nav').getByRole('button',{name:'Relatórios'}).click();await page.getByText('Por mês de atividade · remunerações').waitFor();const download=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar Excel .xlsx'}).click();assert.match((await download).suggestedFilename(),/\.xlsx$/);
  await page.locator('nav').getByRole('button',{name:'A pagar'}).click();await page.getByRole('button',{name:'Registrar pagamento'}).click();const paymentDate=page.getByLabel('Data efetiva do pagamento',{exact:true});assert.equal(await paymentDate.inputValue(),'11/12/26');await paymentDate.fill('31/02/26');await page.getByRole('button',{name:'Salvar',exact:true}).click();assert.ok(await page.locator('#editor').isVisible());assert.equal(await page.evaluate(()=>window.qaPaidDate),null);await paymentDate.fill('10/12/26');await paymentDate.press('Tab');assert.equal(await page.locator('input[name=paidDate]').inputValue(),'2026-12-10');await page.getByRole('button',{name:'Salvar',exact:true}).click();assert.equal(await page.evaluate(()=>window.qaPaidDate),'2026-12-10');assert.equal(await page.locator('#confirmation').isVisible(),false);await page.getByText('Alteração salva.').waitFor();await page.getByRole('button',{name:'Registrar pagamento'}).waitFor({state:'detached'});
 }
 await page.evaluate(()=>window.testSignout());await page.locator('#private').waitFor({state:'hidden'});assert.equal(await page.locator('#view').innerText(),'');assert.equal(await page.locator('#fields').innerText(),'');
 assert.deepEqual(errors,[]);
 await page.unroute('**/bootstrap.mjs');await page.route('**/bootstrap.mjs',route=>route.fulfill({contentType:'text/javascript',body:boot(fixture,true)}));await page.goto(url);await page.getByText('Acesso exclusivo ao Super Admin.').waitFor();assert.equal(await page.locator('#private').isVisible(),false);await calendarCheck(page,width,browserType.name(),url);if(width===390)await updateCheck(page,url);assert.deepEqual(errors,[]);await page.close();
 console.log(browserType.name(),width,'passed');
 }finally{await browser.close()}
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));try{for(const t of [chromium,firefox,webkit])for(const w of [320,390,768,1440,1920])await check(t,w,w===1440)}finally{server.close()}})().catch(e=>{console.error(e.message);process.exitCode=1;server.close()});
