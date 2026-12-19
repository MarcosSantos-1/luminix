# Varredura de segurança e isolamento entre espaços (2026-12-19)

Escopo: API (`apps/api`), banco (182 migrations aplicadas do zero em PGlite), proxy do painel,
site, webhooks, dependências e a pasta fora do repositório. Revisão de código e do esquema final
do banco; não é teste de invasão. Os apps Android/iOS ficaram de fora.

## Resultado

**Não foi encontrado caminho para um espaço ver ou mudar dados de outro**, nem para uma cliente
ver dados de outra cliente. A proteção tem três camadas, e as três foram conferidas:

| Camada                     | Como protege                                                                                                                                                   | Conferido                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Papel do banco             | A API conecta como `luminix_api`, que só **lê** tabelas e recusa iniciar com papel privilegiado (`runtime-security.ts`).                                       | Todas as tabelas: só `SELECT` para `luminix_api`; escritas só por funções.                                                                       |
| RLS                        | Todas as tabelas com dados de espaço têm RLS **e** `FORCE`; sem `luminix.clinic_id` na transação, nada aparece.                                                | Teste `multi-tenant-core` ("enforces RLS on every tenant table…").                                                                               |
| Contexto da transação      | `withClinicTransaction` resolve o espaço no banco e autoriza pela membership (`authorize_staff_clinic`); o espaço enviado pelo navegador é só seleção.         | 403 para equipe de A em `/clinics/B/...` (`staff-authorization`, `onboarding`); 404 para cliente de A em `/client/spaces/B/...` (`client-area`). |
| Área da cliente            | O escopo vem de `client_clinic_scope(slug)` ligado à identidade; todas as consultas de agenda, pacotes, presentes e pagamentos filtram por `clinic_client_id`. | Leitura linha a linha de `modules/client/routes.ts`; funções `client_*` conferem `client_owns_record`.                                           |
| Funções `SECURITY DEFINER` | 386 funções; nenhuma executável por `PUBLIC` (exceto triggers). As que recebem `p_clinic` conferem o chamador **ou** são chamadas só com `tenant.clinicId`.    | Novo teste-catraca `tests/tenant-guards.test.ts` (abaixo).                                                                                       |
| Proxy do painel            | Lista fechada de caminhos (`[...rest]/route.ts`); o resto é 404.                                                                                               | Leitura do arquivo.                                                                                                                              |
| Webhooks                   | Stripe (assinatura `constructEvent`), Meta (HMAC `x-hub-signature-256`), Zapster/Uazapi (segredo comparado em tempo constante), timer interno (Bearer ≥ 32).   | Leitura de `billing`, `payments/online-checkout`, `whatsapp/cloud`, `whatsapp/routes`.                                                           |
| Sessão                     | Firebase com `verifyIdToken(token, true)` (sessão revogada não entra); limite por IP antes e por pessoa depois.                                                | `staff-session.ts`, `firebase/admin.ts`.                                                                                                         |

## Corrigido nesta varredura

- **Teste-catraca das funções do banco** (`apps/api/tests/tenant-guards.test.ts`): falha se
  aparecer função `SECURITY DEFINER` executável por todos, ou função nova que receba `p_clinic`
  sem conferir o chamador e sem justificativa revisada. A lista de 48 funções revisadas só pode
  diminuir.
- **Dependências:** atualizações de correção dentro das faixas (`fast-uri`, `brace-expansion`,
  `@grpc/grpc-js`, `fast-xml-parser`, `source-map-js`): de 59 para 40 alertas, nenhum crítico. Os
  restantes vêm do Expo (apps nativos) e de ferramentas de build.
- **Teste desatualizado** da prévia de cancelamento (prazo novo do commit `ecdaf29`).
- **Cópias antigas da API com `.env`** em `Luminix/.cache/api-deploy-check*` (setembro, 1,3 GB):
  enviadas para a Lixeira.
- **Arquivos duplicados na raiz** (`app.json` vazio do Expo, cópia de `google-services.json`)
  enviados para a Lixeira; backups com dados de clientes reunidos em `../_privado/backups/`.

## Aberto (registrado, sem risco imediato)

1. **Funções que confiam em `p_clinic`** (48, lista no teste): hoje seguras porque a API sempre
   passa o espaço autorizado. Defesa extra (conferir `current_clinic_id()` também no banco) fica
   na [TD-022](../technical-debt/TD-022-FUNCOES-DEFINER-CONFIAM-NO-ESPACO.md): mexe em funções
   usadas por workers sem contexto de espaço, então não entra às vésperas da entrega.
2. **Webhook da Zapster com o segredo no endereço** — **resolvido no mesmo dia:** endereço
   trocado (o antigo, que estava escrito em `zapster-webhook.sh`, agora recebe 401) e o registro
   antigo apagado da Zapster. O script virou a ferramenta de troca e não guarda segredo. Continua
   o desenho de segredo no caminho (ADR-052 prevê a API oficial com assinatura).
3. **Um banco só para testes e produção** (TD-003) — continua o principal risco antes de
   clientes reais. A clínica da mãe do dono é o primeiro uso real: a partir dela, scripts de
   teste não devem rodar no banco principal.
4. **Limite de requisições em memória por máquina** (TD-016, TD-021).
5. **`Content-Security-Policy` de scripts** no painel e no site: só `frame-ancestors` hoje. Ligar
   em modo "report-only" primeiro, porque Stripe incorporado e login do Firebase carregam scripts
   de fora.
6. **Teste lento sob carga:** `marketing-engine` ("counts one creative per campaign…") estoura os
   5 s quando a suíte inteira roda em paralelo; passa sozinho.

## Como repetir

```bash
pnpm --filter @luminix/api exec vitest run tests/tenant-guards.test.ts tests/multi-tenant-core.test.ts tests/staff-authorization.test.ts tests/client-area.test.ts
pnpm audit --prod
```
