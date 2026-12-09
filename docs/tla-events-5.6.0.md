# TLA Events 5.6.0

## Utilização

Em **Definições de conta → Segurança e sessões**, Admin e Super Admin podem consultar os dispositivos, terminar outra sessão e terminar todas as outras. Na gestão de administradores, o Super Admin também pode consultar e revogar as sessões de um organizador. O navegador e o sistema são estimativas. Perfis diferentes podem aparecer como dispositivos distintos. Separadores que partilham a mesma sessão aparecem uma vez.

O histórico de segurança apresenta os últimos 30 dias. Um pedido recusado, uma expiração ou uma revogação têm mensagens próprias. O histórico de versões está no fim de **Sistema e infraestrutura**, exclusivamente no painel Super Admin.

## Diagnóstico e decisão

Na V5.5.0, o botão de saída e o tratamento de falha na consulta do administrador chamavam `auth.signOut()` sem indicar o âmbito. Esse método termina por defeito as sessões da conta. O login de organizador cria uma sessão própria por pedido. Os registos da auditoria não permitem associar cada relato de desconexão a uma chamada específica.

A V5.6.0 usa a saída local e mantém as credenciais durante falhas temporárias de verificação. A persistência e a renovação continuam a cargo do Supabase Auth. Cada pedido administrativo é autorizado com a identidade e a sessão do chamador. A autorização no portal pode terminar antes da validade do token Auth.

## Migração e funcionamento

- A migração `20261208235229_admin_session_policy.sql` associa o identificador da sessão Auth ao início original. A última atividade inicial é esse mesmo instante. A migração conserva os registos de autenticação e os prazos decorridos.
- Uma sessão termina ao atingir 168 horas desde a atividade registada ou 720 horas desde o login original. O servidor usa o seu relógio. A atividade é amostrada em intervalos de cinco minutos. Renovar um token, regressar a um separador ou deixar o painel aberto apenas verifica a sessão. O navegador informa interações de teclado e ponteiro. Isso não constitui prova de presença física.
- O hook PostgREST protege as chamadas autenticadas à API de dados. A consulta de estado permite o primeiro acesso de contas com troca de palavra-passe pendente. Uma política restritiva protege os dois buckets administrativos. As funções de alteração de palavra-passe, criação e administração de contas e capacidade GitHub consultam a autorização da sessão. O coletor agendado conserva a sua autenticação própria.
- O esquema privado `tla_security` mantém dispositivos, revogações por conta, provas, tentativas e histórico. A tarefa diária `tla-security-retention` remove dados expirados em lotes. A consulta aplica sempre a janela móvel de 30 dias. Uma alteração de palavra-passe ou de estado da conta invalida as sessões anteriores. A reativação requer um novo login.
- A Edge Function `tla-security` verifica a palavra-passe com um cliente Auth temporário, termina apenas essa sessão temporária e emite uma prova de utilização única válida por cinco minutos. O servidor vincula a prova à sessão, ação e recurso. Na atribuição de permissões a associação inclui evento, organizador e sentido da alteração. A eliminação definitiva mantém a confirmação «SIM». O restauro de backups existente é um procedimento externo ao painel.
- A aplicação limita a cinco pedidos de confirmação por conta em 15 minutos. Cada separador visível verifica o estado a cada minuto e ao regressar ao painel. Uma interação pode atualizar a atividade a cada cinco minutos.

## Histórico oficial de versões

| Funcionalidade | Implementação |
|---|---|
| Versões principais | Cinco gerações, de V1 a V5. Os nomes de geração sintetizam o histórico. |
| Submenus | Cada atualização abre de forma independente. |
| Exclusividade | O servidor valida o papel e o estado do Super Admin. |
| Estado inicial | A secção e os submenus iniciam recolhidos. A pesquisa só recebe foco por ação do utilizador. |
| Versão publicada | A função lê o manifesto servido pelo Pages e o histórico do mesmo commit. |
| Datas | Usa a conclusão do deployment quando confirmada. A interface identifica separadamente datas de integração. |
| Tipos de alteração | Funcionalidade, melhoria, correção, segurança, design, infraestrutura e remoção. |
| Retrospetiva | 51 atualizações e 53 alterações, incluindo esta entrega. |
| Atualização por release | Build e Quality Gate validam o histórico e a presença da versão do manifesto. |
| Referências | PRs, commits e publicações confirmadas ligam ao repositório oficial. |
| Pesquisa | Versão, título, funcionalidade e referência, com correspondência independente de acentos. |
| Contadores | Calculados a partir dos registos de cada atualização e geração. |

`docs/changelog.json` e o respetivo esquema ficam no repositório. A fonte contém apenas informação pública. O build exclui esse ficheiro do Pages e o painel obtém o conteúdo através da Edge Function autenticada. O backend reutiliza o resultado durante um minuto. O repositório regista 28 datas de deployment anteriores a esta versão. A data da própria V5.6.0 é determinada após publicação. O PR #15 encerrou sem integração e o PR #36 não integra a lista de releases publicadas. Uma data antiga em falta permanece por confirmar.

## Verificação e evidências

O PR #57 contém o inventário de ficheiros. As alterações incluem as páginas administrativas, os módulos de sessões, histórico e requisitos, os fluxos de permissões e eliminação, quatro funções administrativas existentes, a nova função de segurança, a migração, o esquema do histórico e as verificações de release.

- **Unitários e build** — executar `node tools/validate-changelog.cjs` e as suítes do Quality Gate. As regressões verificam também os estados de requisito para participante e fila. O cartão desaparece quando não há requisito aplicável.
- **PostgreSQL 17** — o workflow de concorrência verifica migração legada, limites de tempo, revogação, prova de uso único, alteração de conta, retenção e permissões.
- **Auth integrado** — o mesmo workflow cria um Supabase descartável. Cinco contextos Chromium iniciam sessão na mesma conta, um separador adicional partilha a sessão e a segunda conta usa o papel Super Admin. A suíte renova tokens, reabre um perfil persistente, confirma a palavra-passe através da Edge Function, revoga uma sessão e confirma a continuidade das restantes.
- **Navegadores e imagens** — `tests/session-layout.cjs` exerce os componentes em Chromium, Firefox e WebKit, entre 320 e 1920 px. O artefacto `tla-v49-browser-screenshots` contém as imagens `v56-*` de ambos os painéis. O artefacto `tla-session-layout` contém as capturas da integração Auth. A suíte de eliminação testa palavra-passe incorreta e correta e conserva a recuperação de falhas de Storage.
- **Limites** — os ensaios móveis usam emulação. O reinício do perfil persistente abrange o processo do navegador. Equipamentos físicos, reinício do sistema operativo e suspensão real requerem validação em equipamento. O plano utiliza Auth, PostgreSQL, Cron e Edge existentes sem contratar outro serviço. Tráfego e armazenamento reais dependem da utilização.

## Publicação e recuperação

A confirmação de backup anterior consta da [execução de 8 de dezembro](https://github.com/toplinkagency/portal/actions/runs/47716234035). A execução exportou a base de dados e o Storage, cifrou a cópia e verificou o artefacto. A fonte anterior corresponde ao [commit da V5.5.0](https://github.com/toplinkagency/portal/commit/75a92bcd0836b6a112834e2e200cfdcdd192a068).

1. Validar o PR, a presença das dependências, o esquema anterior, a configuração do hook e a contagem agregada de sessões elegíveis. Uma configuração de hook preexistente e diferente interrompe a migração para preservar o seu comportamento.
2. Coordenar Pages, migração e Edge. Nas abas antigas a atualização do portal disponibiliza a confirmação adicional. Se faltar uma prova, a operação protegida deve falhar antes de alterar dados.
3. Confirmar o SHA servido pelo Pages, os estados das funções, a instalação do hook, os buckets protegidos, a tarefa de retenção e o início original das sessões migradas. Evitar alterar sessões reais para simular passagem do tempo.
4. Se houver uma regressão visual, reverter apenas os componentes afetados em nova revisão, mantendo o logout local, as provas e o controlo no servidor. Se uma função falhar, republicar o último pacote compatível com a política e repetir a validação. Uma indisponibilidade de verificação deve interromper operações críticas.
5. Se a migração falhar antes do commit, o PostgreSQL desfaz a transação. Após ativação, conservar `tla_security`, os cortes de acesso e a auditoria. Corrigir ou repor a versão da função afetada que ainda respeite esses registos. Ensaiar uma recuperação completa da cópia num ambiente separado. Repor uma base anterior em produção requer reconciliar as alterações posteriores, incluindo revogações e mudanças de palavra-passe.
