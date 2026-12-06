# TLA EVENTS — V4.13 «Consultar minha inscrição»

## Fluxo público

Apenas em `/events/?slug=<evento>` quando o evento é publicamente visível. O novo componente surge imediatamente depois de **Inscrição no evento**, recolhido por defeito, com estilo secundário. O Poppo ID continua a ser texto, aceita zeros iniciais e usa o mesmo guia `GuiaID.png`.

1. Abrir **Consultar minha inscrição**.
2. Introduzir Poppo ID, resolver Cloudflare Turnstile (modo managed/adaptativo) e carregar em **Consultar** ou Enter.
3. Ler o estado atual, sempre a partir do Supabase. O resultado nunca é guardado no navegador. Nova consulta exige token Turnstile novo.
4. Se houver alterações administrativas, voltar a **Consultar**. Não existe polling silencioso sem CAPTCHA (proteger contra enumeração).

### Resultados

| Estado | Exibição |
| --- | --- |
| `confirmed` | Grupo atribuído, dia e horário oficial Brasília (BRT), dia e horário regional, categoria, mensagem verde de confirmação |
| `pending` | Os mesmos dados, mas com aviso de **reserva provisória**, nunca confirmação |
| `waitlist` | Estado âmbar, preferência de grupo/horário quando indicada, sempre assinalada como preferência |
| `not_found` | Mensagem neutra e possibilidade de corrigir o ID; sem histórico de remoções/rejeições |

Eventos `paused`, `closed` e `completed` continuam consultáveis quando a página pública existir, e acrescentam um aviso sobre o estado do evento. Inscrições fechadas, grupos lotados e listas de espera desativadas **não bloqueiam** consultas existentes. Eventos em `draft`, arquivados ou eliminados nunca são devolvidos.

O horário usa exatamente as funções da página pública `formatDateOnlyInZone` e `formatTimeInZone`, com `Intl.DateTimeFormat`, sem fusos fixos. A data regional é mostrada mesmo quando difere do dia oficial.

## Backend e limites de segurança

A página comunica apenas com `POST /functions/v1/tla-lookup-registration`. O pedido contém `event_id`, `poppo_id` e `turnstile_token`. Não inclui nome, contacto, password, URL com Poppo ID ou autenticação do participante.

A Edge Function (JWT desligado intencionalmente para permitir visitantes anónimos) verifica:

- origem permitida `https://toplinkagency.github.io`;
- `event_id` como UUID válido, Poppo ID de 1–30 dígitos, payload de tamanho limitado;
- token Turnstile **de utilização única**, verificado no servidor através do Cloudflare Siteverify;
- hostname `toplinkagency.github.io` e ação `tla_lookup`;
- rate limit atómico: **120 por evento/minuto, 8 por visitante/10 minutos e 5 por Poppo ID/10 minutos**;
- autorização da RPC exclusivamente via chave privilegiada **no servidor**, sem acesso direto a tabelas pelo browser.

A nova tabela `tla_lookup_rate_limits` tem RLS ativo e não permite acesso de utilizadores anónimos/autenticados. O identificador do visitante e do Poppo ID só é guardado como HMAC-SHA256 com chave de ambiente; não persistimos IP ou Poppo ID em claro nos contadores de proteção.

A RPC interna `tla_lookup_registration_internal` usa `SECURITY DEFINER`, `search_path = ''`, qualificação explícita e privilégios `EXECUTE` revogados a `anon`, `authenticated` e `PUBLIC`, concedidos apenas a `service_role`. Separa consulta de uma inscrição efetiva (`pending`, `confirmed`) da lista de espera (`waiting`) e devolve exclusivamente os campos de interface.

**Privacidade:** qualquer pessoa com conhecimento de um Poppo ID válido pode conhecer um estado operacional mínimo. O Poppo ID **não comprova a identidade**. Cloudflare e limites de consultas reduzem a recolha em massa, mas não garantem privacidade contra terceiros que conhecem um ID específico. Um nível superior exigiria um segundo fator de posse (por exemplo, um código secreto entregue na inscrição), incompatível com o requisito de usar apenas Poppo ID nesta versão.

## Testes e observabilidade

- `tests/tla-v413.test.cjs`: contratos HTML/JS/SQL, proibições de campos privados, permissões e reutilização do fuso.
- `tests/tla-v413-edge-smoke.cjs`: endpoint Supabase real, sem ID legítimo nem captcha válido: CORS, erros HTTP, cache e origem não autorizada.
- `tests/tla-v413-browser.cjs`: Chromium/Firefox/WebKit com respostas simuladas, estados e falhas, Enter, zeros iniciais, alterações de ID, abort/corridas, mudanças de data e larguras de 320–1920 px.
- `.github/workflows/tla-quality.yml` e `tla-v49-browser.yml`: testes Node 24, screenshots em `test-results/v413*.png` e upload para Actions Artifacts.

Após o deploy, um teste real com CAPTCHA válido a partir da página de produção confirma o fluxo fim a fim. Testes simulados não substituem esse teste final.

## Deploy e rollback

1. Supabase: aplicar `supabase/migrations/20261206194500_tla_v413_self_lookup.sql`; verificar que `anon` e `authenticated` **não têm EXECUTE** sobre as novas RPCs.
2. Supabase: publicar `tla-lookup-registration` com `verify_jwt=false`; não remover/alterar o endpoint de inscrição `super-task`.
3. GitHub: validar CI do PR, aprovar e fundir para `main`; Pages publica a versão `4.13.0`.
4. Verificar no domínio oficial que os estados e fusos são coerentes e que o Turnstile funciona.

Reversão rápida: reverter o commit frontend para ocultar a consulta, sem tocar nas inscrições. A função e a tabela podem permanecer inativas sem afetar eventos. Não remover a RPC nem a tabela enquanto houver consultas em curso.

A branch V4.11 de **Backup e Recuperação** (PR #36) é independente e permanece preservada. Antes de a fundir, terá de ser atualizada para a versão do frontend em vigor para evitar perda de alterações.
