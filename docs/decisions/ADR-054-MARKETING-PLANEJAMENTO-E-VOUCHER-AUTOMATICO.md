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
- No número oficial os modelos abaixo são da categoria Marketing (Português BR).
  `WHATSAPP_CLIENT_TEMPLATES=1` já está ligado (`fly.toml`): enquanto a Meta não aprova, a recusa do
  modelo libera a mensagem e ela é tentada de novo na próxima rodada, sem nada para fazer à mão.

| Modelo             | Texto do corpo                                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parabens_cliente` | Oi, {{1}}! Hoje o dia é todo seu 🎂 A equipe {{2}} te deseja um feliz aniversário e um dia repleto de amor, carinho e boas surpresas. 💕                    |
| `saudade_cliente`  | Oi, {{1}}! Faz um tempinho que a gente não se vê aqui no espaço {{2}} e bateu saudade. 💕 Que tal reservar um momento só seu? É só responder esta mensagem. |
| `voucher_cliente`  | Um presente para você, {{1}}! 🎁 O espaço {{2}} liberou um voucher de {{3}}. Recado: {{4}} Para usar, é só responder esta mensagem e agendar.               |

Variáveis: `parabens_cliente` e `saudade_cliente`: primeiro nome, espaço. `voucher_cliente`:
primeiro nome, espaço, desconto com validade, observação.

Os três modelos foram enviados para análise da Meta em 2026-12-09 (conta "Luminix Agenda"). O
`feliz_aniversario` não existe nessa conta e deixou de ser usado.

## Pendências conhecidas

- Upload de vídeo abandonado no meio deixa os pedaços no bucket (sem faxina automática).

## Lembrete de manutenção (migration `0185`, 2026-12-21)

- Cada serviço tem `maintenance_days` (Serviços → Editar → Lembrete). Serviço novo nasce com o
  prazo sugerido pelo nome (`default_maintenance_days`: unhas, cílios e sobrancelha 21, depilação e
  laser 30, corte 45, mechas e progressiva 90...); os existentes foram preenchidos do mesmo jeito.
- Passado o prazo do último atendimento concluído daquele serviço (janela de 30 dias), sem horário
  futuro marcado, a cliente com aceite de WhatsApp recebe `lembrete_manutencao` (Marketing, pt_BR,
  botão URL "Agendar" → `/c/{{1}}`, `_area` sem site). Corpo: primeiro nome, frase por tipo de
  serviço (`maintenanceLine`), dias, serviço, espaço. Enviado à Meta em 2026-12-21 (id
  1240714024953399).
- Limites, pelo número oficial compartilhado: 3 por rodada, 10 por espaço e
  `WHATSAPP_MAINTENANCE_DAILY_LIMIT` (padrão 40) somando todos os espaços em 24 h; um lembrete por
  cliente a cada 7 dias; só das 9h às 19h.
