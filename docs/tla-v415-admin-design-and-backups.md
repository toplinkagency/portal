# TLA EVENTS — V4.15 | Backups 4× por semana e Design System ADMIN

## Estado real dos backups (06/12/2026)

A execução **#16** (main, GitHub Actions) terminou com indicação verde, mas **não criou nenhum backup**: as fases de exportação, encriptação e upload foram ignoradas; não existe artefacto. Os quatro `Repository Secrets` estavam vazios no runner.

A V4.15 corrige o falso sucesso: ausência de qualquer dos quatro segredos causa **falha imediata, visível a vermelho**, e mostra somente o **nome** do segredo em falta. Não publica ficheiros vazios.

## Configuração única — responsável do projeto

1. Abrir [GitHub: Repository Secrets](https://github.com/toplinkagency/portal/settings/secrets/actions).
2. Criar os quatro valores em `Repository secrets → New repository secret`:
   - `TLA_BACKUP_DB_URL`: URI de ligação ao Supabase pelo **Session Pooler**, porta `5432`, com palavra-passe e SSL.
   - `TLA_BACKUP_SUPABASE_URL`: URL HTTPS do projeto Supabase de produção.
   - `TLA_BACKUP_SERVICE_ROLE_KEY`: chave privilegiada da API guardada **apenas** no GitHub Actions, nunca no browser.
   - `TLA_BACKUP_PASSPHRASE`: frase-passe longa, aleatória e exclusiva, guardada em gestor de palavras-passe e cópia de emergência offline.
3. **Não enviar os valores ao ChatGPT**, não os anexar a issues nem a commits.

**Depois da configuração, os backups automáticos não precisam de cliques.**

## Agendamento e backup manual

O workflow corre **segunda, quarta, sexta e domingo às 04:00 no fuso Europe/Lisbon**, com horário de verão automático. O GitHub Actions pode atrasar execuções e workflows de repositórios públicos podem ser desativados após longo período de inatividade; não é garantia de RPO/RTO ou uptime.

Para criar uma cópia extra a qualquer momento, abrir [GitHub Actions — Disaster Backup](https://github.com/toplinkagency/portal/actions/workflows/tla-disaster-backup.yml), escolher **Run workflow → main → Run workflow**.

O botão equivalente no ADMIN é uma ligação ao GitHub, porque o browser do portal não possui (nem deve possuir) o token de administração do repositório. Nunca introduzir um token GitHub no HTML/Supabase público para simular automação.

O novo workflow só termina com sucesso depois de exportação, encriptação AES-256-GCM, validação SHA-256 e upload do arquivo.

## Cópia local e recuperação

Em **Actions → execução concluída → Artifacts**, descarregar o ZIP, extrair `.tla.enc` e `.sha256`, guardar em local protegido e usar o validador SHA-256 do ADMIN.

A verificação do hash **não é um teste integral de restauro**; deve ser complementada por recuperação periódica para um projeto Supabase isolado. Não executar SQL de restauro diretamente no projeto principal.

Os arquivos do GitHub têm a retenção configurada para 90 dias. Recomenda-se uma cópia externa independente dos serviços GitHub/Supabase. A data da última cópia local validada só pode ser atestada no dispositivo usado, não noutros computadores.

## ADMIN Design System

O novo controlador `tla-v415-admin-design.js` define os ícones SVG de uso administrativo, a distribuição visual por função, as indicações de expansão e o menu mobile; `tla-v415-admin-design.css` centraliza tokens de cor, raio, spacing e componentes.

Os painéis existentes **não são reconstruídos**: os mesmos elementos DOM/IDs, handlers e formulários são movidos para três zonas visuais:

1. Gestão operacional: Notificações, Gestão de eventos, Gestão de administradores, Arquivo.
2. Personalização: Aparência do portal.
3. Sistema e infraestrutura: Capacidade Supabase, Backup e recuperação.

A visibilidade é herdada das permissões existentes (Super Admin e organizadores); uma categoria sem painéis autorizados fica oculta. O DOM é movido sem clonagem e sem pedidos à base de dados.

Cabeçalho: logo e identidade TLA; versão discreta; atualizações; conta; portal público. Em ecrãs estreitos, as ações secundárias aparecem no menu de conta. A mensagem «A aplicação está atualizada» deixa de ficar permanentemente visível, mas o sistema de atualização automática continua ativo.

`tests/tla-v415.test.cjs` e `tests/tla-v415-browser.cjs` incluem verificação de ícones, accordions, teclado, responsive e estados de backup.

## Limites que não devem ser omitidos

- Um workflow agendado, mesmo quatro vezes por semana, **não garante** que existe um backup utilizável quando o Supabase ou a rede estão offline.
- A palavra-passe de encriptação perdida pode tornar os arquivos irrecuperáveis.
- O restauro de produção a partir de um browser permanece bloqueado; uma recuperação séria requer uma cópia íntegra e um ensaio num ambiente isolado.
- Este release não altera funções Supabase, permissões, RLS, inscrições, eventos, pagamentos, lista de espera, auditoria, monitorização de capacidade nem atualização automática.
