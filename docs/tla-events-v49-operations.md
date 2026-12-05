# TLA Events V4.9 — Premium UI, Media Assets e Layout QA

## Visão pública

- **Grupos e disponibilidade:** círculos de ocupação separados por TLA (roxo), Sponsor (azul), Público (teal); preservam os valores de vagas **livres/total** e estado textual.
- `0/0` é uma categoria **sem vagas configuradas** (cinzento), não uma categoria esgotada. `0/3` significa 3 vagas ocupadas e o círculo completo; `5/5` significa 5 vagas livres e o círculo vazio.
- O banner quadrado aparece **só no catálogo** de eventos, nunca na vista detalhada `?slug=...`.
- A mascote NEO alterna por visita/contexto (`catalog` e `event`), preservando os PNGs originais, transparência e proporção. Se a imagem ainda não estiver publicada, mantém o recurso anterior do site.

## Painel de Administração

- Há **apenas um botão** para Gerir/Recolher evento, seguido de Ver página pública.
- `Definições avançadas · Todos os grupos` surge imediatamente **depois da barra superior**.
- `Overview lotação` surge após as definições avançadas, fechado por defeito. Exibe total do evento e por grupo, distribuindo vagas ocupadas, disponíveis e bloqueadas. Apenas inscrição `pending` ou `confirmed` ocupa uma vaga.
- `Banner square do evento` aparece depois do Overview: upload PNG/JPG/WebP de 600–4096 px, 1:1, até 5 MB; remoção e atualização com auditoria. Administradores com acesso ao evento podem fazer upload.
- `Mascote NEO · Poses originais`, visível apenas ao Super Administrador, permite **importar o ZIP de 12 PNGs original diretamente no navegador** ou selecionar os 12 PNGs extraídos. Os ficheiros são verificados (integridade ZIP CRC32, formato PNG, dimensões, tamanho) e enviados sem transformação.

## Publicação inicial das poses

**Os PNGs fornecidos no chat não são transferidos automaticamente para o GitHub/Supabase.** O armazenamento, as permissões e o formulário de importação estão preparados. Para completar a publicação inicial:

1. Entrar no painel Admin como **Super Administrador**.
2. Expandir `Mascote NEO · Poses originais`.
3. Escolher o ZIP `POSES PNG.zip` originalmente enviado.
4. Selecionar `Validar e publicar poses NEO` e confirmar.
5. Confirmar `12 poses originais publicadas com sucesso`, depois abrir o catálogo e um evento numa nova visita.

Os arquivos mantêm os bytes PNG originais. A importação usa a API de Storage no browser, com autenticação e RLS, sem expor chaves de serviço na página pública.

## Segurança / armazenamento

- Bucket público `tla-event-banners`: leitura pública de imagens, escrita/remoção apenas por organizadores autorizados do evento; caminhos `<uuid-evento>/<uuid-ficheiro>.png|jpg|webp`.
- Bucket público `tla-neo-poses`: nomes aprovados em allowlist; escrita só do Super Admin ativo.
- Funções de media/lotação `SECURITY DEFINER` validam permissões e têm execução anónima revogada.
- Nova coluna `events.event_banner_path` integrada na RPC de catálogo.
- Mudanças ao banner ficam no histórico `audit_logs`.

## Testes

- SQL com `BEGIN ... ROLLBACK`: ocupação por categoria, bloqueios, catálogo, permissões e rejeição de acessos não autorizados.
- Node 24: `node --test tests/tla-v49.test.cjs` e testes legados.
- CI Chromium: screenshots e validação de overflow em 1440, 768, 390 e 320 px; vista do catálogo e do evento; estrutura Admin; importação ZIP simulada com cliente Storage mockado.
- Dados de produção não são alterados pelos testes. Testes com mocks não substituem uma verificação manual final no dispositivo real.
