# TLA Financeiro 1.0.0-alpha.1 — Fase A, entrega inicial
Esta pasta não faz parte do build publicado. A aplicação demo é independente e não acessa Supabase nem armazena dados no navegador. Utilize somente dados fictícios.
## Executar
Na raiz do repositório: python -m http.server 8000
Abrir http://localhost:8000/financeiro/dev/
Testes: node --test financeiro/dev/catalog.test.mjs
## Integração pendente
Events 5.7.6 usa Supabase Auth e tla_admin_login_state_v2, tla_session_allowed(false) e public.admin_users. O SQL em integration é proposta não aplicada, com schema privado fechado; não é uma migração pronta para publicação. Criar gateway transacional autorizado, com auditoria e versão esperada por alteração; verificar sessões e papel em cada operação. Reutilizar cliente e sessão existentes; ligar menu somente após autorização; validar retorno de login seguro. O build tools/build-events.cjs apaga .site e publica exclusivamente Events; integrar Financeiro com allowlist, sem demo, sem SQL e sem dados privados. Não ativar em produção sem autorização.
## Limitações
CRUD demonstração em memória, referências de beneficiários, sem lançamentos históricos reais, sem persistência, sem gateway, sem configuração de taxas/prazos na interface. Fase A ainda não concluída. Nomes de pessoas reais devem ser inseridos privadamente, nunca em seeds públicos. Testes SQL, navegador e regressão pendentes. Não alterar versão/changelog Events neste protótipo independente.
