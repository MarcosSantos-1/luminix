# ADR-032 — Anamnese pela equipe, pacotes de sessões e aparelhos alugados

Status: Accepted

Data: 2026-11-18

## Contexto

A ficha de anamnese só podia ser preenchida pela cliente (ADR-030). Espaços vendem pacotes de
sessões e alugam aparelhos por dia (laser, ultrassom microfocado), mas o sistema não sabia de
nenhum dos dois: o cadastro inicial só guardava o nome do aparelho ligado aos serviços.

## Decisão

- **Anamnese pela equipe:** mesmo roteiro de `packages/contracts/src/anamnesis.ts`, sem a etapa de
  foto (a foto da ficha já existe no admin). A migration 0056 guarda as respostas da equipe em
  `staff_anamneses`, isoladas por clínica. A ficha da conta e as respostas enviadas pela cliente
  ao espaço continuam independentes. A leitura da equipe prioriza a versão clínica e usa a
  ficha autorizada anterior quando ela ainda não existe. A lista expõe nível, data e autoria.
  Ler respostas e gravar a versão clínica exigem `client:manage`. O atalho fica no Resumo e em Dados.
- **Pacotes:** catálogo `service_packages` (um serviço, 2–100 sessões, preço, validade opcional).
  A venda (`client_packages`) copia nome, sessões e preço, e pode lançar a receita no Financeiro
  na mesma transação (`finance:manage`). Cada agendamento ligado (`appointments.client_package_id`)
  usa uma sessão e fica com preço 0. Sessão usada = agendada, confirmada, concluída ou falta;
  cancelamento devolve a sessão. `use_client_package` trava a linha do pacote e confere cliente,
  serviço, validade e saldo.
- **Aparelhos alugados:** `resources` (tipo `equipment`) ganha fornecedor, custo de costume e
  status; `resource_rentals` guarda períodos de até 62 dias com custo opcional e a despesa
  lançada no Financeiro. A agenda usa os períodos de aluguel dos aparelhos ativos ligados ao serviço.
  Equipe e clientes só podem marcar ou remarcar quando as datas de toda a visita estão cobertas.
  Serviços com liberação manual sem aparelho ou sem aluguel ficam indisponíveis.
  A mesma verificação cobre todos os tratamentos de um combo e ocorre na gravação do agendamento.
  Remover um aluguel anula a despesa ligada quando a pessoa pode mexer no Financeiro.
- **Admin:** Serviços em abas (Serviços, Pacotes, Aparelhos alugados), pausados visíveis e
  esmaecidos com "Despausar", "Novo serviço" em etapas e tabela de preços em PDF (página de
  impressão), Excel (`lib/xlsx.ts`, sem dependência) ou texto para WhatsApp. Promoções passam
  para Marketing; Serviços mostra uma faixa com atalhos.

## Consequências

- Migration 0042 é aditiva; novas tabelas com RLS + FORCE, auditoria e trava de tenant.
- Pendências em [TD-014](../technical-debt/TD-014-ANAMNESE-PACOTES-E-APARELHOS.md).

A ficha da cliente concentra os pacotes vendidos em Histórico, junto dos atendimentos,
remarcações, cancelamentos e sessões associadas. A venda é registrada em Serviços → Pacotes.

## Revisão 2026-11-22 — pagamento do pacote, progresso e voucher de serviço (migration 0060)

- **Pagamento:** na venda escolhe-se `payment_plan` = pago agora, a cada sessão ("pedalada") ou
  depois. Cada parcela é uma receita no Financeiro ligada ao pacote em
  `client_package_payments`; saldo = preço − parcelas ativas (nunca passa do preço).
  `POST client-packages/:id/payments` exige `finance:manage`.
- **Primeira sessão com saldo:** quem tem acesso ao Financeiro confirma se o pacote será pago à vista,
  parcelado ou por sessão. O lançamento registra o valor efetivamente recebido. Pagamentos por
  sessão usam a fração acumulada arredondada para baixo em centavos até cada visita, de modo que
  a última sessão completa o preço exato. Para pacotes parcelados, o Financeiro mostra o saldo e
  aceita recebimentos parciais informados pela equipe. A alteração do plano e a conclusão da
  primeira sessão são gravadas na mesma transação (migration 0076).
- **Progresso:** a lista de pacotes da cliente devolve as visitas em ordem (1/N, 2/N…). Ao
  agendar, os pacotes ativos aparecem antes dos serviços com uma barrinha por sessão (feita,
  marcada, falta, livre), o valor pago/restante e "Receber R$ X".
- **Combo:** o número de sessões vale para o combo inteiro (cada visita faz todos os
  tratamentos), escolhido na etapa 3 do "Novo pacote".
- **Voucher "Serviço grátis":** `discount_type = 'service'` com `service_id`; só serve para
  aquele serviço e zera o preço do atendimento.

## Revisão 2026-12-17 — ficha espelhada entre a equipe e a cliente (migration 0176)

- **Uma ficha, dois lados:** a ficha da equipe (`staff_anamneses`) e a da cliente (própria do espaço
  ou da conta) se encontram. Ao vincular a conta (convite, link do horário, escolha de compartilhar)
  e a cada salvamento da equipe, o que a equipe respondeu chega ao que a cliente lê
  (`sync_staff_anamnesis_to_client`). Ficha própria do espaço: vale a resposta mais nova de cada
  pergunta (`merge_anamnesis`). Ficha compartilhada (da conta): a equipe só preenche o que ainda
  não foi respondido (`fill_anamnesis`), nunca muda uma resposta da cliente. A equipe também vê o
  que a cliente respondeu depois (`clinic_client_anamnesis_record`).
- **Foto opcional para a equipe:** vai em `staff_anamneses.photo_data` e acompanha a ficha quando
  a cliente vincula a conta. Sem foto, a área do cliente pede só ela (`normalizeRecord` aceita
  ficha versão 2 sem foto).
- **Cadastro completo numa só chamada:** `POST /clinics/:id/clients` aceita `anamnesis`; ou o
  cliente e a ficha existem, ou nenhum dos dois. Sexo e nascimento da ficha viram os do cadastro e
  não são perguntados de novo.
- **Mensagem de boas-vindas:** o texto livre diz se a ficha já está completa ou o que falta; o modelo
  aprovado do número oficial não muda.

## Revisão 2026-12-17 — ficha da equipe opcional e parcial (migration 0177)

A ficha preenchida pela gestora deixa de exigir sexo, nascimento e todas as perguntas: tudo é
opcional e o que foi respondido é mantido (`staff_save_client_anamnesis` só valida o que vier).
Sexo, nascimento e CPF ficam no cadastro e chegam à área do cliente já preenchidos
(`client_known_identity`); o espelhamento da 0176 faz a cliente responder apenas o que faltou. Respostas
de saúde ainda exigem a confirmação da cliente (`consent`), dados de cadastro não. Os modais de
"Adicionar cliente" só fecham pelo X ou por Cancelar (`QuickModal locked`).
