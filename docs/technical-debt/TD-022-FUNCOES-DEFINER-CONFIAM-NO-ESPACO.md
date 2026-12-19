# TD-022 — Funções do banco que confiam no espaço recebido

ID: TD-022
Data: 2026-12-19
Módulo: funções `SECURITY DEFINER` em `apps/api/migrations`, teste `apps/api/tests/tenant-guards.test.ts`
Prioridade: P2
Status: aberto

## Problema

48 funções chamáveis pela API recebem `p_clinic` e não conferem, dentro do banco, se esse é o
espaço da transação (`luminix.current_clinic_id()`). Hoje é seguro: as rotas da equipe passam
`tenant.clinicId` (já autorizado), a área da cliente passa o espaço do escopo dela, e workers e
webhooks passam o espaço de uma linha já gravada ou de um evento assinado.

## Impacto atual

Nenhum. Um erro futuro numa rota (passar um id vindo da requisição) não seria barrado pelo banco.

## Workaround atual

Teste-catraca: função nova com `p_clinic` sem conferência falha o `pnpm check` até ser revisada e
listada com o motivo. A lista só pode diminuir.

## Quando resolver

Depois da entrega, antes de abrir a API para terceiros ou de ter mais pessoas mexendo no código.
Começar pelas funções de escrita chamadas só por rotas da equipe (Marketing, Instagram, anamnese
pela equipe), que sempre têm o contexto do espaço; deixar por último as usadas por workers, que
rodam sem `luminix.clinic_id`.
