# ADR-056 — O espaço funciona sem a Stripe enquanto o cadastro não é enviado

Status:
Accepted (substitui o ponto "Cadastro do espaço segue com a Stripe em análise" da
[ADR-041 — Situação da conta Stripe](ADR-041-SITUACAO-DA-CONTA-STRIPE-E-PROXIMOS-PASSOS.md))

Data:
2026-12-19

## Contexto

Quem escolhia "Pagamentos no app" no cadastro só conseguia concluir depois de enviar o formulário
da Stripe sem pendências. O cadastro da Stripe pede CNPJ/CPF, documento e conta bancária, e às
vezes trava (documento recusado, dado faltando, Stripe fora do ar). Nesse tempo a dona ficava sem
usar o Luminix, ou precisava voltar e trocar para "Receber fora do app" sem entender por quê.

Em tempo de uso o sistema já se protegia: as clientes só veem Pix/cartão pelo app quando a conta
está aprovada (`luminix.clinic_online_ready`), pacotes e sinal caem para o pagamento no espaço
(`package_payment_options`, `service_requires_deposit`) e a cobrança confere a Stripe na hora.

## Decisão

1. **A Stripe nunca segura o cadastro.** As etapas salvam sem consultar a Stripe. Na conclusão,
   a API confere a conta (`stripeStillPending` em `modules/clinics/routes.ts`):
   - **cadastro enviado sem pendências** (em análise ou aprovado): segue como na ADR-041, com o
     pagamento pelo app escolhido; as clientes só veem Pix/cartão depois da aprovação;
   - **ainda preenchendo, sem conta ou Stripe indisponível:** o espaço é criado **sem pagamentos
     pelo app** (`set_in_app_payments(false)` e pacotes `clinic_only`, na mesma transação da
     conclusão). A resposta traz `inAppWaitingStripe: true` e o painel mostra um aviso na conclusão.
2. **Mesmo comportamento de Recebimentos.** Financeiro → Recebimentos já salvava assim quando a
   Stripe não tinha o cadastro (`waiting`). Depois de enviar o formulário, a dona liga
   "Pagamentos no app" lá. A regra do banco continua: só liga com cadastro enviado
   (`set_in_app_payments` exige `submitted_at`).
3. **Lembrete no painel:** aviso `connect-filling` ("Falta terminar o cadastro na Stripe") quando
   existe conta Stripe ainda em preenchimento. Ele leva a Recebimentos, que abre com "Receber fora
   do app" marcado; o texto do aviso pede para escolher "Pagamentos no app" e terminar o cadastro.
   Quem escolheu pagar pelo app mas nunca abriu a Stripe (sem conta) só vê o aviso da conclusão. Os demais avisos da ADR-041 continuam (em análise,
   pediu informação, não aprovado, aprovado → "ligar o pagamento pelo app").
4. **Sinal:** sem pagamento pelo app e sem chave Pix, o sinal não é cobrado (regra já existente de
   `service_requires_deposit`). O texto do cadastro avisa; a chave Pix pode ser informada em
   Recebimentos.

## Alternativas consideradas

- **Guardar "pagamento pelo app" ligado e esperar a aprovação.** Ligaria sozinho quando a Stripe
  aprovasse, mas quebraria a regra do banco (ligado só com cadastro enviado) e deixaria a tela de
  Recebimentos mostrando "ligado" sem estar.
- **Continuar bloqueando.** É o problema que motivou a decisão.

## Motivo

Uma regra só, a mesma de Recebimentos; nenhuma migration; o banco continua garantindo que o
pagamento pelo app só liga com o cadastro enviado.

## Consequências positivas

- A dona usa agenda, clientes, site e WhatsApp desde o primeiro dia.
- Nenhum caminho novo de cobrança: com a Stripe pendente nada é cobrado pelo app.

## Consequências negativas

- A escolha "Pagamentos no app" do cadastro precisa ser refeita em Recebimentos depois que a
  Stripe receber o formulário (o aviso do painel leva até lá).

## Riscos

- Durante a publicação, painel novo com API antiga mostra o erro antigo: publicar a API (Fly)
  antes do painel (Vercel).

## Quando revisar esta decisão

Se a maioria das donas esquecer de ligar o pagamento pelo app depois da aprovação, ligar
automaticamente quando a Stripe aprovar (com e-mail avisando).

## Referências

- ADR-016, ADR-040, ADR-041, ADR-042.
- Testes: `apps/api/tests/onboarding.test.ts` ("never blocks the setup on Stripe…", "keeps
  payments in the app for a sign-up Stripe is reviewing…"), `apps/api/tests/connect-status.test.ts`.
