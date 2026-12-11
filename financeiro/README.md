# TLA Financeiro 1.0.0-alpha.4 — Fases B/C, desenvolvimento
## Demo sem Supabase
Na raiz: python -m http.server 8000, abrir http://localhost:8000/financeiro/dev/. Demo alpha.1 em memória e com dados fictícios.
## Preview autenticado (não publicar)
Requer Supabase descartável com Auth, admin_users e migrações de sessão Events 5.7.6. Aplicar integration/schema-draft.sql, integration/gateway-draft.sql e integration/expenses-draft.sql apenas nesse ambiente. Usar chave anon/publishable, nunca service role. Definir TLA_FINANCE_DEV=1, TLA_FINANCE_SUPABASE_URL e TLA_FINANCE_SUPABASE_KEY para o ambiente isolado. Executar node tools/build-events.cjs e python -m http.server 8000 --directory .site. Abrir http://localhost:8000/financeiro/; login pelo Admin de teste. O build normal não inclui Financeiro; CI rejeita preview. A alteração de configuração afeta apenas o Admin do preview, não usar Events público para testar neste modo.
## Testes
node --test financeiro/dev/catalog.test.mjs financeiro/api.test.mjs
Executar integration/gateway-contract.test.sql no ambiente descartável. Testar com Super Admin, organizer, visitante, sessão revogada, expirada e duas sessões concorrentes reais; confirmar nenhum dado em caches/console. Testar browser e regressão Events/Admin antes de qualquer release.
## Estado
Gateway e interface de catálogos/settings implementados em fonte; não aplicados nem publicados. Referências em uso preservadas via FK, versão esperada e auditoria transacional. Futuras despesas precisam de FK restritiva e snapshots de nomes/taxas; estender regras de uso, pagamento, reversão e backup na fase correspondente. Beneficiários reais cadastrados somente privadamente após autorização; homônimos permitidos, ID Poppo único quando preenchido. O SQL está em integration, não no diretório de migrações automáticas. Nenhuma alteração na versão ou publicação Events.

## CI isolada
A branch de desenvolvimento tem workflow de contratos com PostgreSQL 17 descartável e claims Auth simuladas. Nenhum segredo de produção, deploy ou chamada ao Supabase de produção. O teste estrutural e transacional não substitui Auth real. Para uso manual em Node: inclua financeiro/integration/preview-build.test.cjs. O teste de concorrência verifica a rejeição de uma versão antiga de outra sessão, não uma carga paralela real.

## Fase B
Lançamentos isolados ou até 52 semanas, avaliação, faltas, pagamentos parciais e reversões. A parcela liquidada é na moeda original da obrigação; o débito efetivo conserva outra moeda/taxa quando aplicável. O servidor guarda valores decimais e taxa histórica, snapshots de nomes, trilha de auditoria e identificadores de pedido idempotentes. Uma tentativa ambígua deve ser reconciliada no histórico antes de repetir após fechar/recarregar a página. Corrigir dados base antes da avaliação; após avaliação, reavaliar o valor devido com motivo, sem apagar pagamentos. Eventos/prêmios, financiadores, viragem semanal e lembretes persistentes ainda não implementados; filtro básico por mês/beneficiário/pesquisa. Snapshot integral sem paginação nesta alpha; rever escalabilidade na Fase D. O teste PostgreSQL não simula transporte real ou concorrência paralela. Nenhum dado real.

## Planejamento mensal alpha.3.1
Aplicar planning-draft.sql após expenses-draft.sql. Lote atômico até 31 linhas por beneficiário/mês; duplicação de mês anterior revisável, edição de pendências futuras e cancelamento com motivo. Ocorrências pagas/avaliadas protegidas. Datas duplicadas são permitidas (podem representar trabalhos distintos); o operador deve revisar o mês antes de criar novo lote.

## Fase C
Após planning-draft.sql, aplicar events-draft.sql. A associação operacional captura o nome, ID e data; a remoção operacional não elimina as finanças. Apresentadores são lançamentos associados, não cópias. Prêmio e compromissos em USD; movimentos conservam valor original, moeda, taxa, parcela liquidada e data. TLA financia o residual do prêmio após promessas externas. Recebimentos e pagamentos diretos são diferentes. Custo líquido efetivo = débito de apresentações + envios de prêmio TLA – recebimentos externos; pode ser negativo temporariamente. Nunca somar orçamento, distribuição e entregas como despesas distintas. Orçamentos em unidade original Coins e ajustes de promessa/distribuição já criada ficam para extensão; reversão de movimentação disponível. Testes com Auth simulada, sem produção.

Recorrência mensal de 1–12 meses e Agenda de trabalhos futuros por ordem cronológica. O modelo mensal replica valor/método e finalidade, com ajuste de último dia; novas datas devem ser conferidas antes de salvar.

## Alpha.4.1 — dados de recebimento e WhatsApp
Aplicar payment-profiles-draft.sql após events-draft.sql. Perfis privados por beneficiário/método, com leitura específica e auditoria sem valores de identificação. Lista de saldos avaliados, vencimento até data escolhida e pagáveis hoje; inclui atrasados por defeito, agrupa beneficiário/moeda, exclui dados ausentes e permite conversão PIX USD→BRL mediante taxa explícita, arredondada por destinatário. A cópia não marca pagamento. Não inclui vencedores de prêmios (ledger separado). Dados pessoais só para prestador autorizado. Não inserir senhas, PIN, tokens ou credenciais. Verificar logs PostgreSQL/PostgREST, backup cifrado, política de retenção e sessões reais antes de produção. Validação PIX é de formato, não prova titularidade ou existência da chave. Não há retenção do texto copiado na aplicação.

## Alpha.5 — relatórios e lembretes
Aplicar reminders-draft.sql após payment-profiles-draft.sql. Lembretes persistentes por despesa/tipo/ciclo, leitura e reconhecimento auditado. O RPC sincroniza ao abrir/atualizar A pagar; a execução quando o portal está fechado exige job de produção revisto. Relatórios por mês de atividade e caixa, com filtros comuns e exportação OOXML local (sem dependências em runtime). Valores arredondados após soma; detalhes exibidos em duas casas podem ter diferença de centavos. IDs e nomes permanecem texto; valores e datas são nativos. Excel tem limite de 15 dígitos significativos, exportação rejeita número fora do limite. Reversões invalidam pagamento original; não são reembolsos. Dados de recebimento não entram no relatório. Importação legada continua separada e depende de revisão do arquivo original.

Os lembretes atualizam a cada minuto quando A pagar está aberto e após alterações. O ficheiro integration/reminder-schedule-review.sql é exclusivamente uma proposta de agendamento para a Fase E, não executada. A inspeção do Excel legado usa legacy_inspect.py e o procedimento LEGACY-IMPORT.md; não é importador e não guarda dados.

## Beta.1
Aplicar event-extensions-draft.sql após reminders-draft.sql. Prêmios em Coins conservam montante e taxa; orçamento de distribuição é expresso em USD a centavos. Correções de patrocinadores/distribuições não reduzem valores confirmados. Vencedores só entram na lista WhatsApp quando a responsabilidade monetária TLA é definida e o ID Poppo coincide com um beneficiário. Entregas diretas ficam fora. O workflow usa PostgreSQL descartável, teste paralelo, restauro cifrado, navegadores com API sintética e uma pilha Supabase local para Auth/REST. Consultar RELEASE-GATE.md antes de publicação.

## Beta.2
Após event-extensions-draft.sql aplicar critical-confirmation-draft.sql e pagination-draft.sql. A confirmação crítica exige a Edge Function tla-finance-security (não publicada), com prova única e efêmera. A paginação de histórico/agenda retorna até 40 linhas por página; agregados ainda usam snapshot integral. Consultar SECURITY-REVIEW.md, RELEASE-GATE.md e LEGACY-IMPORT.md. O backup e agendador de produção não foram ativados.

## RC.2
Aplicar revision-draft.sql e scoped-workbench-draft.sql depois de pagination-draft.sql. A interface usa tla_finance_view, tla_finance_workbench_mutation e tla_finance_profile_read; antigos gateways integrais não são executáveis pelo navegador. Limites e critérios de publicação em RELEASE-GATE.md. Nenhuma alteração de produção.
