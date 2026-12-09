# Publicação de TLA Events

Cada alteração de versão requer uma entrada funcional em `docs/changelog.json`, com alterações classificadas e referências verificáveis. A fonte contém apenas informação adequada a um repositório público e fica fora dos artefactos do GitHub Pages. O histórico técnico é reservado ao Super Admin. Para novidades que afetem organizadores, escreva um `organizerSummary` curto, sem links, dados pessoais ou pormenores de infraestrutura. O servidor só envia aos organizadores os resumos selecionados, a versão e a data de publicação confirmada.

Execute `node tools/validate-changelog.cjs` e os workflows de build, regressão, PostgreSQL e Browser Layout QA antes de integrar. Registe datas de publicação apenas quando o deployment do SHA correspondente tiver terminado com sucesso. Uma data de integração permanece identificada como tal.

Ao alterar autorização administrativa valide o acesso com as credenciais do chamador no servidor, incluindo RPC, Edge Functions e Storage. Teste revogação e expiração com sessões independentes num ambiente isolado.
