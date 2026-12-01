# ADR-045 — Memória da marca e biblioteca de criativos (Marketing)

Status: adotada (2026-12-01). Migration `0088_marketing_brand_and_creatives.sql`.

## Contexto

O Marketing tinha calendário de postagens, ideias prontas, promoções e listas de aniversariantes e
clientes sumidas. Para a IA de marketing (artes, legendas, calendário e publicação no Instagram com
aprovação) é preciso um lugar para:

1. o que a IA precisa saber para criar no estilo do espaço;
2. guardar o que foi criado (por ela ou pela equipe): arte, legenda, hashtags, prompt e variáveis.

Tudo isso precisa funcionar à mão desde já; a IA passa a preencher e ler os mesmos campos.

## Decisão

- **`luminix.marketing_brand`** (uma linha por espaço): tom de voz, público, palavras que usa e
  que evita, hashtags fixas, serviços em destaque (nomes), regras e `variables` (objeto chave → texto,
  até 40). Logo, cores e fotos continuam vindo da vitrine e não são duplicados.
- **`luminix.marketing_creatives`**: título, tipo (`image`, `carousel`, `video`, `story`, `text`),
  origem (`manual` | `ai`, fixa depois de criada), situação (`draft`, `approved`, `published`,
  `archived`), legenda (≤ 2200), hashtags, prompt da arte (≤ 4000), anotações, `variables` da
  geração, foto do acervo opcional e post do calendário opcional. Remover o post mantém o criativo
  (`ON DELETE SET NULL (post_id)`).
- Escrita só por `save_marketing_brand` e `save_marketing_creative` (SECURITY DEFINER), que exigem
  `marketing:manage` e validam listas e variáveis; leitura por `client:read`, como a página.
  RLS por clínica, `prevent_tenant_move` e `audit_change` como nas demais tabelas.
- Admin: página Marketing com abas **Hoje**, **Calendário**, **Criativos**, **Promoções** e
  **Marca e IA** (`apps/admin/components/manager/business/marketing-*.tsx`, `marketing.css`).
  Rotas liberadas no proxy fechado do admin.

## Consequências

- A IA, quando integrada, monta o contexto a partir de `marketing_brand` + vitrine + catálogo e
  grava resultados em `marketing_creatives` com `source = 'ai'` e `status = 'draft'`, para aprovação.
- Destaques guardam nomes de serviço, não IDs: um serviço renomeado precisa ser escolhido de novo.
- Ainda não há upload/seleção de arte no editor de criativos (o campo `mediaItemId` já existe e a
  API devolve a URL assinada); entra junto com a geração de imagens.
