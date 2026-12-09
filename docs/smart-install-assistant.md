# Smart Install Assistant · revisão 5.7.0

**Estado de publicação** — Em revisão. As ilustrações identificadas como tal não satisfazem o critério de capturas nativas. A versão publicada em separado para «Último acesso» é a 5.6.4.

## Arquitetura e identidade

Na 5.6.4, Events guardava o pedido de instalação e disponibilizava ajuda textual específica para iOS. O Admin usava outro controlador com uma mensagem por plataforma. Ambos já tinham manifesto independente e atualização por identidade de compilação. O repositório não regista qualquer Service Worker. Não foi acrescentado um.

O novo controlador `events/tla-install-assistant.js` é o único proprietário de `beforeinstallprompt` e `appinstalled`. Dá prioridade ao pedido real depois do clique em Instalar. Recusar permite seguir o guia. Aceitar o diálogo ou concluir o tutorial não prova instalação. A ação principal desaparece após confirmação do browser ou em modo autónomo. O ícone de ajuda abre diretamente as instruções.

| Aplicação | Identificador | Arranque / âmbito | Idioma |
| --- | --- | --- | --- |
| TLA Events | /portal/events/ | ./ / ./ | pt-BR |
| TLA Admin | /portal/events/admin.html | ./admin.html / ./admin.html | pt-PT |

Os nomes, ícones, cores, manifestos, favicon e ícones Apple existentes mantêm-se. O âmbito relativo do Admin continua restrito ao painel. A instalação não transfere sessões entre ambientes nem altera os prazos de 7/30 dias. Quando o sistema isola o armazenamento da aplicação, o painel apresenta o início de sessão normal. As operações de inscrição e administração continuam a necessitar de ligação.

## Cobertura

Existem 32 combinações explícitas de sistema e navegador e 17 percursos de instruções reutilizáveis. A opção Outro também está disponível em cada sistema. Existem versões PT-BR e PT-PT para todos os passos. A deteção usa o pedido nativo, o modo de apresentação, dados de plataforma disponíveis e identificação do browser como recomendação. Um browser interno indistinguível do externo pode ser escolhido manualmente.

| Sistema | Percursos disponíveis |
| --- | --- |
| Windows | Chrome, Edge, Firefox, Brave e alternativa para Opera |
| Android | Chrome, Samsung Internet, Firefox, Edge, Brave, Opera e navegador interno |
| iPhone e iPad | Safari, Chrome, Edge, Firefox e navegador interno |
| macOS | Safari, Chrome, Edge e alternativa para Firefox |
| Linux | Chrome, Edge e alternativa para Firefox |
| ChromeOS | Chrome |
| Outro | Navegador interno e guia genérico |

As variantes de Edge e Brave móveis apresentam alternativas condicionadas às opções que o dispositivo oferece. Firefox em Windows documenta a diferença entre a distribuição Mozilla e a Microsoft Store. Um favorito ou um atalho que abre uma aba é identificado como tal. Os textos em português são próprios e as fontes de cada percurso estão em `events/tla-install-guides.js`. A revisão documental foi efetuada em 9 de dezembro de 2026.

## Evidência e testes

O workflow Browser Layout QA executa o guia em duas línguas e 12 larguras de 320 a 2560 píxeis. Verifica orientação, zoom do conteúdo, foco no fecho, seleção de browser, avanço/recuo, dados de rede indisponíveis e eventos de instalação simulados. A prova de instalação em Chromium continua a abrir separadamente a aplicação pública e o painel num perfil descartável. Uma viewport iPhone ou Android não comprova instalação nesses sistemas.

As demonstrações do componente são guardadas no artefacto **smart-install-demonstrations**, incluindo a janela de instruções anterior e a nova. Windows usa os canais instalados de Chrome e Edge. Os perfis móveis e o perfil macOS WebKit são emulados. A confirmação de acessibilidade física, incluindo VoiceOver e TalkBack, permanece distinta dos testes de semântica, teclado, foco e movimento reduzido.

O workflow separado **TLA native installation evidence** tenta fotografar apenas os controlos reais encontrados em Windows, no emulador Android e no simulador iOS. O perfil é limpo. Windows usa a autenticação local do Admin. O simulador iOS abre a página pública de autenticação do Admin em HTTPS. Em Android 16 são testados separadamente o endereço de início de sessão e o portal público publicado. Na variante pública, só se guarda o ícone visível no lançador. Não inicia sessão, não preenche dados, não contacta contas de utilizadores e não altera dados do portal. Um registo incompleto indica onde o percurso parou. As imagens dos menus nativos exigem inspeção visual antes de entrarem no guia. O ficheiro de cada artefacto inclui a plataforma efetivamente utilizada. As capturas do componente e os pictogramas nunca são classificados como fotografias do sistema.

### Evidência visual para a revisão

Em Windows 10.0.26100, o Chrome 158.0.8127.89 e o Edge 158.0.4370.45 forneceram onze capturas já inspecionadas e integradas. Quatro capturas adicionais foram verificadas no Chrome 124.0.6367.219 em Android 15 emulado. Duas capturas do Safari no simulador iPhone 16 Pro documentam o botão Partilhar e a opção Adicionar ao ecrã principal. Essas capturas estão em inglês. O perfil é descartável e mostra o início de sessão sem dados pessoais. No portal público o nome a confirmar será TLA Events. A primeira tentativa de fotografar a confirmação do Edge foi rejeitada porque uma janela de tradução tapava o nome do portal.

Em 9 de dezembro foram revistas cinco imagens do portal público em telemóveis físicos. No iPhone, quatro recortes mostram Ver Mais, Adicionar à Tela de Início, a confirmação e o ícone no ecrã principal. A folha de partilha está em português do Brasil. O botão Partilhar do Safari continua documentado no simulador. No Android, a captura física mostra o ícone no lançador. Não foi registado o modelo nem a versão dos telemóveis. As imagens dos ícones demonstram o atalho no ecrã inicial, sem comprovar abertura em modo autónomo nesses aparelhos.

| Sistema e browser | Evidência integrada | Cobertura |
| --- | --- | --- |
| Windows · Chrome | Menu inicial, partilha, instalação, janela Seguinte, confirmação e ícone na página de aplicações | Percurso concluído no Windows de teste |
| Windows · Edge | Botão do menu, Mais ferramentas, comando de instalação, confirmação e entrada instalada em edge://apps | Percurso concluído no Windows de teste |
| Android · Chrome | Menu, ação de adicionar e confirmação no emulador, ícone TLA Events no lançador físico | Todos os passos prioritários |
| iPhone · Safari | Botão Partilhar no simulador, ações de partilha, confirmação e ícone TLA Events no iPhone físico | Todos os passos prioritários |

[Capturas antes e depois em desktop, Android, iOS e macOS](https://github.com/toplinkagency/portal/actions/runs/48345875305/artifacts/16304014898). O artefacto contém capturas do componente. O comparativo anterior está identificado por `antes-admin`. [Prova de instalação real em Chromium e testes cruzados](https://github.com/toplinkagency/portal/actions/runs/48345875305). O teste instala cada manifesto, abre a janela autónoma e verifica a identidade da aplicação no perfil isolado. Estes resultados não comprovam a instalação num telefone físico.

## Desempenho e manutenção

Nesta revisão, o controlador ocupa 11 086 bytes e o CSS 5 207 bytes. Os textos dos guias ocupam 22 103 bytes e são carregados apenas ao abrir a ajuda. O CSS ocupa 1 664 bytes com gzip. As imagens suplementares de Ver Mais e dos diálogos do Chrome só são descarregadas ao expandir o respetivo passo. Uma imagem só é pedida ao abrir o passo a que pertence. A compilação calcula hashes a partir dos conteúdos. Não há precache global nem utilização de Supabase Storage.

| Captura WebP | Bytes |
| --- | ---: |
| Chrome · Abrir menu | 25 720 |
| Chrome · Abrir submenu | 39 462 |
| Chrome · Instalar o portal | 44 126 |
| Chrome · Confirmação | 24 982 |
| Chrome · Janela Seguinte | 25 782 |
| Chrome · Aplicação instalada | 4 048 |
| Edge · Abrir menu | 22 154 |
| Edge · Mais ferramentas | 41 920 |
| Edge · Instalar o portal | 52 132 |
| Edge · Confirmar | 36 816 |
| Edge · Aplicação instalada | 15 928 |
| Android · Menu do Chrome | 52 668 |
| Android · Adicionar ao ecrã principal | 70 394 |
| Android · Instalar ou criar atalho | 47 514 |
| Android · Confirmar | 44 196 |
| iPhone · Partilhar | 65 990 |
| iPhone · Adicionar ao ecrã principal | 59 062 |
| Android físico · Ícone TLA Events | 4 124 |
| iPhone físico · Ver Mais | 39 638 |
| iPhone físico · Adicionar à Tela de Início | 12 612 |
| iPhone físico · Confirmar | 79 618 |
| iPhone físico · Ícone TLA Events | 52 700 |

As imagens totalizam 861 586 bytes antes de compressão HTTP. Os scripts e estilos do assistente somam 38 396 bytes antes de gzip. Cada passo pede apenas a sua imagem.

Os componentes partilhados são `tla-install-assistant.js`, `tla-install-assistant.css` e `tla-install-guides.js`. Os pontos de entrada são `index.html` e `admin.html`. Os controladores preexistentes deixaram de capturar a mesma ação. Os testes incluem `install-guides.test.cjs`, `smart-install-browser.cjs`, a instalação PWA na suite do portal público e a recolha de capturas nativas. [Ficheiros modificados no PR](https://github.com/toplinkagency/portal/pull/62/files).

Para alterar o número de passos, ajuste a sequência do percurso, que deve conter entre três e cinco passos. Cada passo associa um controlo, um pictograma, um título e dois textos localizados. Ao adicionar uma língua, atualize também os nomes acessíveis e as mensagens de erro, e teste o ciclo completo nessa língua. Para atualizar os manifestos, preserve `id`, `start_url` e `scope`; gere a compilação, valide os ícones e repita a instalação e a abertura de ambas as aplicações num perfil descartável.

Para adicionar uma combinação, registe-a em `variants` com um percurso compatível. Defina os passos, a variante linguística, as indicações dos controlos, as fontes oficiais e a data de revisão. Para incluir uma captura, adicione o WebP ao diretório de recursos estáticos do portal e a referência literal em `photos` para o sistema, browser e passo exatos. Registe idioma da captura, versão, proveniência e texto alternativo em ambas as línguas. A compilação substitui o endereço pelo nome com hash. Os controlos podem ser destacados a dourado preservando o texto real. Se a imagem falhar, as instruções e o esquema mantêm-se disponíveis.

Enquanto o PR é rascunho, a verificação de qualidade enumera os passos prioritários que ainda não têm fotografia. Ao passar para pronto para revisão e na integração, a mesma verificação falha se algum desses passos estiver incompleto. O SHA-256 de cada WebP aprovado e a proveniência (job de captura ou dispositivo físico identificado com data de revisão) estão em `docs/qa/verified-install-captures.json`. Se alguém substituir o ficheiro, o teste exige nova verificação. A verificação volta a correr antes de enviar o artefacto ao GitHub Pages. O teste não substitui a inspeção visual das imagens.

Execute a validação de versões, o build, os testes de Node, os testes de instalação e todos os workflows antes de propor publicação. Verifique novamente as instruções quando os fabricantes alterarem os menus. Não foi agendada uma revisão automática.

Para reverter antes da publicação, mantenha ou feche o PR de revisão. Após eventual publicação, reverta o commit de integração e publique uma nova compilação com os manifestos e os identificadores originais. A atualização não requer alterações na base de dados nem reposição de sessões.

## Hotfix 5.7.1 — separação de evidências (em preparação)

A revisão anterior aceitou imagens de um portal para completar o percurso do outro. Essa interpretação está revogada. O registo SHA-256 inclui agora a aplicação de origem, e o guia e o validador recusam fotografias de outra aplicação, inclusive imagens suplementares. As capturas Windows e Android passam a ser recolhidas separadamente. A ausência de imagens mantém o bloqueio de publicação; o rascunho apresenta apenas instruções e pictogramas explicitamente identificados. Capturas novas exigem revisão visual independente. Não considerar a tabela de cobertura anterior uma prova de cobertura por aplicação.

A recolha Android do job 148617615179 documenta menu, opção de instalação, escolha entre aplicação e atalho e confirmação do portal Events na versão pública 5.7.0. As imagens mostram os controlos reais e a identidade pública; o cabeçalho subjacente ainda antecede o hotfix. A prova de abertura no lançador do Admin continua em falta: o emulador não instalou um WebAPK verificável.

### Decisão de revisão da 5.7.1

Para não atrasar o hotfix funcional por cinco fotografias documentais, a 5.7.1 admite exclusivamente os seguintes passos com instruções e pictogramas identificados, sem fotografia: TLA Events/windows/edge/edgeApps; TLA Admin/android/chrome/home; TLA Events/iphone/safari/safariShare; TLA Admin/iphone/safari/iosConfirm; TLA Admin/iphone/safari/home. A exceção não abrange falhas de instalação, testes funcionais, fotografias inválidas, fotografias do portal errado ou outros passos. A verificação estrita volta a aplicar-se a versões posteriores. A imagem de confirmação iOS do job 148617615093 foi rejeitada porque o nome da aplicação não está visível. Não se considera o resultado do simulador prova de instalação em dispositivos físicos.

## Hotfix 5.7.2 — idiomas e Safari compacto

A interface do Chrome Windows tem idioma próprio: `navigator.language` é apenas a sugestão inicial e o utilizador pode selecionar PT-BR, PT-PT, inglês ou outro. Para idiomas portugueses, o guia só seleciona fotografias verificadas do portal e idioma escolhidos, nunca usa a coleção inglesa por omissão. O coletor solicita o idioma real e exige confirmação de uma ação nativa localizada; as capturas novas continuam sujeitas a inspeção e SHA-256. A publicação exige os cinco passos prioritários do Chrome em português do Brasil e de Portugal, nos dois portais. Mantêm-se apenas as quatro lacunas documentais da manutenção 5.7.1 que não foram resolvidas neste hotfix. A partir da versão seguinte a exceção expira.

As duas capturas físicas fornecidas em 9 de dezembro foram integradas no Events na ordem funcional: barra compacta (seta no menu) e Ver Mais. A captura anterior de Adicionar à Tela de Início surge como complemento aberto; a barra clássica usa uma captura pública real do job 148619892926. Os recortes físicos foram redimensionados para 520 px em WebP para o guia, preservando o conteúdo. A identidade Admin mantém as suas imagens próprias. Não há alteração à instalação PWA, manifestos ou dados administrativos.

O job iOS #18 falhou por timeout na inicialização de acessibilidade do simulador e por ausência da ação Add to Home Screen. O coletor passa a aguardar o menu, distinguir as ações de expansão e exigir confirmação habilitada com o nome da aplicação visível. Só existe uma nova tentativa automática para falhas de inicialização comprovadas; uma falha funcional continua a falhar o workflow. As capturas de língua portuguesa do Windows e o comportamento nativo iOS aguardam execução e revisão.

### Capturas localizadas revistas e integradas

O job Windows 148747619760 forneceu 24 capturas reais Chrome PT-BR e PT-PT (cinco passos e uma janela suplementar por portal/idioma), e a captura pública de aplicações instaladas do Edge. A revisão visual confirmou a identidade e os menus de cada variante; não foi necessário traduzir fotografias. As imagens dos ícones e algumas barras idênticas entre idiomas são neutras. A mesma lógica Safari aplica-se ao Admin: ilustração identificada da barra compacta, captura Admin clássica, recorte neutro Ver Mais comum aos dois portais e captura própria do Admin para adicionar ao ecrã principal. O recorte comum não contém conteúdo de nenhum portal e é a única partilha de imagens autorizada, limitada a este passo e validada pelo hash original. Restam três lacunas documentais da manutenção anterior, sem impacto na instalação e sem dispensar testes funcionais.

### Decisão de publicação — exemplos visuais no Admin

Em 09/12/2026 o proprietário autorizou reutilizar as três capturas públicas verificadas para o Admin: Android Chrome (ícone inicial), iPhone Safari (confirmação e ícone inicial). São apresentadas como exemplos TLA Events, com indicação de procurar TLA Admin e preservação da proveniência e SHA-256 originais. A verificação estrita volta a exigir uma imagem em cada passo prioritário, sem exceções textuais na 5.7.2. A autorização não equivale a prova de instalação do Admin nem dispensa os testes nativos. O teste iOS passa a aguardar o ícone e pesquisar de forma limitada nas duas direções, mantendo a falha quando não encontra o nome correto.
