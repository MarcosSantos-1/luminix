# ADR-047 — Exclusão de conta da cliente e ficha ao adicionar um espaço

Data: 2026-12-05. Estado: aceito (app cliente, área web da cliente e API).

## Dados ao adicionar um espaço

- Nome, celular e e-mail fazem parte do cadastro: todo espaço adicionado recebe, sem pergunta.
- A pergunta "usar minha ficha ou preencher outra" só aparece quando a conta tem ficha com
  histórico de saúde (nível II ou III). Com só a ficha básica (ou nenhuma), há uma única ação:
  informar os dados ao espaço, aproveitando o que já foi respondido na conta.

## Exclusão de conta

Exigida pela App Store (5.1.1(v)) e prevista na LGPD (art. 18). Feita no app, com nova
confirmação de identidade (token com `auth_time` de até 10 minutos).

- Horários futuros são cancelados. Dinheiro pago pelo app segue a mesma regra de qualquer
  cancelamento da cliente (dentro do prazo volta inteiro; fora, vale a retenção congelada no
  pagamento). Excluir a conta não é atalho para fugir da regra.
- Sinal em Pix direto ao espaço e sessões de pacote não são estornados pelo app: a tela avisa antes.
- Apagados: perfil, fichas (conta, espaço e a preenchida pela equipe), foto, contatos, endereço
  de atendimento em casa, cartões salvos (também no Stripe) e inscrições de push.
- Mantidos: atendimentos e lançamentos financeiros, ligados a um registro "Conta excluída"
  (obrigação fiscal do espaço; LGPD art. 16, I).
- Quem também administra um espaço mantém o login: só a parte de cliente é apagada.

## Pendências

- Fotos da cliente na biblioteca do espaço vão para a lixeira e perdem o vínculo, mas os arquivos
  continuam no bucket privado até existir expurgo da lixeira.
- Revogar o token do Sign in with Apple quando o login Apple for configurado.
- Não existe plano/assinatura da cliente hoje. Quando existir: cancelar a renovação na exclusão,
  informar até quando o período pago vale e, se vendido pela Apple, orientar o cancelamento lá.
- Termos/política de privacidade do site devem descrever o que é apagado e o que fica.
