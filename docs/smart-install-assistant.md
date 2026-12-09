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

O workflow separado **TLA native installation evidence** tenta fotografar apenas os controlos reais encontrados em Windows, no emulador Android e no simulador iOS. O perfil é limpo e a página de referência é a autenticação local do Admin. Um registo incompleto indica onde o percurso parou. As imagens dos menus nativos exigem inspeção visual antes de entrarem no guia. O ficheiro de cada artefacto inclui a plataforma efetivamente utilizada. As capturas do componente e os pictogramas nunca são classificados como fotografias do sistema.

Três capturas reais do Edge em Windows estão integradas no guia: o botão do menu, Mais ferramentas e a ação de instalação. Foram obtidas num perfil de testes do Admin, com os controlos em inglês, e inspecionadas visualmente. Uma primeira imagem da confirmação foi excluída porque uma janela de tradução tapava o nome da aplicação. Os restantes passos conservam as instruções e as ilustrações identificadas. A publicação requer as sequências completas dos quatro percursos prioritários.

## Desempenho e manutenção

Nesta revisão, o controlador ocupa 9 783 bytes e o CSS 5 207 bytes. Os textos dos guias ocupam 16 076 bytes e são carregados apenas ao abrir a ajuda. As medidas gzip locais são, respetivamente, 3 843, 1 664 e 4 444 bytes. Uma imagem só é pedida ao abrir o passo a que pertence. A compilação calcula hashes a partir dos conteúdos. Não há precache global nem utilização de Supabase Storage.

Para adicionar uma combinação, registe-a em `variants` com um percurso compatível. Defina os passos, a variante linguística, as indicações dos controlos, as fontes oficiais e a data de revisão. Para incluir uma captura, adicione o WebP ao diretório de recursos estáticos do portal e a referência literal em `photos` para o sistema, browser e passo exatos. Registe idioma da captura, versão, proveniência e texto alternativo em ambas as línguas. A compilação substitui o endereço pelo nome com hash. Os controlos podem ser destacados a dourado preservando o texto real. Se a imagem falhar, as instruções e o esquema mantêm-se disponíveis.

Execute a validação de versões, o build, os testes de Node, os testes de instalação e todos os workflows antes de propor publicação. Verifique novamente as instruções quando os fabricantes alterarem os menus. Não foi agendada uma revisão automática.

Para reverter antes da publicação, mantenha ou feche o PR de revisão. Após eventual publicação, reverta o commit de integração e publique uma nova compilação com os manifestos e os identificadores originais. A atualização não requer alterações na base de dados nem reposição de sessões.
