# TD-016 — Link de confirmação e alertas da anamnese: pendências

ID: TD-016
Data: 2026-11-24
Módulo: `appointment_links`, `apps/web/app/confirmar`, `packages/contracts/src/anamnesis.ts`

Problema:

1. O link é gerado à mão pela equipe. Ainda não sai sozinho ao criar o agendamento nem em um job
   de lembrete (24–48 h antes).
2. WhatsApp é compartilhamento manual (`wa.me`). A API oficial da conta Kommite recusa envio para
   qualquer número do Brasil (erro 130497). Confirmado pelo suporte da Meta em 2026-11-24: é a
   verificação da empresa pendente no portfólio Kommite (`1182509990967853`), que exige CNPJ.
   Sem ela também não dá para cadastrar número brasileiro como remetente. App `1619665652807784`,
   WABA `1196912292660206`, número de teste `+1 555-163-0285`; receber mensagens funciona.
   Próximo passo: CNPJ da Kommite → Central de Segurança → Verificação da empresa → template de
   utilidade com o link.
3. A pessoa não consegue preencher a anamnese pelo link (sem conta). Hoje a página só avisa que a
   ficha está pendente; criar conta a partir dela duplicaria a ficha (ADR-029).
4. "Pediu para remarcar" e "não é a cliente" aparecem só no atendimento: não há aviso no sino nem
   filtro na agenda.
5. Os alertas da anamnese dependem de `client:manage` (quem lê a ficha). Profissional com
   `client:read` não vê contraindicações do próprio atendimento; precisa de decisão de LGPD.
6. Perguntas por segmento ainda são por nível (I–III), não por serviço ou tipo do espaço.
7. O limite de 30 req/min por IP vive em memória de cada máquina (como as rotas públicas). Desde
   2026-12-08 o IP é o da pessoa (`Fly-Client-IP`), não mais o do proxy (TD-020).

Impacto atual: baixo (sem clientes reais).
Risco futuro: confirmações esquecidas (1), falta de canal (2), fichas incompletas na chegada (3),
profissional sem alerta (5).
Workaround atual: equipe gera e cola o link; ficha preenchida na recepção.
Quando deve ser resolvido: 1 e 3 antes de clientes reais; 2 quando a Meta liberar; 5 com a revisão
de níveis de acesso.
Prioridade: P1
Status: aberto
