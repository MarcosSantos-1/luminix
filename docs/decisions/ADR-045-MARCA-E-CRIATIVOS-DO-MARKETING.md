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
- Admin: página Marketing com abas **Hoje**, **Calendário**, **Criativos**, **Campanhas** (promoções
  e campanhas prontas) e **Marca** (`apps/admin/components/manager/business/marketing-*.tsx`,
  `marketing.css`).
  Rotas liberadas no proxy fechado do admin.

## Consequências

- A IA, quando integrada, monta o contexto a partir de `marketing_brand` + vitrine + catálogo e
  grava resultados em `marketing_creatives` com `source = 'ai'` e `status = 'draft'`, para aprovação.
- Destaques guardam nomes de serviço, não IDs: um serviço renomeado precisa ser escolhido de novo.
- Depois do tour, enquanto não houver marca salva, a aba Hoje mostra um convite (sem abrir janela
  sozinho) para a configuração curta. Nome de
  divulgação, tipo do espaço, cor, informações e logo exclusivo são substituições opcionais sob
  `marca.*` em `marketing_brand.variables`. O logo exclusivo é um item privado da pasta Marketing.
- **Criar com IA** (`marketing-ai.tsx`) é vitrine (2026-12-02): sugestões vêm de modelos fixos no
  navegador, com aviso de demonstração na tela. Nada é salvo sem passar pelo editor. A integração
  real substitui `samples()` e deve remover o aviso.
- Hoje, Calendário e Campanhas oferecem geração por data e campanhas com modelos locais. `POST marketing/plan`
  salva os criativos e os respectivos posts em uma transação por clínica. Cada peça tem um ID estável
  para repetir a mesma solicitação. A arte dos modelos pode ser renderizada novamente pelas
  variáveis `arte.*`, sem chamada externa. Promoções podem iniciar uma divulgação preenchida.
- Antes e depois monta as duas fotos selecionadas no navegador e salva somente o resultado na
  pasta privada Marketing, após confirmação da autorização pela equipe. Integração com o álbum
  da cliente, geração por IA e publicação em redes sociais são evoluções separadas.
