# TD-019 — Motor de marketing (ADR-048)

Registrado em 2026-12-05.

- **Chave:** produção ligada em 2026-12-05 com a chave temporária de teste, a pedido do dono.
  Quando expirar, a criação falha com aviso até haver uma nova em `fly secrets`.
- **Memória (resolvida em 2026-12):** as máquinas passaram a 512 MB com swap (`fly.toml`). Texto
  original: a composição roda na API (Fly 256 MB). Medido ~140 MB no processo local; não medido
  em produção sob carga. Se faltar, avaliar 512 MB (muda custo) antes de mais peças simultâneas.
- **Fila no processo:** uma peça por vez; com `auto_stop`, depende de o painel aberto consultar.
- **Banner (resolvido):** a seção Banners do app publica os banners para as clientes.
- **Armazenamento:** versões antigas de peças editadas ficam no R2; não há limpeza.
- **Exclusão de espaço:** as novas tabelas precisam entrar em qualquer rotina futura de remoção.
- **Qualidade:** faltam elementos recortados e sobrepostos (flores, produtos), referências de
  tatuagem/urbano e edição de posições. A revisão automática deixa passar sobreposições.
- **Preços da OpenAI:** tabela fixa em `engine/pricing.ts`; conferir ao trocar de modelo
  (`gpt-image-2` desliga em 2027-02-10 e não é usado).
- **Limite mensal (2026-12-10):** 30 artes por mês por espaço (`MARKETING_CLINIC_MONTHLY_IMAGES`,
  padrão 30). Conta cada imagem gerada, inclusive cada formato de uma campanha e cada "refazer";
  textos e legendas não contam. O painel mostra o saldo no card "artes por mês".
