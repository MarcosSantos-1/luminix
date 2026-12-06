# TD-019 — Motor de marketing (ADR-048)

Registrado em 2026-12-05.

- **Chave definitiva:** a usada nos testes é temporária e foi colada em um chat: revogar. Produção
  está sem `OPENAI_API_KEY`.
- **Memória:** a composição roda na API (Fly 256 MB). Medido ~140 MB no processo local; não medido
  em produção sob carga. Se faltar, avaliar 512 MB (muda custo) antes de mais peças simultâneas.
- **Fila no processo:** uma peça por vez; com `auto_stop`, depende de o painel aberto consultar.
- **Banner:** é gerado e baixado, mas o app do cliente ainda não o exibe.
- **Armazenamento:** versões antigas de peças editadas ficam no R2; não há limpeza.
- **Exclusão de espaço:** as novas tabelas precisam entrar em qualquer rotina futura de remoção.
- **Qualidade:** faltam elementos recortados e sobrepostos (flores, produtos), referências de
  tatuagem/urbano e edição de posições. A revisão automática deixa passar sobreposições.
- **Preços da OpenAI:** tabela fixa em `engine/pricing.ts`; conferir ao trocar de modelo
  (`gpt-image-2` desliga em 2027-02-10 e não é usado).
