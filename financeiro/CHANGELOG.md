# Financeiro — histórico de desenvolvimento

## 1.1.13 — Calendar Redesign, Sales Management & Independent Module Updates
- Calendário de alto contraste; pagamentos e recebimentos liquidados partilham a cor verde, indicadores de atraso separados e entradas/saídas legíveis.
- Identidade de conteúdo por página para evitar avisos de atualização em módulos não alterados.
- Edição por substituição atômica, exclusão lógica, histórico e reversão de caixa das vendas. Motivo obrigatório, proteção de concorrência e recibo atualizado.

## 1.1.12 — Global Responsive Layout, Payment Visibility & Contextual Help
- Grelha global adaptativa, secções com largura útil, alinhamento de ações e cabeçalhos, cartões de configuração com ajuda contextual independente.
- Lista WhatsApp inclui lançamentos futuros e por avaliar com saldo positivo por defeito, filtros de estado, aviso e seleção explícita de antecipações.
- Mantém RPC V1.1.9, segurança e formatação de exportação. Sem migração de dados.

## 1.1.11 — Sales Workflow Simplification, Automatic FX & Responsive Layout Fix
- Registo rápido, cotação diária de referência, taxa fixa opcional e fallback datado de até sete dias. Sem câmbio, venda preservada e lucro/caixa por apurar; reconciliação idempotente.
- Detalhes financeiros recolhidos, último método, campos opcionais, datas e valores em formato português, erros específicos.
- Grelha de configurações legível, secção comercial expandida em largura total, botões de pacotes uniformes.

## 1.1.10 — UI/UX Optimization, WhatsApp Formatting & Coin Sales · candidata
- Formato WhatsApp aprovado, contagem de lançamentos, revalidação da elegibilidade antes da cópia; grelha responsiva e biblioteca de campos reutilizáveis.
- Vendas concluídas, ID Poppo obrigatório, tabelas e promoções configuráveis em Europe/Lisbon, histórico de custos, cotação USD/EUR confirmada, lucro/margem, confirmação editável. Receita ligada ao ledger uma única vez; taxa descontada reduz o recebimento real. Custos de aquisição são estimativas comerciais, não novos débitos de caixa. Sem gestão de stock.
- Importação histórica do Excel e bloco de notas com prévia e mês único, separada do caixa para evitar dupla contabilização. Exportação XLSX comercial, relatório anual, rankings de clientes e pacotes, comparação de promoções e imagens promocionais privadas por tabela.
- Migração candidata aditiva, publicação proibida até revisão, testes, backup e ensaio real.

## 1.1.9 — WhatsApp Payment Export & Eligibility Fix · candidata
- Lista inclui obrigações avaliadas com vencimento selecionado mesmo antes do primeiro dia pagável; antecipações identificadas e não pré-selecionadas. Valores por avaliar só com opção explícita; saldo remanescente calculado no servidor.
- Filtros rápidos, datas sem limite, seleção individual/em lote, totais por moeda, estado de carregamento e layout responsivo. Todos os métodos exibe totais por método; cópia individual preserva separação entre destinatários.
- RPC versionado preserva clientes antigos e autorização Super Admin. Não registra pagamentos; confirmação e revalidação antes de copiar. Publicação depende de testes, backup e ensaio do schema real.

## 1.1.8 — Global UI/UX & Responsive Layout · candidata
- Seções e cartões expansíveis, estado preservado durante atualização, controles de expansão global, ícones SVG compartilhados e filtros compactos.
- Revisão das 11 abas, tipografia, espaçamento, toque, foco e formatação visual de taxas. Sem migração ou alteração de regras financeiras.
- Aceitação física em Android/iOS requer evidência separada.

## 1.1.7 — Cash Flow, Early Payments & Financial Reminders · candidata
- Pagamentos antecipados totais/parciais sem alterar avaliação; agendamento do saldo em data independente, sem contabilizar caixa futuro.
- Parceiros e categorias de receitas, entradas independentes, recebimentos totais/parciais, reversões e cancelamentos auditados; patrocínios de eventos permanecem no ledger original, com vínculo opcional ao parceiro e parcela explícita em caixa.
- A receber, calendário de entradas/saídas, fluxo de caixa, relatórios e Excel; lembretes de obrigação pendente e atualização automática ao retornar à aba.
- Migração aditiva em duas fases, condicionada a todos os testes, backup cifrado, ensaio de schema real e publicação coordenada. Novas exclusões/reversões/cancelamentos de receitas exigem prova de palavra-passe.

## 1.1.6 — Mobile UX, Currency & Financial Management · candidata
- Moedas compatíveis com o método, valor limpo na troca de unidade, PIX acordado em USD/BRL e liquidação BRL com PTAX venda da data ou última disponível, opção manual e referência cambial no pedido auditado.
- Exclusão lógica individual, com motivo, confirmação e proteção de histórico de pagamentos; cancelados excluídos dos totais de atividade.
- Dashboard com filtros recolhidos, navegação mobile compacta, busca por nome/ID, editor com corpo rolável e ações persistentes; changelog dentro do Financeiro.
- Revisão: draft de migração aditiva para moedas aceitas por método, fonte/data da cotação no pagamento, validação server-side e totais ativos sem cancelados. Nenhuma alteração na produção até preflight, backup, ensaio isolado e aprovação dos gates.

## 1.1.5 — Multiple Entries & Calendar Identity · candidata
- Planejamento: vários lançamentos no mesmo dia, ações para adicionar ou duplicar, método e valor independentes, alerta não bloqueante de semelhança, limite transacional de 31 preservado. Mudanças de moeda não reutilizam montantes incompatíveis.
- Calendário: beneficiário e evento/referência dentro das células, resumo +N e truncamento responsivo; acesso para novo lançamento no dia selecionado em Atividades.
- Testes de contratos, payloads, idempotência e saldos independentes. Nenhuma migração de schema ou alteração de autorização.

## 1.1.4 — Calendar Accuracy & UI/UX Fixes · candidata
- Beneficiários: categorias, métodos e dados de recebimento recolhidos; resumo de seleção e carregamento privado sob demanda, sem alterar associações ou perfis guardados.
- Calendário: Atividades por padrão (data da atividade) e Pagamentos (vencimento/data efetiva), preferência independente e detalhes das datas. Vencimentos, atraso, conversões, saldos e relatórios preservados.
- Campos de data com apresentação DD/MM/AA, entrada manual e calendário nativo; ISO no transporte, validação civil sem conversão de fuso. Excel mantém data nativa com formato curto.
- Sem migração de schema ou alteração de autorização; publicação condicionada a testes e validação de produção.

## 1.1.3 — Automatic Update Detection & Version Synchronization · candidata
- Aviso de atualização independente do ADMIN, verificação periódica, ao regressar à página ou recuperar ligação, e botão de atualização manual.
- Identidade de conteúdo estável entre publicações apenas do Events, verificação do HTML publicado antes de navegar, cache-busting sem limpar sessão ou storage.
- Bloqueio de atualização enquanto existir diálogo, edição ou operação financeira em andamento; nenhuma atualização automática ou perda intencional de dados.
- Reutilização dos testes existentes de build, smoke e browser com regressão específica da atualização. Sem mudanças de schema, autorização ou dados financeiros.

## 1.1.2 — Security & Productivity Optimization · 12/12/2026
- 29 operações aprovadas passam a usar a sessão autorizada, sem repetir a palavra-passe: 16 no Financeiro e 13 no ADMIN/Notas. Eliminação definitiva de contas continua a exigir prova de identidade. Login e alteração da própria senha inalterados.
- Autorizações, RLS, auditoria, validação do alvo, idempotência e confirmações simples preservadas. Provas legadas não nulas continuam vinculadas à operação/sessão; nenhuma prova falsa é emitida. Auditoria distingue autorização por sessão da verificação de palavra-passe.
- QA corretivo: comparar ACLs sem depender da ordem interna dos grants; preservar ACLs existentes, validar permissões explicitamente; teste de eliminação de evento sem palavra-passe e de conta com palavra-passe; fixture nativa espera inicialização dos módulos antes do toque.
- Preflight #2: acesso anon indevido ocorreu somente no clone; produção conferida com zero RPCs financeiros acessíveis a anon. Verificação read-only do gate real e reconstrução das ACLs reais no clone antes do fingerprint. Integração da main preserva as melhorias ADMIN/Notas e o teste iOS mais completo.
- Migração limitada a dois gates existentes; nenhuma alteração aos dados financeiros, contas, notas ou sessões. QA aprovado no commit 6c7184d; migração 20261212112523 aplicada e verificada em produção. Publicação frontend sujeita ao smoke test de Pages.

## 1.1.1 — Calendar Visual Upgrade & Workflow Cleanup · candidata
- Calendário financeiro com cores e rótulos por estado, vencidos separados devidos, dias mistos, legenda, resumo por período, navegação localizada e cartões de detalhe. Semana atravessa meses/anos sem omitir o segundo mês; lista agrupada por data. Sem mudanças de schema, autorização ou cálculos financeiros.
- Ajuste visual móvel após inspeção de capturas: nomes de modos numa linha, montantes compactos sem quebrar dígitos (valor exato nos detalhes e rótulos acessíveis).
- QA sintético de todos os estados, filtros, moedas, seleção, semanas entre meses e layout em Chromium, Firefox e WebKit (320–1920px), com capturas sintéticas. Runner Ubuntu 24.04 e tempo de instalação controlado.
- Histórico preservado: run 48866596094 (a00943a) falhou no gate de privilégios; corrigido e validado no run 48867488904 antes da migração. Run 48867190632 (30dc2c4) falhou antes dos testes por HTTP 403 no repositório Microsoft de dependências do Ubuntu 26.04; run final 48872022461 passou. Não reexecutar preflight pré-migração sobre o schema já migrado. Nenhum histórico apagado.

## 1.1.0 — Financial Planning & Beneficiary Management · 11/12/2026
- Workflow de pré-publicação: backup cifrado completo V1.0, verificação do hash e artefacto, ensaio isolado do esquema real, comparação de definições do Events e inventário da cobertura das novas tabelas. Preflight e QA aprovados no commit 8d0bcb2; backup cifrado verificado antes da migração.
- Formulário de beneficiário com múltiplas categorias/métodos, método habitual e dados opcionais por método, salvamento atômico, proteção seletiva dos dados sensíveis.
- Migração aditiva: relações N:N de beneficiários, backfill, dados de recebimento em operação atômica com prova quando alterados, motivo opcional na avaliação e registro de pagamento sem prova obrigatória (reversões preservam a prova). Aplicada em produção sob a versão 20261211204352.
- Dashboard mensal e previsão anual dos compromissos em aberto, valores por moeda original, matriz por beneficiário com estado visual, calendário mensal/semanal/lista, filtros e histórico de caixa. Prêmios atribuídos à TLA são apresentados em separado, sem duplicar remunerações ou entregas diretas de patrocinadores. Navegação para detalhes de despesas e eventos.
- Primeira etapa: pesquisa e filtros de beneficiários, seleção de datas no planejamento, valores Coins e datas curtas. Migração relacional, permissões e alterações de autorização validadas; contagens e hashes dos registos existentes preservados. Publicação frontend sujeita ao smoke test de Pages.

## 1.0.1 — UI/UX & Branding Maintenance
- Financeiro integrado à navegação principal do Admin, com ícones nos três acessos e autorização Super Admin preservada.
- Logo e favicon oficiais reutilizados, inclusive nos assets fingerprinted de produção.
- Design escuro TLA, navegação, indicadores, ações, formulários, lembretes e estados vazios uniformizados; nenhuma mudança em cálculos, permissões ou schema.
- Release sujeita aos testes de build, segurança e regressão existentes.

## 1.0.0-rc.2 (não publicada)
- Workbench sem histórico encerrado, relatórios com escopo de atividade/caixa e dados do planejamento e eventos sob demanda.
- Totais completos por filtro na paginação, limites explícitos e bloqueio das antigas consultas integrais no navegador.
- Modo de homologação local descartável com login e backend reais, somente dados fictícios.
## 1.0.0-rc.1 (não publicada)
- Testes de aceitação com Edge Runtime e pg_cron locais, reforço do menu Financeiro na sessão Admin e manifest de migração revisável.
- Consulta periódica de revisão compacta evita recarregar todo o histórico sem alteração.
- Publicação continua bloqueada até as verificações de produção e escalabilidade.
## 1.0.0-beta.2 (não publicada)
- Confirmação de palavra-passe para operações críticas, com prova de sessão e dados exatos, sem armazenamento da senha.
- Paginação server-side para lançamentos e agenda; índices adicionais e teste com 10.000 registos fictícios.
- Prévia local do legado com mapeamento explícito, duplicados e datas de pagamento desconhecidas.
- Verificação de cobertura do backup e revisão dos bloqueios de publicação.
## 1.0.0-beta.1 (não publicada)
- Prêmios em Coins, ajustes de compromisso/distribuição e escopo explícito de pagamento de vencedores.
- Contratos paralelos, restauro cifrado e proteção de arquivo de destino.
- QA cross-browser e Supabase local com Auth/REST real; gate de publicação documentado.
## 1.0.0-alpha.5 (não publicada)
- Alertas persistentes, viragem Poppo, dashboard de atividade e caixa, filtros e Excel OOXML com nove abas.
## 1.0.0-alpha.4.1 (não publicada)
- Dados de recebimento por beneficiário e método, auditoria sem identificadores, lista WhatsApp de saldos pendentes com seleção, taxa PIX opcional e revalidação antes de copiar.
## 1.0.0-alpha.4 (não publicada)
- Eventos associados ou independentes, apresentações, prêmios, patrocinadores, distribuição, recebimentos, entregas diretas e reversões.
- Totais separados, histórico operacional e teste integral de custo sem dupla contagem.
## 1.0.0-alpha.3.1 (não publicada)
- Planejamento mensal flexível, duplicação, edição em lote e cancelamento auditado.
## 1.0.0-alpha.3 (não publicada)
- Despesas individuais e recorrentes, avaliação, faltas, pagamentos e reversões com histórico e auditoria.
- Precisão decimal, snapshots, saldo na moeda original e débito efetivo independente.
- Ecrãs A pagar e Lançamentos, filtro básico e prévia de conversão.
- Testes de contratos financeiros em PostgreSQL descartável; integração Auth real e QA pendentes.
## 1.0.0-alpha.2 (não publicada)
- Gateway RPC com validação de conta/sessão Super Admin, schema privado, auditoria, controlo otimista e referências.
- Configurações persistentes e interface autenticada com retorno ao Admin, bloqueio de dados após sessão encerrada.
- Build local isolado e desligado por defeito, sem alteração de release Events.
- Testes de contrato do adaptador e SQL; execução real no Supabase e QA de navegador pendentes.
## 1.0.0-alpha.1 (não publicada)
- Demo local dos cadastros, estrutura inicial e SQL privado proposto.

## 1.0.0 — release authorized; not yet published
- Official Pages build with isolated assets and Super Admin navigation.
- Fresh encrypted backup, atomic migration rehearsal, release permission checks and post-deployment smoke test required.
- Manual user validation, native devices and historical import deferred by owner. No historical financial data imported.
