# TLA Events V4.20 — Ciclo de vida e estabilidade do CI

## Operações
- **Validar e arquivar** (Super Admin): apenas eventos concluídos sem inscrições pendentes. Guarda métricas agregadas em `tla_event_metric_snapshots`, chama o arquivo auditado, remove referência ao banner, cria tarefa de limpeza, elimina todos os ficheiros da pasta de banners via Storage API e verifica a remoção no servidor.
- **Eliminar definitivamente** (Super Admin): disponível em eventos de qualquer estado, inclusive testes com inscrições. Exige identificador exato e confirmação final. A RPC apaga notificações, fila de espera, inscrições, histórico do evento e o próprio evento numa transação. Chaves estrangeiras eliminam rondas, vagas e permissões. A snapshot é apagada por `ON DELETE CASCADE`, logo o evento não entra em métricas futuras. Fica um registo de auditoria mínimo, sem nomes de participantes.
- **Limpezas pendentes**: se o Storage não responder, o estado de base de dados **não é revertido nem ocultado**. O Super Admin pode usar «Retomar limpeza» na área Arquivo; o sistema confirma que não restam objetos antes de concluir. Não apagar `storage.objects` por SQL.
- **Recuperar arquivo**: exige conclusão da limpeza; o banner apagado não pode ser recuperado automaticamente. A snapshot sai do conjunto de métricas arquivadas quando um evento é recuperado.

## Dados e espaço
A captura de métricas é agregada e não inclui nome/ID Poppo. O arquivo mantém inscrições e auditoria originais enquanto a opção de recuperação existir: remover participantes no momento do arquivo destruiria a recuperação e os detalhes da auditoria. Armazenamento de ficheiros é reclamado pelo Storage; a base relacional pode reutilizar espaço após VACUUM, sem diminuir imediatamente os bytes alocados. Backup encrypted prévio, cache CDN e WAL podem conservar cópias temporárias: eliminação 100% não se aplica automaticamente a históricos externos.

## Emails GitHub
Causa verificada: PRs com diversas revisões disparam até cinco workflows independentes por commit. Exemplos de falhas de 07/12/2026:
- Build #137 e Quality Gate #204 falharam na verificação V4.18 Android `!important`; CI estava a testar uma revisão intermédia.
- Browser #170 falhou ao voltar a selecionar a taxa de inscrição «Desativada»; foi corrigido na V4.19 antes do merge.
- Em versões anteriores, testes com asserções de texto de «Excluir evento» ficaram desatualizados face a alterações intencionais; a V4.20 mantém contratos atualizados.

Os workflows V4.20 incluem limites de execução concorrente por PR, cancelando apenas revisões **anteriores da mesma PR**. O deploy de `main` continua independente e não é cancelado. Os workflows mantêm falhas reais visíveis; não aplicamos `continue-on-error` para silenciar regressões. Alterações apenas de documentação não acionam browser/regressão. Para evitar emails de falhas reais, as opções pessoais de notificações GitHub têm de ser configuradas pelo próprio utilizador.

## Segurança / QA
- `auth.uid()`, função de verificação Super Admin ativo, password reset concluída, RLS de tabelas internas, `SECURITY DEFINER` + `SET search_path=''`, EXECUTE somente `authenticated` e validação no corpo.
- Nunca enviar chave `service_role` para GitHub Pages ou browser.
- Não houve eliminação automática de eventos existentes durante a implantação do código ou das migrações.
