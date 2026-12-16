# ADR-049 — Presente de pacote

Status: Accepted (migration 0106, rotas `/client/spaces/:slug/gifts*`, `/client/gift-links/*`,
`/client/spaces/:slug/my-packages`, páginas `/presente/[token]` e `/cliente/presentes`, tela
`presentes` do app)

Data: 2026-12-06

## Contexto

A cliente quer comprar um pacote e dar de presente. A pessoa presenteada precisa se cadastrar no
Luminix para usar. O envio de WhatsApp pelo Luminix para números do Brasil continua bloqueado
(verificação da empresa na Meta pendente), e uma mensagem de um número desconhecido falando de
"presente grátis" parece golpe.

## Decisão

- **A própria compradora envia o link**, pela conversa que já tem com a pessoa ("Enviar pelo
  WhatsApp", compartilhar do celular ou copiar). O Luminix monta o texto e uma **prévia bonita**:
  `app/presente/[token]/opengraph-image.tsx` desenha a imagem que o WhatsApp mostra (cores do
  espaço, nome de quem ganha, o que tem no pacote, quem deu). Não depende da API da Meta.
- Compra **à vista pelo app** (Pix ou cartão, na conta Connect do espaço), só quando o espaço vende
  pacotes pelo app (`package_payment_options.app`). O valor é o do catálogo. Só webhook assinado
  marca pago (`apply_gift_payment`, chamado quando a sessão não é de um atendimento). O dinheiro
  entra no Financeiro como "Presente pelo app · Ana para Bia" (categoria Pacotes).
- Pago, o link vale **90 dias**. Quem abre vê o presente sem login. Para resgatar entra ou cria
  conta; o resgate vincula a pessoa ao espaço (se ainda não for cliente) e cria o pacote dela já
  pago (`client_packages.gift_id`, pagamento ligado à mesma receita). Uso único; a compradora não
  resgata o próprio link.
- A compradora pode **gerar um link novo** (o anterior para de funcionar; o prazo vai a pelo menos
  30 dias) e **ficar com o pacote** enquanto ninguém resgatou, inclusive depois dos 90 dias.
- Ao resgatar, a compradora recebe push "Seu presente foi resgatado". A página marca quando o link
  foi aberto por uma pessoa (a prévia do WhatsApp não conta).
- **Pacote próprio agendável**: a cliente agenda sessões de um pacote que já tem
  (`ownedPackageId`, `client_use_own_package`): a visita fica sem custo e usa uma sessão. Vale para
  presentes e para qualquer pacote dela. "Seus pacotes" aparece em Serviços (site e app).
- O link fica guardado em texto (`link_token`) porque a compradora precisa reenviá-lo. Ele só dá
  direito a resgatar, uma vez, um pacote já pago daquele espaço; `luminix_api` não lê a coluna.

## Tratamento avulso (migration 0107)

- Além de pacotes, a cliente presenteia um **serviço de preço fixo**, pelo preço do dia (promoção
  incluída), com as mesmas regras de pagamento, link e resgate. Resgatado, vira um pacote de uma
  sessão já paga (`client_packages` sem `package_id`), agendado sem cobrança em "Seus pacotes".
- Validade do tratamento de presente: **6 meses a partir do resgate** (migration 0113, decisão do
  dono em 2026-12-07). Pacotes seguem a validade definida no pacote.

## Acompanhamento (migration 0111)

- A compradora vê se quem ganhou já agendou ("agendou para 12/12 às 10:00"), quantas sessões usou
  e a validade, e recebe push quando a pessoa agenda. Sessão cancelada volta ao presente (só contam
  agendadas, confirmadas, feitas e faltas) enquanto o pacote estiver na validade.
- Depois de resgatar, a página do presente confirma ("Pronto! O presente é seu") e leva a
  "Seus pacotes" para agendar.

## Consequências

- Estorno de presente não tem botão: a equipe estorna pela Stripe e cancela o pacote à mão.
- Envio pelo Luminix (a compradora digita o número e escolhe dia e hora) fica para quando o CNPJ e a
  verificação da Meta saírem, como opção extra.
- O app abre o link do presente no site; o resgate acontece no site e o pacote aparece no app.

## Presente por Pix direto (2026-12-16, migration 0169)

Para o espaço sem pagamento pelo app. A gestora liga em Financeiro → Recebimentos (exige chave
Pix). A compradora recebe o código copia e cola e toca em "Já paguei"; a equipe confirma no painel
ou respondendo `RECEBI <referência>` no WhatsApp. Só a confirmação libera o link e lança a entrada.
Pedido sem aviso expira em 24 h; com aviso, não expira sozinho. O app nativo ainda não oferece
esta forma de pagamento.

Aviso à gestora: modelo `presente_informado` (Utilidade, Português BR; variáveis: compradora,
presente, para quem, valor, referência). Enquanto a Meta não aprovar, sai em texto livre pelo
número de suporte. Corpo proposto:

```
🎁 *Presente pago por Pix*

{{1}} informou o pagamento de um presente.

Presente: {{2}}
Para: {{3}}
Valor: {{4}}
Referência: {{5}}

Confira na sua conta. Depois responda RECEBI ou NAO RECEBI seguido da referência.
```

## Ligado por padrão (0172)

`booking_policies.gift_pix` é a escolha do espaço: vazio segue o padrão (ligado com pacotes pagos pelo app, ou com sinal e chave Pix), `true`/`false` é o que a gestora marcou. Desligado vale também para o pagamento pela Stripe. O cartão fica em Recebimentos (passo Sinal) e em Configurações → Sinal.
