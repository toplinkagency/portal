# TLA Events 5.1.0 · Premium Evolution

## Entrega

O portal público utiliza o conceito Premium Evolution, a mascote NEO, o logótipo TOP LINK e o novo ícone TLA Calendar. A pesquisa por nome, os filtros e as vistas Grelha, Lista e Calendário partilham a lista pública de eventos. O calendário mensal organiza os grupos no fuso de Brasília. A página do evento reúne informação do organizador, prêmios recolhíveis, horários regionais, círculos de disponibilidade, partilha e exportação de horários para o calendário.

O menu mobile dá acesso a Início, Agenda e Minha inscrição. A inscrição fixa encaminha para o formulário existente. Os dados pessoais ficam na página. Ao navegar para o catálogo com dados preenchidos, o portal mantém o formulário na aba original. A preferência de vista contém apenas o nome da vista. Na consulta privada, apenas um grupo confirmado dá origem ao atalho para exportar a atribuição. A opção geral de calendário exige a escolha de um grupo quando existem vários horários.

## Auditoria e arquitetura

A referência anterior é o commit `89bd0485a056893068e027145d0525b22a3dcb54` da versão 5.0.0-alpha.2. A página pública combina HTML estático com módulos de inscrições, espera, consulta e atualização. O catálogo e o slideshow consultavam separadamente o mesmo endpoint. A apresentação de categorias reservava três colunas mesmo em grupos com uma única categoria configurada. O carregador de versões protegia a edição de formulários visíveis, mas uma confirmação ou um formulário recolhido podia escapar à verificação.

A versão 5.1 mantém o HTML estático, o fluxo de validação, o Turnstile e as funções públicas existentes. O catálogo é a fonte comum. O calendário consulta os detalhes públicos apenas ao ser aberto, com três pedidos simultâneos no máximo e cancelamento ao sair da vista. Guarda em memória apenas as datas dos grupos. As vagas oferecidas para inscrição exigem abertura efetiva e `open_free > 0`. Os círculos preservam as categorias configuradas e esgotadas. Os prêmios usam o texto original. As alterações no ADMIN e na recuperação de palavra-passe limitam-se às referências da versão dos recursos partilhados.

O símbolo vetorial do produto reproduz o contorno do ficheiro oficial `events/tla-symbol.png` nas suas proporções originais. A família inclui SVG, ICO de 16/32 px, PNG 16/32/180/192/512 e uma imagem maskable com margem própria. O manifesto usa a identidade estável `/portal/events/` e resolve o início e o âmbito relativamente ao diretório do portal. A pose de reserva de NEO é extraída da grelha oficial para reduzir a transferência inicial. O build dá nomes por conteúdo aos ícones, estilos e scripts. A instalação utiliza os recursos do navegador e o portal não introduz um Service Worker, cache de vagas ou fila offline. O indicador de falha de ligação oculta a disponibilidade e bloqueia submissões até à atualização. A partilha e o ICS constroem a ligação pública apenas com o slug.

## Validação e evidência

O workflow Browser Layout QA executa os testes de catálogo, detalhe, formulários, consulta, atualização segura do build e regressões do ADMIN. O teste `tests/tla-v51-public-browser.cjs` usa eventos fictícios e verifica dez larguras de 320 a 1920 px, Chromium, Firefox e WebKit. Os ensaios de carga e de concorrência usam um PostgreSQL isolado. O evento piloto fica fora dos testes de escrita.

O artefacto `tla-v49-browser-screenshots` inclui as capturas `v51-grid-*`, `v51-list-*`, `v51-calendar-*`, `v51-event-*`, a referência anterior e a janela PWA instalada quando o ensaio é suportado. O ficheiro `v51-lab.json` regista três navegações por versão em condições idênticas, com LCP, deslocamentos de layout, latência observada da interação e bytes transferidos. Estas medições são de laboratório. O INP de campo requer utilização real e uma janela representativa. A emulação de WebKit e Chromium mobile não constitui um ensaio num telefone físico.

## Reversão

Reverter o commit integrado deste PR numa nova branch e executar os mesmos workflows antes de publicar novamente o GitHub Pages. O manifesto do novo deployment recebe um identificador próprio. A verificação de versão valida o HTML servido e adia a navegação quando existe um formulário ou uma confirmação em curso. A reversão do frontend não requer restauro, alterações ao esquema ou intervenções nas vagas. O procedimento preserva o agendador do Pilar 02.
