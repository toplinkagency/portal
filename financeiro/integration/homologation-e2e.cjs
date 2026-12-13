
async function expandRecord(card){await card.waitFor({state:'visible'});const summary=card.locator(':scope > summary');if(await summary.count()&&await card.getAttribute('open')===null)await summary.click()}
// Real browser + actual local GoTrue/PostgREST/Edge; no API mocks or production traffic.
const {chromium}=require('playwright');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2]);
const origin='http://127.0.0.1:8765';
const sdkUrl='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.0/+esm';
const sdk=buildSync({stdin:{contents:"export {createClient} from '@supabase/supabase-js';",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',write:false}).outputFiles[0].text;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,origin),relative=decodeURIComponent(u.pathname).replace(/^\/+/,''),file=path.resolve(root,relative.endsWith('/')||!relative?relative+'index.html':relative);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
 const type=file.endsWith('.mjs')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
 res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(fs.readFileSync(file));
});
const password='Only-local-fixture-passphrase-2026!';
async function login(page,email){
 await page.goto(origin+'/events/admin.html');
 await page.locator('input[name=email]').fill(email);
 await page.locator('input[name=password]').fill(password);
 await page.getByRole('button',{name:'Entrar no Financeiro'}).click();
}
const tab=(page,name)=>page.locator('nav').getByRole('button',{name,exact:true}).click();
async function test(){
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
  // Replace only the CDN module with a locally bundled, pinned genuine SDK; all service requests are real.
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith('https://olinda.bcb.gov.br/')){const u=new URL(url),end=u.searchParams.get('@dataFinalCotacao').replaceAll("'",'').split('-'),date=end[2]+'-'+end[0]+'-'+end[1];return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin},body:JSON.stringify({value:[{cotacaoVenda:5,dataHoraCotacao:date+' 13:00:00'}]})})}
   if(url===sdkUrl)return route.fulfill({contentType:'text/javascript',body:sdk,headers:{'Access-Control-Allow-Origin':origin}});
   const u=new URL(url);
   if(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&[8765,54321].includes(Number(u.port)))return route.continue();
   return route.abort();
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/financeiro/');await page.getByText('Entre com a sua conta de Super Admin.').waitFor();
  await login(page,'organizer@example.invalid');await page.getByText('Acesso exclusivo ao Super Admin.',{exact:true}).waitFor();
  await login(page,'super@example.invalid');await page.locator('#private').waitFor({state:'visible'});
  await tab(page,'A pagar');await page.getByRole('heading',{name:'Auth Demo · Apresentação fictícia'}).waitFor();
  await tab(page,'Beneficiários');await expandRecord(page.locator('.finance-fold-record').first());await page.getByRole('button',{name:'Dados de recebimento'}).click();
  await page.locator('input[name=identifier]').waitFor();assert.equal(await page.locator('input[name=identifier]').inputValue(),'demo@example.invalid');
  await page.locator('input[name=identifier]').fill('updated@example.invalid');await page.locator('#editor').getByRole('button',{name:'Salvar',exact:true}).click();assert.equal(await page.locator('#confirmation').isVisible(),false);await page.locator('#editor').waitFor({state:'hidden'});
  await tab(page,'Lista WhatsApp');await page.getByRole('button',{name:'Gerar lista'}).click();
  await page.getByLabel('Prévia WhatsApp').waitFor();assert.match(await page.getByLabel('Prévia WhatsApp').inputValue(),/updated@example.invalid/);
  const payCard=()=>page.locator('.expense-card').filter({has:page.getByRole('heading',{name:'Auth Demo · Apresentação fictícia'})});
  await tab(page,'A pagar');await expandRecord(payCard());await payCard().getByRole('button',{name:'Registrar pagamento'}).click();
  await page.waitForFunction(()=>document.querySelector('input[name=rate]').value==='5');await page.locator('input[name=allocated]').fill('30');assert.equal(await page.locator('input[name=amount]').inputValue(),'150.00');
  await page.locator('#editor').getByRole('button',{name:'Salvar',exact:true}).click();
  assert.equal(await page.locator('#confirmation').isVisible(),false);
  await page.getByText('Alteração salva.',{exact:true}).waitFor();await page.locator('#editor').waitFor({state:'hidden'});
  await payCard().getByText('Em atraso',{exact:true}).waitFor();await payCard().getByText('Histórico · 1 pagamento(s)',{exact:true}).waitFor();assert.match(await payCard().locator('.expense-value').innerText(),/20,00/);
  await tab(page,'Lista WhatsApp');await page.getByRole('button',{name:'Gerar lista'}).click();await page.getByLabel('Prévia WhatsApp').waitFor();
  assert.match(await page.getByLabel('Prévia WhatsApp').inputValue(),/20[,.]00/);
  await tab(page,'A pagar');await expandRecord(payCard());await payCard().getByRole('button',{name:'Registrar pagamento'}).click();
  await page.waitForFunction(()=>document.querySelector('input[name=rate]').value==='5');assert.equal(await page.locator('input[name=amount]').inputValue(),'100.00');await page.locator('#editor').getByRole('button',{name:'Salvar',exact:true}).click();
  assert.equal(await page.locator('#confirmation').isVisible(),false);
  await page.locator('#editor').waitFor({state:'hidden'});await payCard().waitFor({state:'detached'});
  await tab(page,'Lançamentos');await payCard().getByText('Pago',{exact:true}).waitFor();
  await expandRecord(payCard());await payCard().getByText('Histórico · 2 pagamento(s)',{exact:true}).click();
  await payCard().getByRole('button',{name:'Reverter'}).first().waitFor();
  await tab(page,'Configurações');const partners=page.locator('details').filter({has:page.getByText(/^Parceiros financeiros · /)});await partners.locator('summary').click();await partners.getByRole('button',{name:'Adicionar',exact:true}).click();await page.getByLabel('Nome',{exact:true}).fill('V117 Partner Demo');await page.locator('#editor').getByRole('button',{name:'Salvar',exact:true}).click();await page.locator('#editor').waitFor({state:'hidden'});
  await tab(page,'A receber');await page.getByRole('button',{name:'Nova entrada',exact:true}).click();await page.getByLabel('Parceiro financeiro',{exact:true}).selectOption({label:'V117 Partner Demo'});await page.getByLabel('Categoria de receita',{exact:true}).selectOption({label:'Patrocínio'});await page.getByLabel('Finalidade',{exact:true}).fill('Receita fictícia');await page.getByLabel('Método previsto',{exact:true}).selectOption({label:'PIX'});await page.getByLabel('Moeda',{exact:true}).selectOption('USD');await page.getByLabel('Valor previsto',{exact:true}).fill('100');await page.locator('#editor').getByRole('button',{name:'Salvar',exact:true}).click();await page.locator('#editor').waitFor({state:'hidden'});
  const incomeCard=()=>page.locator('.finance-income-card').filter({has:page.getByRole('heading',{name:'V117 Partner Demo · Receita fictícia'})});await expandRecord(incomeCard());await incomeCard().getByRole('button',{name:'Registrar recebimento'}).click();await page.getByLabel('Taxa · 1 USD = X unidades',{exact:true}).fill('5');await page.locator('input[name=allocated]').fill('40');await page.getByRole('button',{name:'Calcular valor em BRL',exact:true}).click();assert.equal(await page.locator('input[name=amount]').inputValue(),'200.00');await page.locator('#editor').getByRole('button',{name:'Salvar',exact:true}).click();await page.locator('#editor').waitFor({state:'hidden'});await incomeCard().getByText('Parcialmente recebido',{exact:true}).waitFor();assert.match(await incomeCard().locator('.finance-income-value').innerText(),/60,00/);
  await tab(page,'Visão geral');await page.getByRole('heading',{name:/Fluxo de caixa/}).waitFor();
  await tab(page,'Relatórios');await page.getByText('Por mês de atividade · remunerações',{exact:true}).waitFor();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar Excel .xlsx'}).click();const file=await download;assert.match(file.suggestedFilename(),/\.xlsx$/);
  const bytes=fs.readFileSync(await file.path());assert.deepEqual([...bytes.slice(0,4)],[80,75,3,4]);
  await page.getByRole('link',{name:'Voltar ao Admin'}).click();await page.getByRole('button',{name:'Encerrar sessão'}).click();await page.getByText('Sessão encerrada.',{exact:true}).waitFor();
  await page.goto(origin+'/financeiro/');await page.getByText('Entre com a sua conta de Super Admin.').waitFor();assert.equal(await page.locator('#private').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('Real browser acceptance: login, role denial, PIX, partial and full payment without password, history, XLSX and logout passed.');
 }finally{await browser.close()}
}
(async()=>{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(8765,'127.0.0.1',resolve)});try{await test()}finally{server.close()}})().catch(e=>{console.error(e.message);process.exitCode=1;server.close()});
