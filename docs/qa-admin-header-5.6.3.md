# TLA Events 5.6.3 · Cabeçalho administrativo

## Diagnóstico

A [execução #244](https://github.com/toplinkagency/portal/actions/runs/48210128644) parou no teste de arquivo. A página parcial do teste não carregava o componente de design de que o cartão dependia. A [correção na 5.6.2](https://github.com/toplinkagency/portal/commit/351ed411ec2bded3be604ba52f55af5967251aeb) passou [no PR](https://github.com/toplinkagency/portal/actions/runs/48211249519) e [na versão integrada](https://github.com/toplinkagency/portal/actions/runs/48212012357). A execução antiga mantém o seu resultado histórico.

A auditoria identificou três causas distintas no cabeçalho. Havia duas representações da ação de atualização, vários módulos alteravam a apresentação dos mesmos elementos e o tema geral aplicava o preenchimento de um botão principal às ações secundárias. O logótipo tinha uma margem interna extensa no próprio ficheiro de imagem.

## Comportamento entregue

Um cabeçalho sem duplicação usa a mesma marca e os mesmos controlos em todas as larguras. A janela SVG enquadra o logótipo oficial sem alterar as proporções. A versão vem dos metadados da compilação. Cada menu tem um acionador com nome acessível e indicação do estado. O conteúdo é reposicionado no espaço disponível e pode ter deslocamento vertical interno.

**Minha conta** mostra a identidade, o perfil administrativo, dois painéis recolhidos e a saída. **Menu do portal** reúne a verificação de atualizações, a criação de atalho e o acesso ao portal público. Mudar ou fechar um menu preserva o texto introduzido. Sair com alterações pendentes pede confirmação. A atualização automática também respeita os dados por guardar.

A instalação usa o pedido nativo quando disponível. As instruções de recurso distinguem uma aplicação de um favorito. A ação desaparece em modo independente ou após o evento de instalação do navegador. Os manifestos, identificadores, ícones, permissões e sessões existentes permanecem inalterados. A base publicada não continha um Service Worker registado. A atualização continua a usar o manifesto de versão e a confirmação de que o novo HTML chegou ao servidor.

## Regressão reproduzível

| Verificação | Evidência |
| --- | --- |
| Geometria, identidade e contraste | Onze larguras de 320 a 1920 px, orientação horizontal, ampliação de conteúdo de 125%, 150% e 200%, área dos acionadores, proporção da marca, contraste textual e limites dos menus |
| Interação | Teclado, Escape, clique fora, foco, exclusividade dos menus, expansão equivalente, pedido de saída e preservação de edição |
| Perfis administrativos | Página administrativa real com dados de demonstração e funções já existentes de Admin e Super Admin |
| Navegadores | Chrome e Edge instalados em Windows, Chromium e Firefox em desktop, Chrome Android e Safari iOS por emulação |
| PWA | Pedido de instalação recusado, instruções específicas, instalação e abertura do painel em modo independente num perfil Chromium isolado |
| Portal público e atualizações | Suíte existente de catálogo, navegação, disponibilidade, comportamento offline e mudança de versão sem atualização manual |

O workflow **TLA Events Browser Layout QA** guarda as capturas da 5.6.2 e da 5.6.3 em **tla-admin-header-563**. As capturas de Windows ficam em **tla-public-windows**. A função de instalar e abrir a PWA é exercida no navegador de desktop. Os perfis móveis não substituem a instalação manual num Android ou iPhone físico. O zoom automatizado amplia o conteúdo e complementa a matriz de larguras em píxeis CSS. Não são usados dados de contas ou inscrições reais nestas capturas.
