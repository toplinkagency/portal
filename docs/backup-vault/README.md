# TLA Private Vault — operação V5.7.17 (candidato)

**Estado: primeiro backup privado verificado em 17/12/2026; transição ainda pendente.** Não desativar os backups públicos nem eliminar cópias existentes antes de validar o cofre. O portal público e os backups diários V5.7.14 continuam ativos. O destino previsto é `toplinkagency/portal-backups`, privado, separado de Pages. O piloto não é um ensaio funcional de restauro.

## 1. Proprietário: criar o cofre
Criar um repositório novo (não um fork) chamado `portal-backups` na conta `toplinkagency`, com visibilidade **Private**, README inicial, branch main. Autorizar a integração GitHub usada na gestão do portal a aceder a esse repositório. Não ativar Pages no cofre. Confirmar MFA/passkey, recovery codes offline e acesso de colaboradores mínimo. Não enviar credenciais por chat.

Política aprovada: GitHub Free, orçamento adicional $0, retenção de quatro dias para novos backups, projeção atual ~343 MB para quatro cópias. A referência de 500 MB é partilhada pela conta. O cofre usa meta de 350 MB e guarda de upload de 450 MB; consultar [FREE-TIER.md](FREE-TIER.md). O agendamento está ativo; numa instalação nova exige `TLA_VAULT_ENABLED=true`.

## 2. Instalar o piloto
Copiar `tla-private-backup.yml` para `.github/workflows/tla-disaster-backup.yml` no **repositório privado**, não no portal público. Rever SHA das Actions e do código de backup; o código executado com segredos fica fixado ao commit V5.7.14 conhecido, a cópia do código atual é obtida separadamente sem executar conteúdo da branch pública. Em cada atualização do próprio motor de backup, rever e atualizar o SHA fixado no cofre.

Configurar no cofre os quatro segredos, com valores obtidos diretamente do gestor de credenciais ou Supabase: `TLA_BACKUP_DB_URL`, `TLA_BACKUP_SUPABASE_URL`, `TLA_BACKUP_SERVICE_ROLE_KEY`, `TLA_BACKUP_PASSPHRASE`. Preferir segredo de encriptação novo, aleatório, de alta entropia (32+ caracteres), guardado em gestor de palavras-passe e cópia de emergência independente. Preservar a chave antiga para as cópias antigas. Se o plano suportar environments privados e branch protection, restringir a execução e os segredos a main; caso contrário restringir colaboradores/escrita, usar os guards e confirmar as limitações do plano. As proteções do YAML não substituem configurações de acesso.

Executar uma vez manualmente após confirmar custo. Verificar: repositório realmente privado, execução main, ZIP disponível, artifact ID, digest ZIP, SHA-256 interno, relatório V2, cobertura dos módulos e expiração de quatro dias para novas cópias. Descarregar e guardar uma cópia externa. Não é necessário restaurar os dados para executar o piloto.

## 3. Monitorização e confirmação centralizada
Criar token fine-grained apenas com Metadata (read) e Actions (read) para o cofre; guardar no Supabase Edge Secret `TLA_BACKUP_VAULT_READ_TOKEN`, nunca no frontend ou repositório. O endpoint existente `tla-github-capacity` reutiliza autenticação de sessão ativa e Super Admin. As respostas distinguem não configurado, acesso indisponível, destino não privado, ausência de artifact recente, atraso e falha da última tentativa. Apenas fornece metadados e links GitHub, sem credenciais ou URLs de download assinadas.

Converter `external-confirmation.sql` numa migração criada pela CLI, ensaiar num Postgres isolado, rever ACL/RLS e aplicar após backup comprovado. A confirmação centralizada guarda o identificador do artifact privado, execução, criação, expiração, digest ZIP (quando disponível), utilizador e momento registado pelo servidor. O cliente nunca escreve diretamente. A mesma cópia não renova a data de confirmação. Trata-se de declaração manual, não prova de que Google Drive recebeu o ficheiro.

Publicar Edge Function apenas após a migração e validação de autorização (anon, Admin, sessão expirada/revogada e Super Admin). O painel privado fica separado do público durante o piloto. O lembrete local V5.7.14 permanece até comutação.

## 4. Comutação final (não efetuada)
- Confirmar 2 cópias privadas válidas e uma cópia externa; confirmar agenda/retention e orçamento.
- Ativar `TLA_VAULT_ENABLED=true` no cofre. Confirmar execução agendada; se falhar, manter o mecanismo público.
- Mover todos os backups pré-migração para o cofre (manual, no projeto original antes da migração), e substituir evidência dos antigos workflows por referência à execução privada. Validar o gate de Notas e toda a monitorização.
- Alterar o Admin e notificações para usar o cofre como fonte oficial, sem fallback silencioso em caso de falha.
- Desativar backup público e os workflows legados privilegiados; retirar segredos de backup do repositório público apenas depois de confirmar que nenhuma operação legítima depende deles. Guardar os antigos backups úteis cifrados externamente; deixar expirar ou eliminar de forma controlada após validação. Nunca eliminar a última cópia utilizável. A expiração nativa do GitHub continua independente do script de limpeza.
- Rever credenciais de produção separadamente, rotacionar com plano de impacto, especialmente chaves Supabase legadas. Auditar histórico, logs e artifacts públicos com scanner de segredos configurado para redigir valores. Uma ausência de segredo na última revisão não prova ausência no histórico. Não remover histórico Git ou mudar visibilidade sem plano específico.
- Não exigir ensaio de restauro como gate; a recuperação funcional continua não comprovada. A capacidade de recuperação real permanece disponível.

## 5. Segurança adicional
O workflow público oficial fica restrito a main e as Actions do backup/limpeza fixadas por SHA, com segredos limitados às etapas necessárias. Isto não revoga segredos disponíveis a outros workflows legados. Após a comutação, a limpeza pública é apenas QA; os backups históricos conservam a expiração nativa. A manutenção privada exige upload válido e confirmação externa recente, preserva redundância e limita a eliminação a duas cópias redundantes por execução. Proteção real contra comprometimento da conta exige cópia externa independente e chave guardada separadamente.

## Evidência do piloto (17/12/2026)
O workflow privado #4 terminou com êxito; 87/87 tabelas aplicacionais, 20 objetos Storage e SHA-256 verificados. O artifact ZIP tem 85.640.030 bytes, retenção 14 dias. A contagem Storage é relativa ao snapshot; o relatório não prova que cada objeto histórico ainda exista. Nenhum ensaio de restauro foi realizado.

A V5.7.15 adiciona uma validação SQL em PostgreSQL descartável no CI, sem ligação ao Supabase de produção. A verificação testa RLS, ACL, inserção idempotente e rejeição de UPDATE/DELETE e de referências a artifacts públicos. As condições operacionais do painel exigem duas cópias recentes distintas, uma execução agendada com artifact válido e uma confirmação externa recente. Não substituem a confirmação de faturação nem acionam a comutação automaticamente.

## Integração 17/12/2026
Migração `20261217093215_tla_v5715_backup_external_copies.sql` aplicada após aprovação dos testes PostgreSQL descartáveis. ACL de produção verificada: RLS ativa, anon/authenticated sem acesso, service_role apenas SELECT e INSERT. Edge Function `tla-github-capacity` versão 5 publicada com o mecanismo existente de autenticação interna (JWT de utilizador, sessão ativa e Super Admin; cron restrito a refresh). Os quatro ficheiros publicados correspondem ao código da branch. O proprietário confirmou a configuração do token de leitura e da variável TLA_VAULT_ENABLED; falta verificar a consulta privada com uma sessão real e o primeiro backup agendado. A publicação do painel de transição não desativa backups públicos nem configurações legadas. Não constitui comutação definitiva.

## Política atual aprovada (17/12/2026)
A fase Free Tier da V5.7.17 substitui a retenção de 14 dias descrita na evidência histórica. O piloto de esquema privado #2 passou e a política de capacidade privada foi instalada. A publicação final e a revogação das credenciais públicas exigem o novo backup padrão bem-sucedido e CI aprovado; consultar [final-cutover-v5717.md](final-cutover-v5717.md).
