# TLA Events V5 Alpha · Pilar 02 · Automatização e gestão de eventos

Levantamento técnico de 7 de dezembro de 2026. A base é a versão `5.0.0-alpha.1`, commit `fc34c43a161608238bd739eec58c105385a01a36`. Este documento regista o estado observado e as decisões propostas antes da implementação. Nenhuma migração, programação ou alteração de dados integra este levantamento.

## Ponto de partida

| Área | Estado observado | Consequência para o Pilar 02 |
| --- | --- | --- |
| Dashboard | `events/tla-v5-dashboard.js` carrega `tla_v5_dashboard`, mantém filtros e separa visão geral, gestão e infraestrutura. | Integrar o resumo no Dashboard existente, até cinco itens. Manter a lista completa paginada no Centro e a configuração de cada evento no seu acordeão. |
| Inscrições | `tla_v4_set_registration_enabled` controla a abertura geral. A função manual `tla_v42_bulk_category` também pode ligar as inscrições gerais e reabrir grupos fechados. | O agendador precisa de uma operação restrita à categoria e aos grupos elegíveis. Revalidar o estado geral e os bloqueios dentro da transação. O controlo manual atual deve continuar disponível. |
| Libertação | `tla_v45_release_group` considera em conjunto TLA e Sponsor. `tla_release_slot_to_public` verifica o estado da vaga e inscrições pendentes ou confirmadas, e audita a categoria anterior. | Filtrar a categoria de origem e bloquear evento, grupos e vagas por ordem estável. Determinar o total efetivo dentro da transação. Preservar bloqueios, capacidade e abertura do Público. |
| Publicação | As funções de catálogo e detalhe público filtram o estado do evento. `events.status` assume `draft` e `registration_enabled` assume `false`. A transição atual para `open` exige grupos e altera apenas o estado. | Publicar um rascunho revendo todos os pré-requisitos e garantindo a separação da abertura de inscrições, incluindo rascunhos antigos com configurações distintas dos valores iniciais. Verificar os caminhos de catálogo, detalhe, inscrição e lista de espera com dados fictícios. |
| Permissões | A autorização de gestão exige conta ativa, situação regular e permissão do evento para o organizador. A criação já atribui ao organizador uma permissão própria para o novo evento. | Separar autorização de leitura da origem, criação do destino e execução da programação. Verificar novamente o responsável na execução. Usar uma função interna restrita, sem sessão de navegador ou credencial de um administrador guardada. |
| Duplicação | As vagas guardam a categoria atual. O histórico de libertação pode identificar a anterior por vaga. A configuração inicial das rondas regista totais. Os horários usam `timestamptz` com validação da data local. | Usar a distribuição original quando a proveniência for completa. Nos restantes casos mostrar a distribuição estrutural atual, por grupo e por categoria, para revisão. Recalcular em `America/Sao_Paulo`, incluindo passagens da meia-noite. |
| Notificações | Existem `audit_logs`, destinatários, marcação de leitura e regras de visibilidade. O acionador de notificações de eventos tem regras específicas para Super Admin. | Emitir lotação e falhas para os destinatários autorizados. Deduplicar por transição ou falha. Reavaliar a autorização na consulta e fazer a primeira leitura da lotação sem alertas retroativos. |
| Cron e cópias | A consulta de metadados confirmou `pg_cron 1.6.4`, um job ativo e `cron.max_running_jobs=32`. O backup cifrado de 07/12 terminou em sucesso e o artefacto estava disponível no levantamento. | Um job global adicional pode executar SQL sem chamadas HTTP por minuto. A precisão depende de disponibilidade e carga. Um artefacto existente não comprova recuperabilidade. O ensaio de restauro continua adiado pelo responsável. |

## Âmbito e critérios de teste

As 27 funcionalidades estão distribuídas pelos seis módulos abaixo. O módulo B tem a transação de libertação e a janela temporal em desenvolvimento. A integração do agendador e da interface continua pendente.

| Módulo | Funcionalidades aprovadas | Prova de aceitação prioritária |
| --- | --- | --- |
| A · Inscrições (4) | Abertura e encerramento gerais e por categoria. | Exercitar horários BRT, grupo fechado, alterações manuais concorrentes, cronologia incompatível e inscrições em curso. |
| B · Vagas (3) | Libertação TLA, libertação Sponsor e aviso de lotação. | Concorrer pela última vaga com inscrição e conversão. Verificar pendentes, bloqueadas, capacidade válida, duas categorias no mesmo instante e uma notificação por transição. |
| C · Duplicação (4) | Duplicar eventos, escolher campos, recalcular horários e copiar de arquivados com permissão. | Confirmar rascunho privado, idempotência da submissão, cópia independente do banner e integridade após arquivo ou eliminação da origem. |
| D · Templates (6) | Biblioteca partilhada, gestão pelo Super Admin, criação a partir de evento, utilização autorizada, configuração de prémios/taxas/categorias e regras relativas. | Criar dois rascunhos independentes. Editar ou eliminar o template e confirmar integridade de ambos. Excluir dados pessoais, pagamentos, permissões e programações ativas. |
| E · Publicação (1) | Publicar um rascunho na data e hora confirmadas. | Verificar privacidade antes do horário e visibilidade após a publicação. Confirmar que as inscrições continuam fechadas até à sua própria abertura válida. |
| F · Centro (9) | Integração no Dashboard, consulta, edição/cancelamento, pausa por evento, cronograma, histórico, alertas de falha, reexecução e execução antecipada. | Testar por papel, com falha repetida, pausa com atrasos, alteração de data, perda de acesso e dois comandos concorrentes. Mostrar falhas por resolver mesmo fora do período das métricas. |

## Execução proposta

1. Registar intenção de forma tipada no PostgreSQL, com escopo de evento, instante de execução, versão da programação, autor e estado. A grelha administrativa apresenta BRT. A versão da programação impede que uma edição antiga confirme uma operação entretanto alterada.
2. Um único job procura pequenos lotes vencidos através de um índice. A execução manual e a agendada usam o mesmo núcleo. Dentro da transação, obter o bloqueio do evento, verificar revisão, permissões, conflitos e validade temporal. Guardar alteração, resultado e auditoria atomicamente. Uma tentativa repetida deve devolver o resultado já confirmado.
3. Reavaliar as operações vencidas por tipo. Encerramentos ainda necessários podem proteger o evento após uma interrupção. Publicações e aberturas dependem da janela útil e dos encerramentos seguintes. Uma libertação irreversível TLA/Sponsor pode executar entre a hora agendada e 15 minutos depois, inclusive. Acima desse limite fica pendente de revisão no ADMIN. O atraso conta desde o horário original aprovado, incluindo espera por bloqueios e tentativas repetidas. Uma expiração nunca move vagas por si só.
4. Duplicação e templates criam rascunhos com grupos, categorias e inscrições fechados. Reservar uma identidade independente para o banner, tratar falhas de Storage e permitir repetir a operação sem criar uma segunda cópia. Preservar a visualização de bloqueio/progresso já usada pelo ADMIN.
5. Confirmar a precedência de ações manuais, mudanças de data, pausa, arquivo e revogação de acesso no backend. Tornar o estado e a recuperação visíveis ao Super Admin sem expor eventos alheios ao organizador.

## Validação, publicação e reversão

- Executar testes PostgreSQL 17 com dados fictícios, incluindo concorrência entre agendador, alteração manual e inscrições simultâneas. Verificar também indisponibilidade, expiração, repetição, falta de permissões e mudança de dia BRT.
- Usar os workflows existentes de qualidade, segurança/regressão, concorrência, recuperação, compilação/Pages e layout. Manter Node 24, asserções de ordenação e validação dos identificadores de versão Alpha.
- Usar Chromium, Firefox e WebKit nas larguras 320, 360, 393, 430, 768, 1024, 1280, 1440 e 1920 px. Guardar evidências desktop/mobile e distinguir emulação de ensaio em equipamento físico.
- Preparar e testar as migrações aditivas em ambiente isolado. Integrar frontend, funções e políticas apenas depois dos testes. Ativar o job após a publicação validada. Começar sem programações para eventos existentes. O evento piloto de 64 pessoas fica fora dos ensaios.
- Preparar um interruptor do motor e validar que suspende novos trabalhos. Se houver regressão, suspender o processamento, aguardar transações em curso, preservar o histórico e reverter a interface para a versão compatível. Qualquer conversão já confirmada exige reconciliação com as vagas efetivamente ocupadas. A reversão de código nunca deve tentar desfazer uma conversão indiscriminadamente.
- Na entrega integrada, registar versão efetivamente publicada, migrações aplicadas, frequência real e atrasos do agendador, resultados de CI, evidências e limitações. Este levantamento não substitui essas provas.

## Referências

- [PR #48 · Dashboard Executivo](https://github.com/toplinkagency/portal/pull/48)
- [Publicação validada da versão de base](https://github.com/toplinkagency/portal/actions/runs/47841698701)
- [Execução do backup cifrado](https://github.com/toplinkagency/portal/actions/runs/47843199852)
- [Documentação do Supabase Cron](https://supabase.com/docs/guides/cron)

## Decisão operacional de 07/12/2026 · tolerância de 15 minutos

Para uma libertação TLA ou Sponsor programada às 19h00 BRT, a janela inclui as 19h15m00s exatas. Antes das 19h00 o pedido aguarda. A partir de 19h15m00,000001s, a programação segue para revisão e preserva as categorias atuais. O responsável deverá confirmar uma nova revisão no ADMIN para voltar a autorizar a operação. Repetir a mesma tentativa não renova o prazo.

O ramo de desenvolvimento contém a migração `20261207153000_tla_v5_reserved_release.sql`. A transação interna verifica a identidade da revisão e as permissões atuais, bloqueia as vagas elegíveis e verifica o relógio do servidor depois de adquirir os bloqueios. Se o prazo terminar durante a conversão, a transação desfaz o lote e a auditoria de vagas desse lote, guardando o resultado para revisão. Os fluxos manual e agendado reutilizam a mesma conversão de uma vaga. A libertação manual já existente conserva o seu contrato.

A migração não agenda qualquer execução. O motor integrado deverá chamar a função interna com a revisão aprovada, depois de verificar a pausa do evento e as restantes condições do cronograma. A exposição no Centro de automatizações, as notificações, a ativação do cron e a publicação são etapas da entrega integrada. A validação está em `tests/scheduled_release.py` no workflow PostgreSQL 17 existente.
