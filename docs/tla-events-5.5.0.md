# TLA Events 5.5.0 — Requisito mínimo para participar

## Utilização

Em **Criar evento** ou **Gerir evento**, expanda **Requisito mínimo para participar**. A ativação sugere TLA e um texto editável em português do Brasil. Escolha as categorias ou os patrocinadores específicos. A opção coletiva Sponsor abrange os patrocinadores adicionados futuramente. A pré-visualização permite percorrer a declaração antes de guardar. Um rascunho pode ser preparado durante a criação. A abertura das inscrições ou da fila requer vagas configuradas nas categorias selecionadas.

A confirmação aparece depois de validar o formulário, antes de enviar a inscrição ou a entrada na fila. O participante pode voltar, corrigir os dados e confirmar novamente. Uma alteração simultânea das condições exige a leitura da versão atualizada. A aprovação TLA/Sponsor continua a cargo do organizador. Os administradores consultam a declaração no detalhe do participante ou da entrada na fila. Uma operação manual abrangida requer que o administrador assuma a responsabilidade. O registo identifica separadamente a origem da declaração.

## Arquitetura e segurança

A migração `20261208230749_participation_requirement.sql` cria o esquema privado `tla_requirement`. Cada edição cria uma versão por evento. A entrada guarda uma referência à versão, a origem, a categoria, o patrocinador e a hora do servidor. O texto fica armazenado uma vez por versão. As tabelas têm RLS ativa e as funções administrativas verificam as permissões no evento. A página pública recebe o texto e o âmbito ativos através do snapshot existente.

A Edge Function `super-task` continua a validar CAPTCHA, limites de tentativas, regulamento e parâmetros. A RPC de submissão é exclusiva do serviço. O bloqueio transacional do evento serializa a confirmação com alterações ao requisito. Os triggers nas inscrições e na fila verificam também os caminhos de escrita antigos, incluindo clientes com recursos em cache. A gravação da participação e da respetiva declaração pertence à mesma transação. As regras existentes continuam a decidir ocupação, aprovação e posição na fila.

Uma promoção só reutiliza a declaração da fila quando correspondem a pessoa, a categoria, o patrocinador e a versão. As cópias de eventos e templates preservam o conteúdo e associam as categorias aos novos identificadores dos patrocinadores. Os índices suportam a consulta da versão mais recente e das declarações por participante. O arquivo mantém o histórico sujeito às permissões existentes. As chaves estrangeiras eliminam as dependências na eliminação definitiva.

## Ficheiros

| Área | Ficheiros |
|---|---|
| Dados e API | `supabase/migrations/20261208230749_participation_requirement.sql`, `supabase/functions/super-task/index.ts` |
| Experiência pública | `events/index.html`, `tla-requirement.js`, `tla-requirement.css`, `tla-turnstile.js`, `tla-v47-waitlist.js` |
| Administração | `events/admin.html`, `tla-requirement-admin.js`, `tla-sponsor-admin.js`, `tla-manual-registration.js`, `tla-v471-participant-actions.js`, `tla-v47-admin.js`, `tla-v497-admin-ui.js` |
| Exportação e atualização | `events/tla-v471-export.js`, `tla-waitlist-contact.js`, `reset-password.html`, `version.json`, `app-version.json`, `tests/release-version.cjs` |
| Verificação | `tests/sponsor_integration.py`, `tests/visual-feedback-browser.cjs`, `.github/workflows/tla-v49-browser.yml` |

Os ficheiros de interface sem diretório na tabela pertencem a `events/`. O CSV administrativo acrescenta estado, versão e data da declaração. O texto do requisito e o contacto privado ficam fora das exportações para WhatsApp. O frontend usa o mecanismo existente de recursos com hash e identificação da versão publicada.

## Evidência e alcance dos testes

O teste de integração usa PostgreSQL 17 descartável e as migrações reais. Cobre criação em rascunho, bloqueio da abertura, versões antigas, configuração inválida, permissões, tentativa de inscrição sem declaração, atribuições concorrentes, promoção, contacto opcional, histórico, duplicação e preservação do estado pendente. A suite de navegador simula as respostas do serviço e do CAPTCHA para controlar estados e concorrência. Verifica as duas formas de entrada, os controlos de consentimento, o foco, o regresso ao formulário, a pré-visualização, o som e a apresentação responsiva. Os testes automatizados usam motores de navegador e perfis de ecrã. Não substituem ensaios manuais com dispositivos físicos ou um leitor de ecrã.

| Contexto | Captura |
|---|---|
| Admin a 390 px | [Configuração em telemóvel](tla-events-5.5/v55-chromium-390-admin.webp) |
| Admin a 1440 px | [Configuração em desktop](tla-events-5.5/v55-chromium-1440-admin.webp) |
| Público a 390 px | [Confirmação da lista de espera](tla-events-5.5/v55-chromium-390-waiting.webp) |
| Público a 1440 px | [Confirmação integrada na inscrição](tla-events-5.5/v55-chromium-1440-pending.webp) |

## Compatibilidade e operação

Eventos antigos começam com o requisito desativado. A migração evita reescrever as inscrições anteriores. O armazenamento cresce com o número de versões e operações registadas. A leitura pública obtém uma versão indexada por evento. No painel, o carregamento das opções é diferido até abrir o evento. O modelo mantém o bloqueio por evento durante a atribuição de vagas. O débito em condições de carga de produção não foi medido.

O backup cifrado existente exporta o esquema e os dados da base sem restringir a exportação aos esquemas da aplicação anteriores. Um ensaio de restauro deve usar uma base isolada e conferir as referências entre declarações, versões, eventos e inscrições antes de qualquer reposição em produção.

## Recuperação

1. Em caso de incidente, encerre temporariamente as inscrições e a fila dos eventos afetados. Guarde um backup cifrado e valide o SHA-256 e a integridade antes do restauro.
2. Para suspender apenas o requisito, um administrador pode desativá-lo por evento. A operação cria uma versão e preserva todas as declarações históricas.
3. Para reverter a aplicação completa, desative os requisitos ativos antes de repor a versão 5.4.1 de Pages e da função `super-task`. Mantenha as tabelas e a migração aditiva. Clientes antigos não conseguem confirmar requisitos ativos.
4. Valide o catálogo, o formulário, a fila e o acesso administrativo num evento de ensaio. Reabra as entradas quando a versão e as permissões estiverem verificadas. Uma recuperação com perda de dados exige restauro isolado e reconciliação das alterações posteriores ao backup.
