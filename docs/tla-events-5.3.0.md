# TLA Events 5.3.0

## Alterações desta versão

A administração configura eventos sem patrocinadores, com Sponsor padrão ou com pelo menos dois patrocinadores com nome. Os três tipos de inscrição continuam a ser TLA, Sponsor e Público. As vagas, inscrições e entradas na fila usam o identificador do patrocinador no respetivo evento. O organizador pode alterar o nome sem alterar o histórico da inscrição.

A página pública apresenta o montante na primeira linha de Prêmios e o ID Poppo junto ao anfitrião. O slideshow reproduz automaticamente e respeita a preferência de movimento reduzido. O portal administrativo tem uma aplicação instalável com identidade própria e arranque em admin.html.

A lista de espera aceita um número de WhatsApp opcional, guardado com consentimento explícito. A posição depende das regras existentes de categoria e ordem de entrada. O organizador pode iniciar um contacto com wa.me e continua a confirmar manualmente a atribuição e a remoção de vagas. A mensagem Entendi encerra a confirmação de entrada.

## Dados e compatibilidade

| Objeto | Comportamento |
|---|---|
| events.sponsor_mode | O valor inicial single preserva as inscrições antigas. O texto comercial preexistente continua independente. |
| tla_sponsors.members | UUID permanente, evento, nome, ordem, abertura e datas. O membro técnico do evento representa a categoria antiga sem atualizar as inscrições arquivadas. |
| event_slots, registrations, event_waitlist e tla_automation.operations | Associação opcional para dados antigos e obrigatória para o Sponsor nomeado em eventos múltiplos. As referências e a validação de evento são aplicadas no servidor. |
| tla_contact.waitlist_numbers | Uma linha por contacto consentido, com eliminação em cascata e acesso apenas pela consulta administrativa autorizada. |
| Histórico | A auditoria identifica alterações de configuração, conversões e transferências. O arquivo guarda o resumo por patrocinador. A eliminação definitiva mantém a verificação de Super Admin. |

A criação e a alteração de modalidade são transacionais. Ao converter um evento antigo, o organizador indica o destino de cada vaga, inscrição e entrada na fila. Todos os dados são validados antes do commit. Uma inscrição ativa deve corresponder ao titular da vaga. Os agendamentos antigos com alvo Sponsor continuam a abranger toda a categoria. A cópia de um evento cria identificadores novos e converte as referências da origem.

A alocação bloqueia o evento e a vaga na mesma transação PostgreSQL. Os índices únicos das inscrições ativas continuam a proteger o ID Poppo e a ocupação da vaga. A libertação individual ou coletiva valida a seleção de vagas livres previamente mostrada e mantém um recibo para repetição da mesma operação. A redistribuição só move vagas Sponsor livres. A operação em todos os grupos é revertida se algum grupo não puder aceitar a distribuição.

## Mapa do código

| Área | Ficheiros |
|---|---|
| Banco de dados | Migrações de 20261208193000 a 20261208202000 em supabase/migrations. Contactos, configuração, inscrições, consultas, operações, automatizações, templates, catálogo e redistribuição. |
| Edge Functions | supabase/functions/super-task/index.ts e supabase/functions/tla-lookup-registration/index.ts. Validação de entrada, associação de patrocinador e lista de campos permitidos na resposta pública. |
| Página pública | events/index.html, tla-public.css, tla-sponsor-options.js, tla-v411-registration.js, tla-v413-lookup.js, tla-v47-waitlist.js, tla-waitlist-contact.js e tla-v493-showcase.js. A biblioteca de números e a licença estão identificadas em docs/licenses. |
| Administração | events/admin.html, tla-sponsor-admin.js, tla-sponsor-operations.js, tla-rounds-ui.js, tla-manual-registration.js, tla-v471-participant-actions.js, tla-v47-admin.js, tla-admin-confirm.js, tla-v49-admin.js, tla-v495-select.js e tla-v5-automation.js. |
| Exportação e instalação | events/tla-v471-export.js, admin.webmanifest, ícones PNG, tla-admin-install.js, tools/build-events.cjs e metadados de versão. |
| Verificação | tests/sponsor_integration.py, tests/sponsor-browser.cjs, tests/sponsor-exports.test.cjs e verificações de instalação, publicação e retrocompatibilidade existentes. |

## Verificação e publicação

Executar o build e as regressões Node, o workflow PostgreSQL 17 e o Browser Layout QA no mesmo commit. O teste de dados usa uma base descartável. Os testes de navegador usam identidades fictícias. O caminho de instalação desktop lança a janela instalada e verifica se abre diretamente no painel. O teste de privacidade verifica que o telefone só está presente na resposta administrativa e que os CSV e as listas de WhatsApp o omitem.

Antes da publicação, identificar o último backup cifrado utilizável e conservar os identificadores das versões atuais das duas Edge Functions e do build Pages. Aplicar as migrações em ordem, publicar as funções com a configuração JWT existente e, por fim, disponibilizar o frontend. Conferir a versão publicada e abrir um evento legado e um evento de ensaio. A migração de dados comerciais de um evento deve partir das atribuições indicadas pelo organizador.

## Recuperação

1. Suspender alterações no evento afetado e registar o horário e a versão. Guardar um novo backup antes de intervir sobre inscrições entretanto recebidas.
2. Para um problema visual, voltar ao build Pages anterior. Em eventos já convertidos, manter fechadas as inscrições até repor um frontend que reconheça os patrocinadores.
3. Para um problema numa função, repor a versão anterior da Edge Function ou a definição SQL correspondente ao commit anterior, preservando as tabelas novas. Fazer primeiro o ensaio numa cópia da base. A versão anterior só consegue operar plenamente eventos em modo padrão.
4. Se houver corrupção de dados, verificar o SHA-256, decifrar o backup e restaurar num projeto isolado conforme o procedimento de recuperação do repositório. Comparar inscrições, vagas, fila, contactos e histórico com as operações posteriores ao backup antes de redirecionar o portal.
5. Conservar as relações e os dados de todos os patrocinadores durante a recuperação. Um rollback destrutivo das colunas ou da base exige cópia validada e reconciliação das inscrições posteriores.

## Armazenamento e desempenho

O crescimento depende do número de patrocinadores, dos índices sobre associações com UUID, dos contactos consentidos e dos registos de auditoria. As configurações reaproveitam as vagas existentes. O cálculo da disponibilidade usa os índices das vagas do grupo e das inscrições ativas. A consulta de posição usa a fila global do evento. As alterações simultâneas ao mesmo evento podem aguardar o bloqueio transacional. A biblioteca de formatação telefónica carrega quando o formulário de espera é aberto. A capacidade e o tempo de resposta reais dependem da distribuição de eventos e do tráfego em produção.

