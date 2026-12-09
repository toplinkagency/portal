/* Installation copy is independent of the dialog and downloaded when help opens. */
(()=>{
"use strict";
const documentation={
 chrome:"https://support.google.com/chrome/answer/9658361",
 edge:"https://support.microsoft.com/en-us/edge/install-manage-or-uninstall-apps-in-microsoft-edge",
 iphone:"https://support.apple.com/guide/iphone/iphea86e5236/ios",ipad:"https://support.apple.com/guide/ipad/ipad8f1f7a29/ipados",
 mac:"https://support.apple.com/guide/safari/ibrw9e991864/mac",
 firefoxWin:"https://support.mozilla.org/kb/web-apps-firefox-windows",
 firefoxAndroid:"https://support.mozilla.org/kb/use-web-apps-firefox-android",
 samsung:"https://samsunginternet.github.io/docs/homescreen",brave:"https://support.brave.app/hc/en-us/articles/39077114659597",
 opera:"https://help.opera.com/en/mobile/android/",mdn:"https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable"
};
const osNames={windows:"Windows",android:"Android",iphone:"iPhone",ipad:"iPad",mac:"macOS",linux:"Linux",chromeos:"ChromeOS",other:"Outro"};
const browserNames={chrome:"Chrome",edge:"Edge",safari:"Safari",firefox:"Firefox",samsung:"Samsung Internet",brave:"Brave",opera:"Opera",internal:"WhatsApp / Instagram",other:"Outro"};
const variants={
 windows:{chrome:"chromeDesk",edge:"edgeDesk",firefox:"firefoxWin",brave:"braveDesk",opera:"bookmark"},
 android:{chrome:"chromeAndroid",edge:"androidOffer",samsung:"samsung",firefox:"firefoxAndroid",brave:"androidOffer",opera:"operaAndroid",internal:"internal"},
 iphone:{safari:"safariPhone",chrome:"chromeIOS",edge:"iosShare",firefox:"iosShare",internal:"internal"},
 ipad:{safari:"safariPad",chrome:"chromeIOS",edge:"iosShare",firefox:"iosShare",internal:"internal"},
 mac:{safari:"safariMac",chrome:"chromeDesk",edge:"edgeDesk",firefox:"bookmark"},
 linux:{chrome:"chromeDesk",edge:"edgeDesk",firefox:"bookmark"},chromeos:{chrome:"chromeDesk"},other:{internal:"internal",other:"unknown"}};
const steps={
 menu:["more","Abra o menu","Abra o menu","No navegador, abra Mais, junto à barra de endereço.","No browser, abra o menu Mais, junto à barra de endereço."],
 chromeTools:["more","Abra as opções de compartilhamento","Abra as opções de partilha","Abra Transmitir, salvar e compartilhar. O nome varia com a versão do Chrome.","Abra Transmitir, guardar e partilhar. A designação pode variar com a versão do Chrome."],
 chromeMenu:["download","Localize a instalação","Localize a instalação","Escolha Instalar junto do nome do portal ou Instalar esta página como um app. Também pode aparecer um ícone de instalação na barra de endereço.","Escolha Instalar junto do nome do portal ou instalar a página como aplicação. Também pode surgir um ícone de instalação na barra de endereços."],
 edgeTools:["more","Abra Mais ferramentas","Abra Mais ferramentas","No menu do Edge, escolha Mais ferramentas.","No menu do Edge, escolha Mais ferramentas."],
 edgeMenu:["download","Abra Aplicativos","Abra Aplicações","No Edge, escolha Mais ferramentas e depois Aplicativos. Selecione a opção para instalar este site como aplicativo.","No Edge, abra Mais ferramentas e depois Aplicações. Escolha instalar este site como aplicação."],
 braveMenu:["download","Localize a instalação","Localize a instalação","Em Salvar e compartilhar, escolha a opção Instalar com o nome do site. Se disponível, use o ícone de instalação na barra de endereço.","Em Guardar e partilhar, escolha Instalar junto ao nome do site. Se disponível, use o ícone de instalação na barra de endereço."],
 chromeAndroid:["download","Encontre a opção Instalar","Encontre a opção Instalar","No menu do Chrome, escolha Instalar app, se disponível. Em outras versões, abra Instalar e criar atalho e toque em Instalar. Algumas versões agrupam as opções em Adicionar à tela inicial.","No menu do Chrome, escolha Instalar aplicação, se disponível. Noutras versões, procure Instalar e criar atalho e escolha Instalar. Algumas versões agrupam as opções em Adicionar ao ecrã principal."],
 confirm:["check-circle","Confirme o nome","Confirme o nome","Confira o nome {app} na janela do navegador. Escolha Instalar se quiser prosseguir. Criar atalho pode apenas abrir o site em uma aba.","Confirme o nome {app} na janela do browser. Escolha Instalar se quiser prosseguir. Um atalho simples pode apenas abrir o site num separador."],
 desk:["grid","Abra pelo novo ícone","Abra pelo novo ícone","Após instalar, procure {app} nos aplicativos do sistema ou do navegador. Você pode fixar o ícone quando o sistema oferecer essa opção.","Depois de instalar, procure {app} nas aplicações do sistema ou do browser. Pode fixar o ícone quando essa opção estiver disponível."],
 edgeApps:["grid","Encontre o aplicativo","Encontre a aplicação","Digite edge://apps na barra de endereço do Edge. Abra {app}. Em Detalhes, veja as opções para fixar ou criar um atalho.","Escreva edge://apps na barra de endereço do Edge. Abra {app}. Em Detalhes, consulte as opções para fixar ou criar um atalho."],
 home:["home","Abra pela tela inicial","Abra pelo ecrã principal","Depois de adicionar, procure o ícone de {app} na tela inicial ou na lista de aplicativos.","Depois de adicionar, procure o ícone de {app} no ecrã principal ou na lista de aplicações."],
 safariShare:["share","Abra Compartilhar","Abra Partilhar","No Safari, toque no menu à esquerda da barra de endereço (como mostra a seta), depois em Compartilhar. Se o botão Compartilhar já estiver visível, toque diretamente nele.","No Safari, toque no Menu Página à esquerda da barra de endereços, depois em Partilhar. Se o botão Partilhar já estiver visível, toque diretamente nele."],
 padShare:["share","Compartilhe a página","Partilhe a página","No Safari do iPad, toque em Compartilhar na barra de ferramentas. Se necessário, expanda a lista de ações.","No Safari do iPad, toque em Partilhar na barra de ferramentas. Se necessário, expanda a lista de ações."],
 iosAdd:["app-add","Adicione à Tela de Início","Adicione ao ecrã principal","Se aparecer Ver Mais, toque nele. Role a lista e toque em Adicionar à Tela de Início. No Safari, se a ação estiver oculta, procure Editar Ações.","Se aparecer Ver mais, toque nessa opção. Percorra a lista e toque em Adicionar ao ecrã principal. No Safari, se a ação estiver oculta, procure Editar ações."],
 iosConfirm:["check-circle","Confira e adicione","Confirme e adicione","Confira o nome {app}. Se aparecer Abrir como app web, deixe a opção ativada. Toque em Adicionar.","Confirme o nome {app}. Se surgir Abrir como aplicação web, ative a opção. Toque em Adicionar."],
 shareChrome:["share","Compartilhe pelo Chrome","Partilhe pelo Chrome","No Chrome, abra o site e toque em Compartilhar junto à barra de endereço.","No Chrome, abra o site e toque em Partilhar junto à barra de endereço."],
 iosOptional:["share","Abra o menu de compartilhamento","Abra o menu de partilha","Abra Compartilhar. Se o sistema mostrar Adicionar à Tela de Início, selecione essa ação. Se faltar, copie o link e abra-o no Safari.","Abra Partilhar. Se o sistema apresentar Adicionar ao ecrã principal, escolha essa ação. Se faltar, copie a ligação e abra-a no Safari."],
 macShare:["share","Compartilhe no Safari","Partilhe no Safari","No macOS Sonoma 14 ou posterior, abra Compartilhar no Safari. Em versões compatíveis, a opção também pode aparecer no menu Arquivo.","No macOS Sonoma 14 ou posterior, abra Partilhar no Safari. Em versões compatíveis, a opção também pode aparecer no menu Ficheiro."],
 macDock:["app-add","Adicione ao Dock","Adicione à Dock","Escolha Adicionar ao Dock, confira o nome e selecione Adicionar. Se a opção não existir, salve o site nos favoritos.","Escolha Adicionar à Dock, confirme o nome e selecione Adicionar. Se essa opção faltar, guarde o site nos favoritos."],
 dock:["grid","Abra pelo Dock","Abra pela Dock","Depois de adicionar, procure {app} no Dock ou no Spotlight.","Depois de adicionar, procure {app} na Dock ou no Spotlight."],
 firefoxPin:["app-add","Fixe o site no Firefox","Fixe o site no Firefox","No Firefox para Windows, procure o botão de aplicativos web na barra de endereço. Requer Firefox 143 ou posterior, ou 150 pela Microsoft Store.","No Firefox para Windows, procure o botão de aplicações web na barra de endereço. Requer Firefox 143 ou posterior, ou 150 para a edição da Microsoft Store."],
 firefoxOk:["check-circle","Confirme a fixação","Confirme a fixação","Confirme a ação que o Firefox oferecer para fixar o site na barra de tarefas.","Confirme a ação que o Firefox apresentar para fixar o site na barra de tarefas."],
 firefoxPhone:["app-add","Toque em Instalar","Toque em Instalar","No Firefox, toque em Instalar. No painel que abrir, arraste o ícone para o lugar desejado ou escolha a adição automática.","No Firefox, toque em Instalar. No painel seguinte, arraste o ícone para o local pretendido ou escolha a adição automática."],
 samsung:["app-add","Adicione a página","Adicione a página","No Samsung Internet, procure o ícone de instalação na barra de endereço. No menu, Adicionar página a → Tela inicial também pode criar apenas um atalho.","No Samsung Internet, procure o ícone de instalação na barra de endereço. No menu, Adicionar página a → Ecrã principal também pode criar apenas um atalho."],
 opera:["app-add","Escolha onde adicionar","Escolha onde adicionar","No Opera, abra o menu da barra de endereço e procure Adicionar a. Escolha Tela inicial, se disponível. Esse caminho cria um atalho.","No Opera, abra o menu da barra de endereço e procure Adicionar a. Escolha Ecrã principal, se disponível. Este percurso cria um atalho."],
 androidOffer:["app-add","Confira as opções disponíveis","Consulte as opções disponíveis","Procure Instalar ou Adicionar à tela inicial. O nome varia com a versão. Se existir apenas a opção de atalho, ela pode abrir uma aba. Para outro caminho, consulte o guia do Chrome.","Procure Instalar ou Adicionar ao ecrã principal. A designação varia com a versão. Um atalho simples pode abrir um separador. Em alternativa, consulte o guia do Chrome."],
 external:["globe","Abra fora deste aplicativo","Abra fora desta aplicação","Abra o menu do WhatsApp, Instagram ou outro aplicativo. Se estiver disponível, escolha Abrir no navegador.","Abra o menu do WhatsApp, Instagram ou da aplicação atual. Se estiver disponível, escolha Abrir no browser."],
 copy:["copy","Copie o link","Copie a ligação","Se o navegador não abrir, use Copiar link abaixo. Cole o endereço no Chrome ou Safari do dispositivo.","Se o browser não abrir, use Copiar ligação abaixo. Cole o endereço no Chrome ou Safari do dispositivo."],
 reopen:["download","Volte a Instalar","Volte a Instalar","Já no navegador, abra {app} e toque em Instalar novamente.","Já no browser, abra {app} e toque novamente em Instalar."],
 unknown:["info","Escolha seu dispositivo","Escolha o dispositivo","Use Alterar dispositivo ou navegador para ver as instruções adequadas. Você pode continuar usando o portal sem instalar.","Use Alterar dispositivo ou browser para ver as instruções adequadas. Pode continuar a utilizar o portal sem instalar."],
 bookmark:["book","Salve nos favoritos","Guarde nos favoritos","Se o navegador não oferecer instalação, adicione esta página aos favoritos pelo menu. Um favorito guarda o endereço e abre no navegador.","Se o browser não disponibilizar instalação, adicione esta página aos favoritos pelo menu. Um favorito guarda o endereço e abre no browser."],
 backBookmark:["globe","Volte ao portal","Volte ao portal","Abra os favoritos para voltar ao portal. Para instalar um aplicativo, consulte o guia de um navegador compatível.","Abra os favoritos para voltar ao portal. Para instalar uma aplicação, consulte o guia de um browser compatível."]
};
const guides={
 chromeDesk:["application","chrome","menu chromeTools chromeMenu confirm desk"],edgeDesk:["application","edge","menu edgeTools edgeMenu confirm edgeApps"],
 braveDesk:["application","brave","menu braveMenu confirm desk"],chromeAndroid:["application","chrome","menu chromeAndroid confirm home"],
 safariPhone:["application","iphone","safariShare iosAdd iosConfirm home"],safariPad:["application","ipad","padShare iosAdd iosConfirm home"],
 chromeIOS:["system","chrome","shareChrome iosAdd iosConfirm home"],iosShare:["conditional","iphone","iosOptional iosConfirm home"],
 safariMac:["application","mac","macShare macDock dock"],firefoxWin:["application","firefoxWin","firefoxPin firefoxOk desk"],
 firefoxAndroid:["application","firefoxAndroid","menu firefoxPhone home"],samsung:["conditional","samsung","menu samsung home"],
 operaAndroid:["shortcut","opera","menu opera home"],androidOffer:["conditional","mdn","menu androidOffer home"],
 internal:["external","mdn","external copy reopen"],unknown:["alternative","mdn","unknown bookmark backBookmark"],bookmark:["bookmark","mdn","menu bookmark backBookmark"]};
const cues={chromeTools:["Transmitir, salvar e compartilhar","Transmitir, guardar e partilhar"],edgeTools:["Mais ferramentas","Mais ferramentas"],
 menu:["Mais","Mais"],chromeMenu:["Transmitir, salvar e compartilhar → Instalar esta página como um app","Transmitir, guardar e partilhar → Instalar página como aplicação"],edgeMenu:["Mais ferramentas → Aplicativos","Mais ferramentas → Aplicações"],braveMenu:["Salvar e compartilhar → Instalar","Guardar e partilhar → Instalar"],chromeAndroid:["Instalar e criar atalho → Instalar","Instalar e criar atalho → Instalar"],confirm:["{app} → Instalar","{app} → Instalar"],desk:["Aplicativos → {app}","Aplicações → {app}"],edgeApps:["edge://apps → {app}","edge://apps → {app}"],home:["Tela inicial → {app}","Ecrã principal → {app}"],safariShare:["Menu da página → Compartilhar","Menu da página → Partilhar"],padShare:["Compartilhar","Partilhar"],iosAdd:["Adicionar à Tela de Início","Adicionar ao ecrã principal"],iosConfirm:["Abrir como App da Web → Adicionar","Abrir como aplicação web → Adicionar"],shareChrome:["Compartilhar","Partilhar"],iosOptional:["Compartilhar → Adicionar à Tela de Início","Partilhar → Adicionar ao ecrã principal"],macShare:["Compartilhar","Partilhar"],macDock:["Adicionar ao Dock → Adicionar","Adicionar à Dock → Adicionar"],dock:["Dock → {app}","Dock → {app}"],firefoxPin:["Barra de endereço → Aplicativos web","Barra de endereço → Aplicações web"],firefoxOk:["Fixar na barra de tarefas","Fixar na barra de tarefas"],firefoxPhone:["Instalar → Adicionar","Instalar → Adicionar"],samsung:["Adicionar página a → Tela inicial","Adicionar página a → Ecrã principal"],opera:["Adicionar a → Tela inicial","Adicionar a → Ecrã principal"],androidOffer:["Instalar / Adicionar à tela inicial","Instalar / Adicionar ao ecrã principal"],external:["Menu → Abrir no navegador","Menu → Abrir no browser"],copy:["Copiar link → Colar no navegador","Copiar ligação → Colar no browser"],reopen:["{app} → Instalar","{app} → Instalar"],unknown:["Dispositivo → Navegador","Dispositivo → Browser"],bookmark:["Favoritos → Adicionar","Favoritos → Adicionar"],backBookmark:["Favoritos → {app}","Favoritos → {app}"]};
function nativePhoto(label,src,br,pt,app="TLA Admin",captureLocale=null){return Object.freeze({src,label,app,captureLocale,alt:{"pt-BR":br,"pt-PT":pt}});}
const edgePhoto=(...args)=>nativePhoto("Windows · Edge · TLA Admin · EN-US",...args);
const chromePhoto=(src,br,pt)=>nativePhoto("Windows · Chrome · TLA Admin · EN-US",src,br,pt,"TLA Admin","en-US");
const androidPhoto=(...args)=>nativePhoto("Android 15 · Chrome 124 · TLA Admin · EN-US",...args);
const iphonePhoto=(...args)=>nativePhoto("iPhone 16 Pro · Safari · TLA Admin · EN-US",...args);
const eventsExample=(device,src,br,pt,captureLocale=null)=>Object.freeze({...nativePhoto(device+" · TLA Events",src,br,pt,"TLA Events",captureLocale),exampleApp:"TLA Events"});
const photos=Object.freeze({
 "events-iphone-safari-safariShare":eventsExample("iPhone · Safari · barra compacta","./tla-guide-iphone-events-compact-menu.webp","Menu da página à esquerda do endereço, destacado pela seta vermelha.","Menu Página à esquerda do endereço, destacado pela seta vermelha."),
 "events-iphone-safari-classicShare":eventsExample("iPhone · Safari · barra clássica","./tla-guide-iphone-events-classic-share.webp","Botão Compartilhar na barra inferior do Safari.","Botão Partilhar na barra inferior do Safari."),
 "events-iphone-safari-iosMore":eventsExample("iPhone · Safari · PT-BR","./tla-guide-iphone-events-more-pt-br.webp","Botão Ver Mais à direita das opções de compartilhamento.","Botão Ver Mais à direita das opções de partilha."),
 "events-android-chrome-menu":eventsExample("Android 16 · Chrome 133 · EN-US","./tla-guide-android-events-menu.webp","Menu Mais no canto superior direito do Chrome; pode aparecer um ícone de atualização.","Menu Mais no canto superior direito do Chrome; pode surgir um ícone de atualização.") ,
 "events-android-chrome-chromeAndroid":eventsExample("Android 16 · Chrome 133 · EN-US","./tla-guide-android-events-install-option.webp","Menu do Chrome com Adicionar à tela inicial destacado.","Menu do Chrome com Adicionar ao ecrã principal destacado.") ,
 "events-android-chrome-picker":eventsExample("Android 16 · Chrome 133 · EN-US","./tla-guide-android-events-picker.webp","Na janela Adicionar à tela inicial, Instalar e Criar atalho aparecem separadamente.","Na janela Adicionar ao ecrã principal, Instalar e Criar atalho aparecem em separado.") ,
 "events-android-chrome-confirm":eventsExample("Android 16 · Chrome 133 · EN-US","./tla-guide-android-events-confirm.webp","Confirmação do Chrome para Android com o nome da aplicação e o botão Instalar destacado.","Confirmação do Chrome para Android com o nome da aplicação e o botão Instalar destacado.") ,
 "events-windows-chrome-menu":eventsExample("Windows · Chrome · EN-US","./tla-guide-windows-events-chrome-menu.webp","Botão de três pontos destacado no canto superior direito do Chrome.","Botão de três pontos destacado no canto superior direito do Chrome.","en-US"),
 "events-windows-chrome-chromeTools":eventsExample("Windows · Chrome · EN-US","./tla-guide-windows-events-chrome-open-tools.webp","Menu do Chrome com as opções de compartilhamento destacadas.","Menu do Chrome com as opções de partilha destacadas.","en-US"),
 "events-windows-chrome-chromeMenu":eventsExample("Windows · Chrome · EN-US","./tla-guide-windows-events-chrome-install.webp","O Chrome mostra Instalar ao lado do nome do portal e uma opção separada para criar atalho.","O Chrome apresenta Instalar junto ao nome do portal e uma opção separada para criar atalho.","en-US"),
 "events-windows-chrome-confirm":eventsExample("Windows · Chrome · EN-US","./tla-guide-windows-events-chrome-confirm.webp","Confirmação do Chrome com Instalar destacado.","Confirmação do Chrome com Instalar destacado.","en-US"),
 "events-windows-chrome-wizard":eventsExample("Windows · Chrome · EN-US","./tla-guide-windows-events-chrome-wizard.webp","Primeira janela do Chrome com Avançar destacado e o nome do portal.","Primeira janela do Chrome com Seguinte destacado e o nome do portal.","en-US"),
 "events-windows-chrome-desk":eventsExample("Windows · Chrome · EN-US","./tla-guide-windows-events-chrome-apps.webp","Ícone do portal mostrado na página de aplicativos instalados do Chrome.","Ícone do portal apresentado na página das aplicações instaladas do Chrome.","en-US"),
 "events-windows-edge-menu":eventsExample("Windows · Edge · EN-US","./tla-guide-windows-events-edge-menu.webp","Botão de três pontos destacado no canto superior direito do Edge.","Botão de três pontos destacado no canto superior direito do Edge.") ,
 "events-windows-edge-edgeTools":eventsExample("Windows · Edge · EN-US","./tla-guide-windows-events-edge-open-tools.webp","Menu do Edge com Mais ferramentas destacado.","Menu do Edge com Mais ferramentas destacado.") ,
 "events-windows-edge-edgeMenu":eventsExample("Windows · Edge · EN-US","./tla-guide-windows-events-edge-install.webp","Menu Aplicativos com a opção de instalar este site destacada.","Menu Aplicações com a opção de instalar este site destacada.") ,
 "events-windows-edge-confirm":eventsExample("Windows · Edge · EN-US","./tla-guide-windows-events-edge-confirm.webp","Confirmação do Edge com o nome do portal e o botão Instalar destacado.","Confirmação do Edge com o nome do portal e o botão Instalar destacado.") ,
 "iphone-safari-iosMore":eventsExample("iPhone · PT-BR","./tla-guide-iphone-more.webp","Ver Mais no canto direito do menu de compartilhamento.","Ver Mais no canto direito do menu de partilha."),
 "iphone-safari-iosAddBR":eventsExample("iPhone · PT-BR","./tla-guide-iphone-add-br.webp","Ação Adicionar à Tela de Início na lista do iPhone.","Opção Adicionar à Tela de Início na lista do iPhone em português do Brasil."),
 "iphone-safari-iosConfirm":eventsExample("iPhone · PT-BR","./tla-guide-iphone-confirm-br.webp","TLA Events, opção Abrir como app web ativada e botão Adicionar.","TLA Events, opção de abrir como aplicação web ativa e botão Adicionar."),
 "iphone-safari-home":eventsExample("iPhone","./tla-guide-iphone-home.webp","Ícone com calendário dourado e elo roxo, identificado como TLA Events na tela inicial do iPhone.","Ícone de calendário dourado com elo roxo e nome TLA Events no ecrã principal do iPhone."),
 "android-chrome-home":eventsExample("Android","./tla-guide-android-home.webp","Ícone TLA Events na tela inicial do Android.","Ícone TLA Events no ecrã principal do Android."),
 "iphone-safari-safariShare":iphonePhoto("./tla-guide-iphone-safari-share.webp","Botão Compartilhar destacado na barra inferior do Safari.","Botão Partilhar destacado na barra inferior do Safari."),
 "iphone-safari-iosAdd":iphonePhoto("./tla-guide-iphone-safari-add-to-home.webp","Opção Adicionar à Tela de Início destacada na lista de ações do Safari.","Opção Adicionar ao ecrã principal destacada nas ações de partilha do Safari."),
 "windows-chrome-confirm":chromePhoto("./tla-guide-windows-chrome-confirm.webp","Confirmação do Chrome com Instalar destacado.","Confirmação do Chrome com Instalar destacado."),
 "windows-chrome-wizard":chromePhoto("./tla-guide-windows-chrome-wizard.webp","Primeira janela do Chrome com Avançar destacado e o nome do portal.","Primeira janela do Chrome com Seguinte destacado e o nome do portal."),
 "windows-chrome-desk":chromePhoto("./tla-guide-windows-chrome-apps.webp","Ícone do portal mostrado na página de aplicativos instalados do Chrome.","Ícone do portal apresentado na página das aplicações instaladas do Chrome."),
 "android-chrome-picker":androidPhoto("./tla-guide-android-chrome-picker.webp","Na janela Adicionar à tela inicial, Instalar e Criar atalho aparecem separadamente.","Na janela Adicionar ao ecrã principal, Instalar e Criar atalho aparecem em separado."),
 "android-chrome-confirm":androidPhoto("./tla-guide-android-chrome-confirm.webp","Confirmação do Chrome para Android com o nome da aplicação e o botão Instalar destacado.","Confirmação do Chrome para Android com o nome da aplicação e o botão Instalar destacado."),
 "android-chrome-menu":androidPhoto("./tla-guide-android-chrome-menu.webp","Menu de três pontos no canto superior direito do Chrome para Android.","Menu de três pontos no canto superior direito do Chrome para Android."),
 "android-chrome-chromeAndroid":androidPhoto("./tla-guide-android-chrome-install.webp","Menu do Chrome com Adicionar à tela inicial destacado.","Menu do Chrome com Adicionar ao ecrã principal destacado."),
 "windows-edge-edgeApps":edgePhoto("./tla-guide-windows-edge-apps.webp","TLA Events · Administração aparece na lista de aplicativos instalados com a ação Abrir.","TLA Events · Administração aparece na lista de aplicações instaladas com a ação Abrir."),
 "windows-chrome-menu":chromePhoto("./tla-guide-windows-chrome-menu.webp","Botão de três pontos destacado no canto superior direito do Chrome.","Botão de três pontos destacado no canto superior direito do Chrome."),
 "windows-chrome-chromeTools":chromePhoto("./tla-guide-windows-chrome-open-tools.webp","Menu do Chrome com as opções de compartilhamento destacadas.","Menu do Chrome com as opções de partilha destacadas."),
 "windows-chrome-chromeMenu":chromePhoto("./tla-guide-windows-chrome-install.webp","O Chrome mostra Instalar ao lado do nome do portal e uma opção separada para criar atalho.","O Chrome apresenta Instalar junto ao nome do portal e uma opção separada para criar atalho."),
 "windows-edge-confirm":edgePhoto("./tla-guide-windows-edge-confirm.webp","Confirmação do Edge com o nome do portal e o botão Instalar destacado.","Confirmação do Edge com o nome do portal e o botão Instalar destacado."),
 "windows-edge-menu":edgePhoto("./tla-guide-windows-edge-menu.webp","Botão de três pontos destacado no canto superior direito do Edge.","Botão de três pontos destacado no canto superior direito do Edge."),
 "windows-edge-edgeTools":edgePhoto("./tla-guide-windows-edge-open-tools.webp","Menu do Edge com Mais ferramentas destacado.","Menu do Edge com Mais ferramentas destacado."),
 "windows-edge-edgeMenu":edgePhoto("./tla-guide-windows-edge-install.webp","Menu Aplicativos com a opção de instalar este site destacada.","Menu Aplicações com a opção de instalar este site destacada.")
});
const captureLanguages=Object.freeze({"pt-BR":"Português (Brasil)","pt-PT":"Português (Portugal)","en-US":"English","other":"Outro idioma"});
function browserLanguage(value,fallback="pt-BR"){
  const lang=String(value||"").toLowerCase();
  if(lang==="pt-br")return "pt-BR";
  if(lang==="pt-pt")return "pt-PT";
  if(lang==="pt")return fallback==="pt-PT"?"pt-PT":"pt-BR";
  if(/^en(?:-|$)/.test(lang))return "en-US";
  return lang?"other":fallback==="pt-PT"?"pt-PT":"pt-BR";
}
const chromeLabels=Object.freeze({
 "pt-BR":{tools:"Transmitir, salvar e compartilhar",install:"Instalar",next:"Avançar"},
 "pt-PT":{tools:"Transmitir, guardar e partilhar",install:"Instalar",next:"Seguinte"},
 "en-US":{tools:"Cast, save, and share",install:"Install",next:"Next"}
});
function guide(os,browser,locale,app,uiLanguage=locale){
  const chromeWindows=os==="windows"&&browser==="chrome",ui=browserLanguage(uiLanguage,locale),prefix=app==="TLA Events"?"events-":"admin-";
  const matchingPhoto=key=>{
    const photo=chromeWindows&&ui!=="en-US"?(ui==="other"?null:photos[prefix+key+"-"+ui.toLowerCase()]):photos[prefix+key]||photos[key];
    return photo?.app===app&&(!chromeWindows||photo.captureLocale===ui)?photo:null;
  };
  const key=variants[os]?.[browser]||"unknown",[type,ref,sequence]=guides[key],pt=locale==="pt-PT";
  return {id:os+"-"+browser,kind:type,source:documentation[ref],reviewed:"2026-12-09",testedBrowser:os==="android"&&browser==="chrome"?"124.0.6367.219":os==="windows"?({chrome:"158.0.8127.89",edge:"158.0.4370.45"}[browser]||null):null,steps:sequence.split(" ").map(id=>{
    const v=steps[id],appName=app==="TLA Admin"&&["confirm","iosConfirm","edgeApps","home","desk","dock"].includes(id)?"TLA Events · Administração (TLA Admin)":app;
    let cue=cues[id][pt?1:0].replaceAll("{app}",app),description=v[pt?4:3].replaceAll("{app}",appName);
    const labels=chromeWindows?chromeLabels[ui]:null;
    if(labels&&id==="chromeTools"){cue=labels.tools;description=pt?"Abra «"+labels.tools+"». A designação pode variar com a versão do Chrome.":"Abra “"+labels.tools+"”. O nome pode variar com a versão do Chrome.";}
    if(labels&&id==="chromeMenu"){cue=labels.install+" "+app;description=pt?"Escolha «"+labels.install+"» junto ao nome do portal. Não confunda com a opção de criar um atalho.":"Escolha “"+labels.install+"” junto ao nome do portal. Não confunda com a opção de criar atalho.";}
    if(labels&&id==="confirm"){cue=app+" → "+labels.install;description=(pt?"Confirme o nome ":"Confira o nome ")+appName+". "+(pt?"Se surgir «":"Se aparecer “")+labels.next+(pt?"», selecione essa opção e depois «":"”, selecione essa opção e depois “")+labels.install+(pt?"».":"”.");}
    const publicSafari=os==="iphone"&&browser==="safari"&&app==="TLA Events";
    const photo=publicSafari&&id==="iosAdd"?matchingPhoto("iphone-safari-iosMore"):matchingPhoto(os+"-"+browser+"-"+id);
    const extraPhoto=chromeWindows&&id==="confirm"?matchingPhoto("windows-chrome-wizard"):os==="android"&&browser==="chrome"&&id==="chromeAndroid"?matchingPhoto("android-chrome-picker"):publicSafari&&id==="safariShare"?matchingPhoto("iphone-safari-classicShare"):publicSafari&&id==="iosAdd"?matchingPhoto("iphone-safari-iosAddBR"):null;
    return {id,glyph:v[0],cue,title:v[pt?2:1],description,extraPhoto,photo};
  })};
}
window.TLAInstallGuides=Object.freeze({osNames,browserNames,variants,guide,browserLanguage,captureLanguages,chromeLabels});
})();
