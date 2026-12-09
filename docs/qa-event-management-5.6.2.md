# Gestão individual de eventos · 5.6.2

## Auditoria e alteração

Na 5.6.1, os controlos de requisito e de patrocinadores eram montados junto ao topo do cartão. O banner era reposicionado a seguir à ocupação por um observador. O estado, a data e os contadores surgiam mais abaixo. O requisito tinha um ícone e espaçamento próprios, os patrocinadores não tinham ícone e a gestão rápida desenhava uma seta adicional.

A 5.6.2 mantém a ordem no próprio documento e no percurso de teclado. Não há um novo nível de expansão. Os módulos continuam responsáveis pelos respetivos formulários, consultas, validações e operações.

| Área | Ordem ao expandir um evento |
| --- | --- |
| Cabeçalho | Nome, estado, data, grupos, inscrições ativas, Recolher e Página pública |
| Gestão operacional | Gestão rápida de inscrições e vagas, Resumo de ocupação, Gerir participantes e grupos, Libertar vagas TLA/Sponsor para Público, Automatizações do evento |
| Configuração do evento | Banner do evento, Requisito mínimo para participar, Configuração de patrocinadores, Configuração · Auditoria avançada |
| Ações críticas | Eliminar definitivamente, apenas para Super Admin |

Uma operação indisponível pelas regras originais continua ausente. As ações de configurar um rascunho, validar e arquivar, ou recuperar um evento continuam nos estados aplicáveis.

## Implementação

| Ficheiros | Alteração |
| --- | --- |
| `events/admin.html`, `events/tla-v498-layout.js` | Ordem, cabeçalho com contagem atualizável e filtragem por estado |
| `events/tla-v415-admin-design.js`, `events/tla-event-management.css` | Cabeçalho reutilizável de accordion, biblioteca SVG, tokens, foco, movimento reduzido e quebra em ecrãs estreitos |
| `events/tla-admin-controls.css`, `events/tla-requirement.css`, `events/tla-v410-admin-layout.css` | Retirada da seta duplicada e isolamento dos estilos anteriores dos novos cabeçalhos |
| `events/tla-v42-admin.js`, `events/tla-v49-admin.js`, `events/tla-v4-admin.js` | Posicionamento da gestão rápida, da ocupação, do banner e da auditoria |
| `events/tla-v5-automation.js`, `events/tla-requirement-admin.js`, `events/tla-sponsor-admin.js` | Estados do evento, atualização após guardar e tratamento de falhas de consulta |
| Manifestos, páginas de entrada, recurso de contacto, histórico e testes da versão | Publicação conjunta e atualização pelos mecanismos existentes |
| `.github/workflows/tla-registration-concurrency.yml`, `tools/start-session-qa.sh`, `tests/session-qa-start.sh` | Arranque isolado, classificação sem expor o log bruto, teste do limite de tentativas e da ocultação de dados |
| `.github/workflows/tla-v49-browser.yml`, `tests/event-management-browser.cjs` e testes de estrutura anteriores | Validação do painel real com respostas de teste e comparação com a versão publicada anterior |

Não há migrações, chamadas novas de escrita no servidor, alterações de permissões ou limpeza de armazenamento dos navegadores.

## Evidências e limites

No workflow **TLA Events Browser Layout QA**, o artefacto **tla-v49-browser-screenshots** contém a pasta `event-management`. Os pares `desktop`, `android-chrome` e `ios-safari` usam a mesma configuração de evento e mostram o antes e o depois. A referência anterior é o commit publicado `8a2936cd186ce4f9aafc66969c2402bdebaa9bde`. Os ficheiros JSON registam as larguras validadas por perfil. O artefacto **tla-public-windows** inclui Chrome e Edge instalados no runner Windows.

São verificadas as larguras 320, 360, 375, 390, 412, 430, 768, 1024, 1280, 1440, 1920 e 2560 px, a orientação horizontal e o conteúdo ampliado a 125%. As asserções abrangem a ordem, as permissões, os contadores, a geometria, o foco, Enter/Espaço, o estado expandido, a gravação de configuração e o recarregamento. Os testes funcionais existentes continuam a verificar as operações sobre o ambiente isolado de PostgreSQL, autenticação e armazenamento suportado pelas respetivas fixtures.

Os perfis Android e iOS são emulados. O perfil Chrome iOS usa WebKit e uma identificação de navegador adaptada. O teste WebKit de desktop não representa uma execução de Safari num Mac físico. Os testes de acessibilidade cobrem estes critérios específicos e não constituem uma certificação WCAG.
