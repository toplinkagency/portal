# TLA Portal — Backup e recuperação V5.7.17

**Estado:** mecanismo de recuperação por operador disponível; ensaio funcional completo não realizado. Não confundir integridade criptográfica com restauro validado.

## Política de segurança

O módulo aparece imediatamente sob **Capacidade Supabase**, apenas no painel de **Super Administrador**. O acesso visual não substitui autenticação real: a execução dos backups usa credenciais **apenas nos GitHub Actions Secrets** e a validação do utilizador no GitHub. Nunca é enviado um `service_role` para um cliente web.

É deliberadamente impossível executar um **restauro destrutivo em produção a partir de um browser**. Recuperar um projeto exige um ambiente Supabase isolado e verificação de funcionalidade antes de comutação.

O backup **não assegura 100% de disponibilidade**, não repara falhas no GitHub Pages ou Supabase e não constitui um sistema de logs de segurança imutável. Quando o fornecedor principal está indisponível, aceder aos painéis GitHub e Supabase diretamente.

## 1. Ativação do backup

Configurar exclusivamente em **portal-backups > Settings > Secrets and variables > Actions** estas quatro entradas (nunca num ficheiro do repositório, issue ou chat):

| Secret | Valor a configurar |
|---|---|
| `TLA_BACKUP_DB_URL` | Connection string Supabase **Session Pooler**, porta 5432, com SSL; obtenha em Supabase > Connect |
| `TLA_BACKUP_SUPABASE_URL` | URL HTTPS do projeto Supabase de produção |
| `TLA_BACKUP_SERVICE_ROLE_KEY` | Chave privilegiada Supabase. **Nunca** na aplicação web |
| `TLA_BACKUP_PASSPHRASE` | Palavra-passe forte, aleatória, com pelo menos 20 caracteres, guardada em gestor de palavras-passe e em segunda cópia offline |

O workflow [TLA Disaster Backup](https://github.com/toplinkagency/portal-backups/actions/workflows/tla-disaster-backup.yml) pode ser acionado manualmente por um responsável com permissões GitHub. Está também agendado para **todos os dias às 04:00 Europe/Lisbon**, e valida o próprio arquivo produzido.

**Falha segura:** quando faltam Secrets, o workflow publica um aviso de configuração e **não anuncia um backup concluído**. O painel considera válidos apenas arquivos de backup efetivamente publicados e não expirados.

**Atenção:** com snapshots diários, a janela planeada entre cópias é de 24 horas; falhas podem prolongá-la. Para inscrições críticas, considere cópias diárias, armazenamento externo com retenção superior e, quando aplicável, PITR. A política de retenção do GitHub Actions não substitui a cópia local.

## 2. Conteúdo do arquivo

Após execução e verificação:

- `database/roles.sql`, `database/schema.sql`, `database/data.sql`: exportação lógica **Supabase CLI**; inclui dados acessíveis ao CLI segundo a configuração e exclusões conhecidas de tabelas internas de vetores.
- `repository/source.tar`: código e ficheiros versionados da revisão exata.
- `repository/full-history.bundle`: histórico Git versionado; não inclui GitHub Settings, secrets, issues ou configurações externas da organização.
- `storage/buckets.json` e `storage/files/*`: metadados dos buckets e cópia byte a byte de cada objeto descarregado.
- `manifest.json`: versão, data UTC, hash Git, inventário, byte count e SHA-256 de cada componente.

O resultado é `TLA-Events-<data>.tla.enc` cifrado com **AES-256-GCM**, derivação scrypt e IV aleatório. O workflow publica também `.sha256` e um pequeno relatório não sensível `backup-report.json`. O GitHub Actions mantém o artefacto durante **quatro dias para novos backups privados**, sujeito às políticas do serviço. As cópias devem ser descarregadas semanalmente e guardadas, de preferência, em dois locais separados.

**Nunca exportados automaticamente:** API secrets, palavras-passe dos serviços externos, DNS, regras Cloudflare, contas de e-mail e dados não representados pelo dump SQL/Storage/checkout. Um restauro completo exige reconfigurá-los manualmente.

## 3. Validação semanal

No ADMIN, após autenticar como Super Administrador, abrir **Backup e recuperação**. O sistema mostra a data do último arquivo encontrado no GitHub, o tamanho do arquivo e um aviso após 30 horas. A estimativa MB/GB do painel é aproximada e inclui a base de dados, o Storage e uma margem para o código/histórico Git.

Para verificar a cópia local: descarregar o artefacto ZIP do GitHub, extrair `.tla.enc` e `.sha256`, selecioná-los no formulário e validar SHA-256. A interface regista apenas neste navegador a data da última validação. **Não pode afirmar nem verificar que o ficheiro foi guardado noutros computadores.**

A verificação de hash confirma que o arquivo corresponde ao checksum fornecido; não prova por si que o conteúdo cifrado pode ser extraído. Executar também a validação integral com Node 24, numa máquina de confiança:

```powershell
$env:TLA_BACKUP_PASSPHRASE = Read-Host "Chave de backup"
node tools/disaster-recovery/run.cjs verify "C:\Backups\TLA-Events-AAAA.tla.enc"
Remove-Item Env:\TLA_BACKUP_PASSPHRASE
```

O comando desencripta num diretório temporário, valida a integridade GCM, compara todos os ficheiros com o manifesto e apaga os dados temporários. O resultado `INTEGRITY_OK_NOT_RESTORE_TESTED` significa **verificação de integridade**, não simulação de restauro.

## 4. Recuperação numa emergência

**Nunca faça testes diretamente sobre o projeto de produção `zuhozwndujsnnxkrcopk`.**

1. Identificar o último backup íntegro e guardar uma cópia imutável. A operação começa pelo botão **Restaurar sistema · recuperação protegida** do ADMIN para consultar as instruções, mas não apaga ou escreve dados no servidor.
2. Criar um **novo projeto Supabase de recuperação** com custo conhecido e autorização do proprietário; preparar extensões e configuração conforme a [documentação oficial de migração Supabase](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
3. Num computador seguro, com Node.js 24 e `tar` instalados, desencriptar e extrair para uma pasta **nova**:

   ```powershell
   $env:TLA_BACKUP_PASSPHRASE = Read-Host "Chave de backup"
   node tools/disaster-recovery/run.cjs extract "C:\Backups\TLA-Events-AAAA.tla.enc" "C:\TLA-Recovery-Test"
   Remove-Item Env:\TLA_BACKUP_PASSPHRASE
   ```

4. Rever os dumps e a versão do PostgreSQL. Usar `psql` em **staging exclusivamente** para executar `roles.sql`, `schema.sql` e `data.sql`, como documentado pelo Supabase. Pode ser necessário ajustar permissões/roles e extensões. **Não carregar automaticamente SQL numa base ativa.** Exemplo oficial de referência:

   ```bash
   psql --single-transaction --set ON_ERROR_STOP=1 \
     --file database/roles.sql --file database/schema.sql \
     --command 'SET session_replication_role = replica' \
     --file database/data.sql --dbname "$STAGING_DB_URL"
   ```

5. Restituir objetos de Storage exclusivamente num **novo projeto de staging**. No diretório do código:

   ```bash
   export TLA_RESTORE_TARGET_REF="referencia-do-projeto-de-staging"
   export TLA_RESTORE_TARGET_URL="https://referencia-do-projeto-de-staging.supabase.co"
   export TLA_RESTORE_TARGET_SERVICE_KEY="<credencial-apenas-staging>"
   export TLA_RESTORE_APPROVAL="I_CONFIRM_STAGING_ONLY"
   node tools/disaster-recovery/restore-storage.cjs /caminho/TLA-Recovery-Test
   ```

   O script recusa o identificador do projeto de produção, confirma os hashes dos ficheiros e **não sobrescreve objetos existentes diferentes**. Guardar a credencial de staging apenas em variáveis de ambiente transitórias.
6. Reinstalar/reconfigurar as Edge Functions, Auth, URL de redirecionamento, Turnstile, GitHub Pages, DNS e segredos no staging. Restaurar o repositório Git, se necessário, a partir de `full-history.bundle` e `source.tar`.
7. Comparar contagens de eventos, rondas, vagas, inscrições, filas, utilizadores, auditoria e Storage com o manifesto; testar login Super Admin, todas as RLS, inscrições públicas, media e CI.
8. Só depois de aprovação explícita e plano de reversão, executar uma **comutação controlada** para o ambiente recuperado. Preservar cópia do sistema anterior.

## 5. Falhas, ataques e monitorização

As tabelas atuais `tla_registration_rate_limits` e `tla_login_rate_limit` registam contadores de proteção; `audit_logs` contém ações administrativas e de eventos. **Isto não constitui um arquivo independente e imutável de todos os ataques**. Para uma investigação séria deve existir exportação segura dos logs de Auth, Edge Functions, GitHub Actions e Cloudflare para um serviço separado, com retenção definida e alertas de abuso. Não guardar IPs completos ou tokens sem justificação e período de retenção.

O Supabase Security Advisor também sinalizou uma função pública `tla_v493_list_poses()` como `SECURITY DEFINER` acessível anonimamente, e a proteção contra passwords comprometidas desativada. Estes avisos exigem uma auditoria e correção específicas para não quebrar a leitura pública das poses.

## 6. Critérios para ativar em produção

- [ ] Configurar os quatro Secrets e verificar que nenhuma chave entra no HTML ou nos logs.
- [ ] Executar workflow manual real, confirmar `backup-report.json` e descarregar o arquivo.
- [ ] Validar `.sha256`, desencriptar e verificar todos os hashes localmente.
- [ ] Ensaio funcional opcional em **staging isolado**; não é condição para ativação do backup.
- [ ] Confirmar CI Node 24 sem falhas e ausência de alterações em dados de produção.
- [ ] Testar notificações de atraso diário e recuperação com internet/Supabase indisponível.
- [ ] Definir política operacional de retenção, cópias secundárias e RPO/RTO.

## Política de cópia externa

Guardar semanalmente o ZIP cifrado e o checksum numa pasta privada do Google Drive, com MFA na conta e a chave de encriptação guardada separadamente. Confirmar no Admin depois de guardar. A confirmação de cópia externa é centralizada no servidor e não verifica diretamente o Google Drive. A validação SHA-256 local continua específica do navegador. Artifacts antigos mantêm a expiração original; a limpeza controlada não deve apagar a última cópia utilizável. A recuperação real não exige que um ensaio tenha sido registado. A base ativa não é sobrescrita; recuperar para um projeto novo e comutar após validação. Os segredos e configurações externas continuam a exigir configuração manual.

## Comando de recuperação real (operador)

Num computador de confiança com Node 24, tar e psql, preparar um projeto Supabase **novo e vazio**, configurar as extensões requeridas e a CA de PostgreSQL para SSL verify-full. Definir, por via segura, `TLA_BACKUP_PASSPHRASE`, `TLA_RESTORE_TARGET_REF`, `TLA_RESTORE_TARGET_URL`, `TLA_RESTORE_TARGET_SERVICE_KEY`, `TLA_RESTORE_DB_URL` (ligação direta ou Session Pooler do projeto novo) e `TLA_RESTORE_APPROVAL=I_CONFIRM_STAGING_ONLY`. Executar:

```bash
node tools/disaster-recovery/restore.cjs /caminho/backup.tla.enc
```

O comando verifica o arquivo antes de restaurar, recusa a produção e bases não vazias, executa o SQL numa transação e restaura os objetos Storage, verificando hashes. Não exige um ensaio anterior. Em caso de erro no Storage, não executar novamente a fase SQL: extrair novamente o mesmo arquivo com `run.cjs extract` e retomar com `restore-storage.cjs`. Os dados temporários são removidos. Metadados geridos pelo fornecedor, propriedade de objetos, extensões, Auth, configuração de Edge Functions e secrets requerem validação/configuração manual. Não há comutação automática; confirmar RLS, login, ficheiros e funcionalidade no destino antes de mudar a configuração do portal. Não colocar a palavra-passe nem as credenciais na linha de comandos ou em logs. A operação real ainda não foi ensaiada end-to-end.

## Otimização dos artifacts

Novos backups privados: quatro dias. Backups anteriores mantêm a expiração original. Evidências de QA regulares: 2 dias em sucesso, 7 em falha; evidências nativas: 3 em sucesso, 7 em falha. O workflow `tla-artifact-retention.yml` faz a limpeza diária de artifacts legados de nomes conhecidos, com modo de pré-visualização manual. A limpeza pública é apenas QA e nunca elimina explicitamente backups históricos; a expiração nativa continua a aplicar-se. A manutenção privada protege duas cópias recentes e outras cópias críticas, só elimina redundâncias após upload válido e confirmação externa recente, com limite de duas eliminações por execução. Ver [política Free Tier](backup-vault/FREE-TIER.md). Não elimina deploys, logs, caches, histórico Git ou nomes desconhecidos. A retenção dos logs da conta/repositório pode ser configurada pelo proprietário nas definições do GitHub. Não confundir o total de artifacts com faturação.

## Cobertura dinâmica

O workflow oficial captura o catálogo de tabelas aplicacionais antes e após os dumps e verifica cada tabela na estrutura e nos blocos COPY. O relatório V2 guarda contagens por módulo, incluindo outras tabelas aplicacionais detetadas. Relatórios antigos ou preflight sem inventário apresentam cobertura dinâmica não verificada. Não implica snapshot atómico entre PostgreSQL e Storage nem validação funcional do restauro. Os schemas geridos e as dependências externas requerem verificações próprias.

## Recovery Kit independente

A partir da V5.8.0, o pacote gerado no build do portal contém apenas uma lista fixa de scripts de recuperação e documentação, com manifesto SHA-256. Consulte [guia offline](backup-vault/recovery-kit.md). A checklist no Admin é uma declaração manual, não executa restauro nem comprova a conclusão técnica. Preserve o kit offline antes de uma emergência.
