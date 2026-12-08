# ADR-053 — Publicação no Instagram do espaço

- Data: 2026-12-08
- Estado: primeira etapa implementada (conectar e publicar agora); falta configurar o app na Meta

## Decisão

- **Instagram API com Login do Instagram** (`instagram_business_basic` e
  `instagram_business_content_publish`). Não exige Página do Facebook. Só contas Comercial ou de
  Criador de conteúdo.
- A volta do Instagram cai no painel (`/instagram/retorno`), autenticado. O `state` é assinado
  para o espaço e a pessoa que começou, e vale 15 minutos.
- O acesso da conta fica na `instagram_connections` cifrado (AES-256-GCM) com
  `INSTAGRAM_TOKEN_KEY`, que não está no banco. Trocar a chave exige reconectar. O acesso dura 60
  dias e é renovado ao publicar nos últimos 15.
- Publicar é sempre um toque de quem tem `marketing:manage`: feed (com legenda) ou stories (sem
  legenda, limite da API). Usa o `final.jpg` da peça por URL assinada de 15 minutos. Banner do app
  não é publicado, e peça no formato story não vai para o feed.
- Cada pedido é reservado em `instagram_publications` antes da chamada. Sem resposta na
  publicação, fica `sending` e a pessoa é avisada para conferir o perfil.

## Configuração

`INSTAGRAM_APP_ID` e `INSTAGRAM_APP_SECRET` (os do produto Instagram no app da Meta),
`INSTAGRAM_TOKEN_KEY` (32+ caracteres) e `ADMIN_APP_ORIGIN`. Na Meta, cadastrar a URI de
redirecionamento `<ADMIN_APP_ORIGIN>/instagram/retorno`. Sem as variáveis, o painel mostra que a
ligação ainda não foi liberada.

## Pendente

- Análise do app pela Meta para contas de clientes (antes disso, só contas com papel no app).
  Pede política de privacidade, vídeo de demonstração e endereços de desautorização e exclusão
  de dados.
- Agendar a publicação e gerar a peça do dia (precisa de fila e máquina sempre ligada).
- Apagar a conexão na exclusão do espaço e renovar o acesso de contas paradas.
