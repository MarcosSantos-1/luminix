# ADR-050 — Convite da ficha para o app

Status: Accepted (migration 0112, `POST /clinics/:id/clients/:clientId/invite`,
`/client/invites/:token`, página `/convite/[token]`, ações no "Adicionar cliente" e na ficha)

Data: 2026-12-07

## Contexto

A ADR-027 definiu: "convite por WhatsApp carrega o ID da ficha local; abrir o link e criar a conta
vincula automaticamente". O cadastro rápido já existia (Início → Adicionar cliente), mas não havia
convite: a cliente que baixava o app criava outra ficha no espaço.

## Decisão

- **Um link por ficha** (`client_invites`, 32 bytes aleatórios). Reenviar devolve o mesmo link.
  `luminix_api` não lê o link, só quando foi aberto e aceito.
- **Quem envia é o espaço**, pelo próprio WhatsApp (botão "Convidar pelo WhatsApp" abre a conversa
  com a mensagem pronta; "Copiar convite" para outro canal). Envio pelo número oficial do Luminix
  fica para depois da verificação da Meta (PR24).
- **Aceitar vincula a ficha existente**: preenche `client_profile_id` dessa ficha, com a escolha de
  compartilhar a ficha de saúde da conta. Nome, observações e histórico do espaço continuam.
- Quem já é cliente do espaço com outra ficha não aceita ("Already client"): a equipe junta os
  cadastros (mesclagem ainda não implementada).
- Ficha que já tem conta não gera convite ("Already linked").

## Ainda falta (semi pronto)

- Mostrar no painel o estado "convidada / abriu / aceitou" (as colunas já existem).
- Mesclar fichas duplicadas.
- Validade e cancelamento do convite.

## Lista de contatos importada (2026-12-24)

"Importar contatos", em Clientes, lê um VCF do celular ou uma planilha (.xlsx/.csv) no navegador e
envia só nome e telefone para `clinic_contacts` (migration 0197, isolada por espaço, até 10.000).

- Contato importado não é cliente: não recebe mensagem, não tem ficha nem consentimento.
- Em "Adicionar cliente", a equipe escolhe da lista ou preenche à mão. O nome pode ser trocado.
- O convite usa só o primeiro nome ("Amélia dos bolos" vira "Oi, Amélia!"). No número oficial o
  modelo aprovado não leva nome; a página do convite já mostrava só o primeiro.
