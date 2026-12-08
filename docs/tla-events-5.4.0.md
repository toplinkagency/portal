# TLA Events 5.4.0

## Alterações

A gestão rápida reúne estado, controlo e ação na mesma secção. Os botões de grupos conservam o nome completo para leitores de ecrã. As categorias apresentadas têm lugares configurados. Os contadores de categoria consideram os grupos abertos e a ativação geral das inscrições. A linha Sponsor abre os controlos individuais quando há vários patrocinadores. Os controlos utilizam os pedidos autenticados e as confirmações existentes. As setas dos accordions indicam a expansão. Os botões administrativos partilham dimensões, foco, iconografia e cores por tipo de ação.

O catálogo, a página de evento, o Admin e a recuperação de palavra-passe partilham uma camada fixa CSS com centro escuro. O navegador escolhe um WebP segundo a largura e a orientação. Os gradientes funcionam se o pedido de imagem falhar. O PNG anterior, de 4 436 337 bytes, está preservado no histórico da versão 5.3.0.

| Recurso | Dimensões | Bytes |
|---|---:|---:|
| Desktop | 2560 × 1440 | 23 542 |
| Tablet | 1536 × 2048 | 20 600 |
| Telemóvel | 1080 × 1920 | 14 384 |

## Inscrição e lista de espera

O componente público apresenta os dados da submissão aceite e a posição devolvida pelo servidor. O comprovativo de inscrição distingue a aprovação da reserva provisória e mostra os horários de Brasília e do participante. O comprovativo da fila apresenta a posição global, a categoria e o patrocinador. Um contacto consentido aparece como «WhatsApp informado». O botão do grupo abre apenas um endereço HTTPS de convite configurado para o evento. O participante pode fechar e reabrir o comprovativo sem reenviar o formulário.

A Web Audio API sintetiza tons originais de baixo volume, com ataque e queda graduais. O gesto de submissão prepara o contexto de áudio. O resultado definitivo e visível consome a única oportunidade de reprodução dessa tentativa. Reabertura, consulta, atualização de vagas e recarregamento são silenciosos. A preferência de som é local e pode ser alterada antes do envio.

| Resultado | Duração | Ficheiros de áudio transferidos |
|---|---:|---:|
| Confirmado | 710 ms | 0 |
| Pendente | 490 ms | 0 |
| Lista de espera | 610 ms | 0 |
| Erro de submissão | 250 ms | 0 |

## Comparação visual

Cada par mostra a versão 5.3.0 à esquerda e a 5.4.0 à direita. As capturas usam eventos e participantes de teste. Na gestão rápida, a simulação carrega os controlos do Admin e as folhas de estilo da aplicação. Os ficheiros WebP desta documentação ficam fora dos recursos publicados no Pages.

| Ecrã | Telemóvel, 390 px | Desktop, 1440 px |
|---|---|---|
| Gestão rápida | [Ver comparação](tla-events-5.4/admin-390.webp) | [Ver comparação](tla-events-5.4/admin-1440.webp) |
| Inscrição confirmada | [Ver comparação](tla-events-5.4/confirmed-390.webp) | [Ver comparação](tla-events-5.4/confirmed-1440.webp) |
| Inscrição pendente | [Ver comparação](tla-events-5.4/pending-390.webp) | [Ver comparação](tla-events-5.4/pending-1440.webp) |
| Lista de espera | [Ver comparação](tla-events-5.4/waiting-390.webp) | [Ver comparação](tla-events-5.4/waiting-1440.webp) |

## Ficheiros e validação

- `events/tla-admin-controls.js` e `.css` definem as variantes e ícones dos controlos. `tla-v42-admin.js` e `tla-v498-layout.js` apresentam os contadores, os estados e as ações de grupo e patrocinador.
- `events/tla-result.js` e `.css` implementam os comprovativos, a navegação por foco, a preferência de som e os quatro efeitos. `index.html` e `tla-v47-waitlist.js` acionam o componente após o pedido.
- `events/tla-backdrop.css`, os três WebP e `tla-theme.css` controlam o fundo. `admin.html`, `index.html`, `reset-password.html`, os manifestos de versão e as referências aos scripts usam a versão 5.4.0.
- `tests/visual-feedback-browser.cjs` cobre os fluxos públicos, dados retornados, seletor de grupo, privacidade, preferência de áudio, áudio bloqueado, falha de ligação ao serviço, duplicados, reabertura e ação por patrocinador. A gestão é exercitada de 320 a 3840 px. O Browser Layout QA executa os testes nos motores Chromium, Firefox e WebKit e nos canais Chrome e Edge para Windows. Os cenários preexistentes continuam a exercer a instalação e atualização da PWA.
- Os controlos mantêm as verificações de permissões e as relações do evento nos RPC existentes. A versão não exige migração. Os nomes do participante e do patrocinador são escritos como texto. O cliente apresenta a posição devolvida pelo servidor e mantém o telefone fora do comprovativo.
- Playwright WebKit e a emulação móvel exercitam o motor e o layout. O modo silencioso do dispositivo, os altifalantes físicos e o VoiceOver real exigem validação em equipamento. O fluxo visual continua disponível quando o browser bloqueia o áudio.

## Recuperação

Reverter o commit da versão 5.4.0 em Git, executar os workflows da revisão de reversão e publicá-la pelo fluxo habitual do Pages. O build recompõe as páginas, o manifesto de versão e os recursos identificados pelo conteúdo, incluindo o fundo anterior. Confirmar no catálogo, no Admin e numa aplicação instalada que o identificador do build foi atualizado. As inscrições, a posição da fila, os contactos e os estados de pagamento permanecem na base de dados durante a reversão.

