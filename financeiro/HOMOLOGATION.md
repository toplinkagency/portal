# Financeiro RC.2 — homologação local descartável
Este ambiente usa a UI do Financeiro, PostgreSQL, GoTrue, PostgREST e Edge Runtime reais em uma pilha Supabase local. A página de login é uma página de teste, não o Admin Events completo. Não publica no GitHub Pages nem usa o projeto hospedado. Somente dados fictícios.
## Pré-requisitos
Windows com WSL2 (Ubuntu), Docker em execução, Node.js 24, Python 3, cliente psql, Supabase CLI 2.81.1. Portas locais 54321/54322 e 8765 livres. Não execute no diretório de uma pilha existente.
## Execução
Na raiz do repositório, com a branch dev/financeiro-1.0-alpha.1 selecionada:
```bash
bash financeiro/integration/supabase-auth-test.sh --preview
```
Abra http://127.0.0.1:8765/events/admin.html. Conta fictícia Super Admin: super@example.invalid. Conta fictícia organizador: organizer@example.invalid. Senha de ambas: Only-local-fixture-passphrase-2026! (exclusivamente para este ambiente descartável).
A conta Super Admin deve entrar, a conta organizador deve ser rejeitada. Teste cadastro, pagamentos, lista WhatsApp, planejamento, eventos, relatórios e exportação. Não copie para WhatsApp real nem coloque dados reais.
O comando Ctrl+C encerra o servidor e executa limpeza da pilha local criada no diretório temporário. Os dados fictícios não são persistidos entre execuções. A configuração de origem CORS é alterada apenas na cópia temporária da Edge Function; a produção continua fixa.
## Limitações e gate
O build local é testado quanto à lista de arquivos e rejeição de URLs/chaves impróprias. A execução interativa completa depende do computador local; o pipeline automatizado testa o backend e a UI separadamente. Não substitui a homologação do Admin Events completo, o teste nativo em celulares, a validação de privacidade de produção nem a aprovação de publicação.

## Teste automatizado ponta a ponta
O job homologation-e2e executa a mesma preparação local com --acceptance, sem servidor público. Playwright usa Chromium e o SDK Supabase genuíno (empacotado localmente com a versão fixada); nenhuma resposta de Auth/REST/Edge é simulada. O teste utiliza apenas localhost, contas e valores fictícios. Consulte o resultado do job no commit exato antes de considerar a homologação aprovada.

O cenário de pagamento parcial mantém o estado prioritário Em atraso enquanto houver saldo vencido, e confirma o saldo restante e o histórico separadamente.
