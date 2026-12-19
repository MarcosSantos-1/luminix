# TD-020 — Revisão de entrega (segurança, performance e pendências)

ID: TD-020
Data: 2026-12-08
Módulo: API (`apps/api`), admin, site, infraestrutura Fly
Prioridade: P1 (itens marcados), demais P2/P3
Status: aberto (itens corrigidos listados à parte)

## Corrigido nesta revisão

1. **Limite de tentativas compartilhado por todo mundo (P0).** No Fly, `request.ip` era o
   endereço do proxy, então todos os limites por IP (login da equipe, busca pública, links de
   confirmação, presentes, convites, troca de senha) eram um único balde global: 30 tokens
   inválidos por minuto bloqueavam o login de todas as clínicas. Agora, só quando a API roda no
   Fly (`FLY_APP_NAME`), o IP vem de `Fly-Client-IP`, cabeçalho que o próprio proxy grava;
   `X-Forwarded-For` enviado por quem chama nunca é usado (`apps/api/src/app.ts`, teste em
   `tests/app.test.ts`). Os limites continuam em memória por máquina (ver TD-016 item 7).
2. **Painel sem proteção contra clickjacking.** O admin podia ser carregado em `<iframe>` por
   qualquer site. Agora envia `frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`,
   `nosniff` e `Referrer-Policy` (`apps/admin/next.config.mjs`). O site ganhou `nosniff` e
   `Referrer-Policy` em todas as páginas e `frame-ancestors 'self'` na área logada `/cliente`;
   as prévias que o admin incorpora continuam liberadas (`apps/web/next.config.mjs`).
3. **Consultas do painel e dos relatórios varrendo o histórico inteiro.** Filtros como
   `(starts_at AT TIME ZONE z)::date = $2` não usam o índice `(clinic_id, starts_at)`. Em
   especial, "próximos atendimentos" (`LIMIT 6`) lia a agenda desde o primeiro atendimento e o
   gráfico diário dos relatórios fazia uma varredura por dia do período (até 366). Reescritos
   como intervalos sobre o horário bruto, com o mesmo resultado (`insights/routes.ts`,
   `finance/routes.ts`); o gráfico diário agora agrega uma vez por tabela.

## Marcado, não corrigido

| #   | Prioridade | Problema                                                                                                                                                                                                                         | Por que não foi corrigido agora                                                                                                                                                                                                               |
| --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | P1         | WhatsApp: `dispatch` reserva a mensagem antes de enviar. Se o envio falha (Zapster fora, timeout), a reserva fica sem `accepted_at` e o lembrete/aviso nunca é reenviado. A tabela `whatsapp_dispatches` também não tem limpeza. | Reenviar pode duplicar mensagens quando o provedor aceitou mas respondeu erro/timeout. Decidir: perder um aviso ou arriscar duplicar. Consulta para acompanhar: `SELECT count(*) FROM luminix.whatsapp_dispatches WHERE accepted_at IS NULL`. |
| 2   | P1         | Fly com `min_machines_running = 0`: a primeira requisição depois de ociosidade espera a máquina subir (segundos). A varredura de Pix e o worker de push só rodam com a máquina ligada (o WhatsApp tem o cron do GitHub).         | Custo: manter 1 máquina ligada. Recomendado antes de clientes reais.                                                                                                                                                                          |
| 3   | P1         | Máquina de 256 MB rodando `sharp` e o motor de marketing (swap de 512 MB ajuda, mas fica lento).                                                                                                                                 | Custo (TD-019 já registra). Medir em produção.                                                                                                                                                                                                |
| 4   | P2         | `/webhooks/zapster/<hook>`: o segredo está na URL. O log da rota está silenciado, mas o script `zapster-webhook.sh` (fora do repositório, em `../utilidades/zapster/`) tem um hook real gravado em texto.                        | Trocar o hook e não guardar a URL completa em scripts.                                                                                                                                                                                        |
| 5   | P2         | Cada requisição autenticada faz 5–6 idas ao banco antes do trabalho (identidade, `BEGIN`, resolver clínica, `set_config`, autorização, estado do plano). Com Neon em `sa-east-1` e Fly em `gru` isso custa poucos ms.            | Ganho pequeno; juntar em uma função SQL exige migration e revisão de RLS.                                                                                                                                                                     |
| 6   | P2         | Segredos e IDs de pilotos (`ZAPSTER_CHANNELS`) passam por scripts locais lendo a área de transferência; correto, mas sem rotação documentada.                                                                                    | Documentar rotação em `docs/06-JOBS-E-INTEGRACOES.md`.                                                                                                                                                                                        |
| 7   | resolvido  | Numeração duplicada resolvida em 2026-12-19: push virou [ADR-057](../decisions/ADR-057-NOTIFICACOES-PUSH.md) e páginas públicas virou [TD-021](TD-021-PAGINAS-PUBLICAS-EM-ESCALA.md).                                            | A migration 0080 ainda cita "ADR-041" para push (migrations não são editadas).                                                                                                                                                                |
| 8   | P2         | Resposta da IA do suporte corre em segundo plano na máquina `app` que recebeu o webhook: um deploy no meio dos ~10–30 s perde a resposta, e o "digitando…" não é serializado entre conversas no mesmo número.                    | Quando a fila da ADR-052 existir, levar resposta e avisos para um grupo `whatsapp` no Fly com ritmo por número (fila por chip).                                                                                                               |

## Pendências abertas de outros documentos (resumo para a entrega)

- **TD-017 (P1, prazo 22/12/2026):** Stripe Billing só em modo teste; trocar para live depende do
  CNPJ da Kommite e de rever o bloqueio de `sk_test_`.
- **TD-018 (P1):** antes de dinheiro real: nome público na conta Connect, chaves live/ambientes
  separados e conciliação de estornos `pending`.
- **TD-016 (P1):** link de confirmação ainda manual; anamnese não preenchível pelo link.
- **TD-012 (P1):** foto da ficha em data URL no banco; login nativo Google/Apple ainda não
  validado em binário assinado.
- **TD-009 (P1):** aceite das regras por reserva e retenção/devolução do sinal registradas.
- **TD-003 (P1):** separar dev/prod (banco, credenciais e deploy) antes de dados reais;
  retenção dos logs de auditoria.
- **TD-010, TD-011 (P1 parcial):** catálogo/agenda por profissional; exclusão definitiva e
  consentimento de mídia.
- **WhatsApp/Meta:** envio pela API oficial ao Brasil bloqueado até a verificação do CNPJ.
