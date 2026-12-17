# Recovery Kit TLA — procedimento independente

O kit não inclui backups, chaves, credenciais, tokens ou dados de produção. Guarde separadamente o ZIP privado, o arquivo cifrado e o checksum, e a chave de encriptação correspondente. Mantenha acesso aos mecanismos oficiais de recuperação de conta GitHub e Supabase. Não existe bypass.

## Ferramentas

Node.js 24, tar e psql compatível com PostgreSQL 17, Git, certificado CA de destino e acesso autorizado a um projeto Supabase novo e vazio. O ambiente de recuperação pode exigir recursos adicionais; confirme custo e autorização antes de criar.

## Sequência de emergência

1. Preserve evidências. Identifique perda, corrupção, migração, ataque, indisponibilidade ou perda de acesso. Não destrua a origem.
2. Escolha uma cópia anterior ao incidente. Verifique a data, cobertura e checksum no relatório privado; não confunda digest ZIP com checksum do arquivo cifrado.
3. Extraia o kit para uma pasta nova. Verifique o seu manifesto com `node tools/disaster-recovery/verify-kit.cjs`. Compare a proveniência com a revisão Git conhecida; um manifesto sozinho não prova autenticidade.
4. Num computador seguro, confirme o SHA-256 do arquivo e use `node tools/disaster-recovery/run.cjs verify /caminho/backup.tla.enc`. Disponibilize a chave apenas no ambiente local do processo; nunca em argumentos, mensagens ou logs.
5. Siga `docs/tla-disaster-recovery.md` para preparar um projeto novo e vazio, validar a identidade de destino e usar `restore.cjs`. A produção está proibida. Em falha parcial de Storage, siga as instruções de retoma sem repetir SQL.
6. Reconstituir Git a partir de `full-history.bundle` e `source.tar`; verificar SHA e revisão antes de executar qualquer código. Configurar Auth, RLS, Edge Functions, secrets, Cloudflare/Turnstile, Pages, DNS e integrações externas manualmente.
7. Validar dados, ficheiros, inscrições, filas, Financeiro, Notas, contas administrativas, permissões e regressões. Só com autorização explícita comutar para o destino; manter plano de reversão.
8. Registar o incidente, resultados, ações pendentes e nova cópia. O kit não garante recuperação e não significa que houve ensaio funcional.

Se GitHub Pages estiver indisponível, usar o kit guardado offline, a cópia externa e as páginas oficiais do GitHub e Supabase. Se houver comprometimento, conter o incidente e efetuar rotação de credenciais com plano de impacto separado.
