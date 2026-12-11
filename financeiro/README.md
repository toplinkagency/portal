# TLA Financeiro 1.0.0-alpha.2 — Fase A, integração de desenvolvimento
## Demo sem Supabase
Na raiz: python -m http.server 8000, abrir http://localhost:8000/financeiro/dev/. Demo alpha.1 em memória e com dados fictícios.
## Preview autenticado (não publicar)
Requer Supabase descartável com Auth, admin_users e migrações de sessão Events 5.7.6. Aplicar integration/schema-draft.sql e integration/gateway-draft.sql apenas nesse ambiente. Usar chave anon/publishable, nunca service role. Definir TLA_FINANCE_DEV=1, TLA_FINANCE_SUPABASE_URL e TLA_FINANCE_SUPABASE_KEY para o ambiente isolado. Executar node tools/build-events.cjs e python -m http.server 8000 --directory .site. Abrir http://localhost:8000/financeiro/; login pelo Admin de teste. O build normal não inclui Financeiro; CI rejeita preview. A alteração de configuração afeta apenas o Admin do preview, não usar Events público para testar neste modo.
## Testes
node --test financeiro/dev/catalog.test.mjs financeiro/api.test.mjs
Executar integration/gateway-contract.test.sql no ambiente descartável. Testar com Super Admin, organizer, visitante, sessão revogada, expirada e duas sessões concorrentes reais; confirmar nenhum dado em caches/console. Testar browser e regressão Events/Admin antes de qualquer release.
## Estado
Gateway e interface de catálogos/settings implementados em fonte; não aplicados nem publicados. Referências em uso preservadas via FK, versão esperada e auditoria transacional. Futuras despesas precisam de FK restritiva e snapshots de nomes/taxas; estender regras de uso, pagamento, reversão e backup na fase correspondente. Beneficiários reais cadastrados somente privadamente após autorização; homônimos permitidos, ID Poppo único quando preenchido. O SQL está em integration, não no diretório de migrações automáticas. Nenhuma alteração na versão ou publicação Events.

## CI isolada
A branch de desenvolvimento tem workflow de contratos com PostgreSQL 17 descartável e claims Auth simuladas. Nenhum segredo de produção, deploy ou chamada ao Supabase de produção. O teste estrutural e transacional não substitui Auth real. Para uso manual em Node: inclua financeiro/integration/preview-build.test.cjs. O teste de concorrência verifica a rejeição de uma versão antiga de outra sessão, não uma carga paralela real.
