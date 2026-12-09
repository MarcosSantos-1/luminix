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

## Pendências conhecidas

- Upload de vídeo abandonado no meio deixa os pedaços no bucket (sem faxina automática).
