# ADR-054 — Planejamento de postagens e voucher automático

- Estado: implementado (migration `0131`).

## Postagens

- `marketing_posts` ganhou `notes` (interno) e `attachments` (até 10 itens ordenados: foto da Mídia,
  arte de IA ou vídeo). A função `save_marketing_post` confere que cada item é do próprio espaço.
- Vídeos (MP4/MOV/WebM, até 100 MB) ficam no bucket privado. O navegador envia em pedaços de 3,5 MB
  (limite de corpo do proxy do admin) e a API junta em multipart no R2; não exige CORS no bucket.
- Planejar não publica: a publicação continua manual (ou pelo botão do Instagram nas artes).

## Voucher e mensagens automáticas

- Parabéns e "sentimos sua falta" podem levar um voucher real (`client_vouchers`), emitido quando a
  mensagem sai, em nome de quem configurou (exige `finance:manage`). Um por aniversário/ano e um a
  cada 90 dias para quem sumiu.
- "Sentimos sua falta": até 15 clientes por dia por espaço, uma vez a cada 90 dias por canal. No
  WhatsApp só sai por número próprio do espaço (texto livre); o número oficial exige um modelo da
  Meta que ainda não existe.
- A tela mostra "enviada" apenas depois de o provedor aceitar a mensagem.

## Duas mensagens e modelos da Meta (migration `0132`)

- Aniversário e "sentimos sua falta" são só a saudação; o voucher vai em outra mensagem, com a
  observação escrita pelo espaço. Vouchers emitidos à mão também podem ser enviados.
- São mensagens de Marketing: exigem `marketing_opt_in` (o aceite de lembretes não basta). Saem no
  máximo 3 por espaço a cada rodada.
- No número oficial, cadastrar na Meta (Português BR, categoria Marketing) e, **depois de
  aprovados**, ligar o secret `WHATSAPP_CLIENT_TEMPLATES=1` na Fly. Sem ele, o aniversário segue no
  modelo antigo `feliz_aniversario` e as outras duas não saem por esse número.

| Modelo            | Texto do corpo                                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parabens_cliente` | Oi, {{1}}! Hoje o dia é todo seu 🎂 A equipe {{2}} te deseja um feliz aniversário e um dia repleto de amor, carinho e boas surpresas. 💕                                    |
| `saudade_cliente`  | Oi, {{1}}! Faz um tempinho que a gente não se vê aqui no espaço {{2}} e bateu saudade. 💕 Que tal reservar um momento só seu? É só responder esta mensagem. |
| `voucher_cliente`  | Um presente para você, {{1}}! 🎁 O espaço {{2}} liberou um voucher de {{3}}. Recado: {{4}} Para usar, é só responder esta mensagem e agendar.                               |

Variáveis: `parabens_cliente` e `saudade_cliente`: primeiro nome, espaço. `voucher_cliente`:
primeiro nome, espaço, desconto com validade, observação.

Os três modelos foram enviados para análise da Meta em 2026-12-09 (conta "Luminix Agenda"). O
`feliz_aniversario` não existe nessa conta: até ligar o secret, o aniversário não sai pelo número
oficial.

## Pendências conhecidas

- Upload de vídeo abandonado no meio deixa os pedaços no bucket (sem faxina automática).
