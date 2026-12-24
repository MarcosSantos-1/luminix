# TD-021 — Evolução das páginas públicas

> Numerada como TD-006 até 2026-12-19 (duplicava a TD-006 de mídia).

- Registrado: 2026-11-03
- Estado: aberto; não bloqueia preparação sem clientes reais
- Contexto: ADR-021

A API pública usa `no-store` e limite de 120 requisições/minuto por IP/processo. A web reutiliza a
projeção por slug e invalida após escrita, com expiração limitada pela janela de um minuto.
Antes de tráfego comercial, medir o cache e o compartilhamento de IP de saída entre visitantes,
definir limite distribuído e acrescentar métricas de disponibilidade e de invalidação sem dados pessoais.

A busca por nome (ADR-028, `GET /public/clinic-search`, 60/minuto) herda a mesma limitação: sem
`trustProxy`, quem chega pelo proxy do Fly ou pelo servidor da Vercel divide um único orçamento, e a
consulta varre as clínicas publicadas sem índice. Definir IP confiável do cliente e índice de
trigramas junto com o limite distribuído.

Também pendentes: editor de frases por categoria, edição de slug com redirects, fotos editoriais e testes browser autenticados de publicação completa.
A leitura e mutação da publicação já têm testes de integração SQL/HTTP e isolamento tenant.
Agendamento online e login privado são frentes próprias, não estão implementados por esta entrega.

2026-12-24: indexação liberada (ADR-021). Pendentes para escala: o sitemap é um arquivo só
(corta em 45 mil espaços; dividir com `generateSitemaps` antes disso), não traz `/servicos` nem
data de alteração, e o limite da API continua em memória por processo.
