# ADR-057 — Notificações push (navegador e app)

> Numerada como ADR-041 até 2026-12-19 (duplicava a ADR-041 da Stripe). A migration `0080` e
> commits antigos ainda citam "ADR-041" para push.

Status: Accepted (migration 0080, `apps/api/src/modules/push`, admin, site e app)

Data: 2026-11-30

## Decisão

- **Só a agenda vira push.** Gatilho `queue_appointment_push` em `appointments` grava em
  `push_outbox`: novo agendamento pelo app/site, cancelamento e remarcação feitos pela cliente,
  presença confirmada e sinal informado (para a equipe); horário marcado, cancelado/remarcado
  pelo espaço e sinal confirmado (para a cliente). Estoque, financeiro, catálogo e ajustes nunca
  viram push e saíram também do contador do sino (continuam em "Ver todas as atividades").
- **Aparelhos:** `push_subscriptions` (web com chaves VAPID, ou token Expo). Equipe por clínica,
  com categorias silenciadas por aparelho; cliente por conta. RLS: cada pessoa vê os seus; só as
  funções do worker (`luminix.push_worker`) enxergam tudo.
- **Envio:** worker na API (a cada 5 s enquanto a máquina está de pé) usa `web-push` e a API do
  Expo; remove aparelhos que respondem 404/410/`DeviceNotRegistered`.
- **Segredos:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` no Fly e em
  `apps/api/.env`. A chave pública é servida em `/client/push/config` e `/clinics/:id/push/config`.

## Limites conhecidos

- O Fly para a máquina sem tráfego: o envio acontece quando há requisição (que é quando os
  eventos nascem). Lembretes agendados ("amanhã às 14h") ainda não existem.
- iPhone no navegador: Web Push só funciona com o site adicionado à Tela de Início (iOS 16.4+).

## App (Expo) — passos manuais

O app já envia o token Expo após o login e na tela de permissões (`src/push.native.ts`). Falta
dar ao Expo as credenciais de envio:

1. **iOS (APNs):** `cd apps/mobile-client && npx eas-cli credentials -p ios` → perfil
   `production` → "Push Notifications: Manage your Apple Push Notifications Key" → usar a chave
   existente "Expo Push Notifications Key" (Key ID `W2S722WX7U`, precisa do `.p8`) ou gerar uma
   nova. Feito uma vez, vale para TestFlight e loja.
2. **Android (FCM V1):** Firebase → Configurações do projeto → Contas de serviço → gerar chave
   privada (ou usar `.secrets/firebase-admin.json`) → `npx eas-cli credentials -p android` →
   "Google Service Account" → "Push Notifications (FCM V1)" → enviar o JSON.
3. Testar: instalar o build, entrar, aceitar notificações; marcar/cancelar um horário pelo admin.
   Envio manual de teste: <https://expo.dev/notifications> com o token do log.

## Revisão 2026-12-03 — ícone no Android

- App: `expo-notifications` usa `assets/brand/notification-icon.png` (silhueta branca do "L") e o
  rosa da marca. Só vale a partir de um build nativo novo.
- Web push (site e admin): `badge` passou a usar a mesma silhueta (`/brand/push-badge.png`).

## App: mapa do espaço

O app mostra o mesmo mapa do Google (embed sem chave) do site, em `react-native-webview`
(`src/ui/space-map.tsx`), com Mapa/Satélite; tocar abre o Google Maps.
