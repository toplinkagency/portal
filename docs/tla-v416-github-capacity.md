# TLA EVENTS — V4.16 | Capacidade GitHub

Repositório: **toplinkagency/portal** (público).
Confirmação das referências: **6 de dezembro de 2026**.

## Arquitetura e segurança

- UI: `events/tla-v416-github.js` + `tla-v416-github.css`, accordion Super Admin no Design System administrativo.
- API: **Supabase Edge Function `tla-github-capacity`**. Para o utilizador, `verify_jwt=false` no gateway é compensado por validação de `auth.getUser(token)` no servidor e consulta ao estado efetivo `public.admin_users` (Super Admin, ativo, password atualizada); sem privilégios de administrador os pedidos recebem 403.
- Agendamento: **Supabase pg_cron** a cada hora `0 * * * *` e `pg_net`. A chave interna de 64 caracteres é aleatória e permanece em tabela RLS protegida; não consta no comando cron nem no frontend. As credenciais Supabase privilegiadas permanecem exclusivamente nas variáveis do Edge Runtime.
- Cache: `tla_github_capacity_state` mantém a última recolha válida, um lock de 90 segundos e um cooldown de 5 minutos para pedidos manuais. O painel recebe snapshots privados do backend e não chama a API GitHub diretamente.
- `TLA_GITHUB_MONITOR_TOKEN` é **opcional** e, se necessário, deve ser um token de leitura guardado exclusivamente nos segredos da Edge Function, com autorização mínima para o repositório. Sem token, recolhem-se as métricas que a API permite anonimamente. O token nunca é enviado para o site GitHub Pages ou para outros hosts.
- Armazenamento: tabelas RLS com `REVOKE` de `anon` e `authenticated`; apenas `service_role` tem acesso à cache e notificações, o backend valida autorização antes de responder.
- Os estados e alertas persistem em tabelas distintas, não alteram inscrições nem notificações históricas de eventos.

## Indicadores — fonte e disponibilidade

| Indicador | Fonte | Interpretação |
| --- | --- | --- |
| Tamanho do repositório | REST `GET /repos/toplinkagency/portal`, campo `size` (KiB) | Comparação com **referência recomendada** de 1 GB para a origem GitHub Pages, não limite universal GitHub |
| Website publicado | Total calculado durante o build `.site`, publicado em `build-report.json` | Valor exato dos ficheiros do site efetivamente produzido e publicado; limite GitHub Pages **1 GB** |
| Tráfego Pages | **Métrica indisponível** (não existe consumo real acessível pela API oficial de uso do site) | Referência **100 GB/mês**, limite flexível |
| Artifacts | REST `GET /repos/.../actions/artifacts` com paginação até 1000 itens | Bytes e quantidade existentes neste repositório, **não** o consumo faturável agregado da conta. O plano GitHub Free disponibiliza 500 MB de armazenamento de artifacts na conta, quando aplicável |
| Retenção | Ficheiro oficial do workflow do projeto | Configuração do backup **90 dias**, quando a API de ficheiros estiver acessível |
| Cache GitHub Actions | REST `GET /repos/.../actions/cache/usage`; capacidade configurada via `/storage-limit` | Incluído **10 GB** por repositório, sujeito a configuração/condições; desconhecido quando a API rejeitar a consulta |
| Deployments e workflows | REST `GET /repos/.../actions/runs`; Pages API quando disponível | Estado e data da última execução, falhas não significam necessariamente falta de capacidade |
| Plano e faturação | REST GitHub, apenas se autorizada | **Indisponível** sem fonte oficial autorizada. Não inferir plano Free por o repositório ser público |

O ficheiro publicado `build-report.json` contém somente métricas do **site público** e referências do build. **Não** inclui dados privados, capacidade de artifacts, cache, faturação nem tokens. A API privada GitHub Capacity devolve o snapshot completo apenas a Super Admin autenticado.

## Classificação

- **Normal**: menos de 60%.
- **Atenção**: 60% a menos de 80%.
- **Elevada**: 80% a menos de 95%.
- **Crítica**: 95% ou mais.
- **Indisponível**: sem leitura válida (nunca convertida em 0%).
- **Desatualizada**: recolha fora da janela de validade, com últimos valores anteriores identificados.

O estado geral usa a utilização mais elevada entre as métricas aplicáveis e válidas. A monitorização é explicitamente parcial sempre que existam métricas sem dados.

## Notificações

O backend grava alterações de nível **uma vez por transição**, inserindo notificações apenas para Super Admin ativo. Ao regressar a `normal`, encerra alertas anteriores. O frontend reúne estas notificações com o stream administrativo já existente e permite marcar como lidas, sem duplicação por refresh.

## Acessos

No ADMIN: **Sistema e infraestrutura → Capacidade GitHub**.
A secção começa recolhida e possui botões de atualizar e acessos para Repositório, Actions, GitHub Pages e faturação.

## Limites e precauções

- As APIs poderão restringir métricas por permissões, rate limiting, ou alterações futuras. Em caso de erro, os últimos valores são preservados e identificados como desatualizados.
- Atualizações manuais do portal consultam a cache; apenas o backend recolhe da GitHub API.
- Não existem operações destrutivas: sem eliminação de artifacts/cache, sem alterações de faturação nem alterações ao sistema de backups.
- O site usa GitHub Pages. O GitHub indica que Pages não se destina a alojar negócios online/SaaS como serviço gratuito; esta restrição de utilização deve ser considerada separadamente da capacidade técnica.

Fontes (oficiais):
- https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- https://docs.github.com/en/billing/concepts/product-billing/github-actions
- https://docs.github.com/en/rest/actions/cache
- https://supabase.com/docs/guides/functions/auth-legacy-jwt
- https://supabase.com/docs/guides/cron
