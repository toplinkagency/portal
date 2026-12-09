# Publicação de TLA Events

Cada alteração de versão requer uma entrada funcional em `docs/changelog.json`, com alterações classificadas e referências verificáveis. A fonte contém apenas informação adequada a um repositório público. A área administrativa é reservada ao Super Admin e o ficheiro fica fora dos artefactos do GitHub Pages.

Execute `node tools/validate-changelog.cjs` e os workflows de build, regressão, PostgreSQL e Browser Layout QA antes de integrar. Registe datas de publicação apenas quando o deployment do SHA correspondente tiver terminado com sucesso. Uma data de integração permanece identificada como tal.

Ao alterar autorização administrativa valide o acesso com as credenciais do chamador no servidor, incluindo RPC, Edge Functions e Storage. Teste revogação e expiração com sessões independentes num ambiente isolado.
