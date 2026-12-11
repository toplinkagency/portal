# V1.1.0 — rollback e proteção de dados

1. Antes de migrar, confirmar o SHA do PR e os quatro jobs isolados. Exigir o workflow V1.1 preflight bem-sucedido e o artefacto .tla.enc/.sha256. Manter a versão 1.0.1 servida até validar o backend.
2. A migração é aditiva, exceto a substituição controlada da constraint de avaliação e das funções existentes. Ela roda numa única transação. Erro implica rollback transacional; não executar novamente sem verificar o histórico de migrações.
3. Após aplicar, comparar contagens e hashes agregados dos registros existentes, relacionamentos primários e grants; não imprimir dados pessoais. Verificar que todas as funções Finance continuam inacessíveis a anon, e que o Events não mudou.
4. Em caso de erro no frontend, republicar o SHA anterior de Pages (1.0.1); não remover as novas tabelas nem os dados de recebimento. O backend aceita os contratos legados e prova antiga de pagamento. Operações novas permanecem armazenadas e auditadas.
5. Se o rollback precisar restaurar segurança anterior (prova obrigatória para pagamento), repor apenas o wrapper da função com os grants anteriores, em migração auditada. Não repor a constraint antiga de avaliação se houver avaliações sem motivo. Não apagar associações nem restaurar toda a base sobre pagamentos novos.
6. Recuperação integral somente em ambiente isolado, com reconciliação dos movimentos posteriores ao backup antes de promover qualquer restauro.
