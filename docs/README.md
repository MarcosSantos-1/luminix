# Luminix — Documentação técnica

Não é preciso ler tudo: use as tabelas abaixo para abrir só o que a tarefa pede. Estado
implementado e próximas frentes:
[mapa de arquitetura](00-ARQUITETURA.md#mapa-implementado-e-sequência-de-evolução--revisão-2026-11-02)
e o guia [onde fica cada coisa](00-ARQUITETURA.md#onde-fica-cada-coisa-guia-rápido-para-novas-mudanças).

## Pastas

| Pasta                                | O que tem                                                            |
| ------------------------------------ | -------------------------------------------------------------------- |
| [`decisions/`](decisions/)           | ADRs: decisões com alternativas e consequências (modelo: `ADR-000`)  |
| [`technical-debt/`](technical-debt/) | TDs: problemas conhecidos, adiados de propósito                      |
| [`auditorias/`](auditorias/)         | Varreduras de segurança, desempenho e entrega                        |
| [`tests/`](tests/)                   | Cenários de teste a implementar (especificação, não teste executado) |
| [`incidents/`](incidents/)           | Falhas importantes em produção ou testes                             |
| [`migration/`](migration/)           | Mapa técnico do sistema legado (Charme & Bela)                       |

## Documentos principais

| Arquivo                                                                        | Finalidade                                          | Consultar quando                                            |
| ------------------------------------------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------- |
| [00-ARQUITETURA.md](00-ARQUITETURA.md)                                         | Arquitetura geral e princípios estruturais          | Mudanças de arquitetura, módulos, tenants ou infraestrutura |
| [01-SEGURANCA.md](01-SEGURANCA.md)                                             | Regras gerais de segurança                          | Auth, dados, uploads, APIs, pagamentos e permissões         |
| [02-BANCO-E-DADOS.md](02-BANCO-E-DADOS.md)                                     | PostgreSQL, constraints, índices, transações        | Mudanças no banco, queries ou migrations                    |
| [03-AUTENTICACAO-E-AUTORIZACAO.md](03-AUTENTICACAO-E-AUTORIZACAO.md)           | Login, sessões, tenants, papéis                     | Login, usuários, clínicas e permissões                      |
| [04-ESCALA-E-PERFORMANCE.md](04-ESCALA-E-PERFORMANCE.md)                       | Metas e regras de performance                       | Queries, dashboards, processamento ou otimizações           |
| [05-OBSERVABILIDADE.md](05-OBSERVABILIDADE.md)                                 | Logs, métricas e diagnóstico                        | Backend, jobs e integrações                                 |
| [06-JOBS-E-INTEGRACOES.md](06-JOBS-E-INTEGRACOES.md)                           | Jobs, retries, idempotência, webhooks               | Stripe, IA, e-mail, push, campanhas                         |
| [07-MIGRATIONS-E-DEPLOY.md](07-MIGRATIONS-E-DEPLOY.md)                         | Evolução segura do banco e deploy                   | Alterações de schema e produção                             |
| [08-PADROES-DE-CODIGO-IA.md](08-PADROES-DE-CODIGO-IA.md)                       | Como planejar e implementar alterações              | Todas as tarefas relevantes de implementação                |
| [09-PRODUTO-E-CONTEXTO.md](09-PRODUTO-E-CONTEXTO.md)                           | O que é o Luminix e como deve funcionar             | Novas funcionalidades e decisões de produto                 |
| [10-DESIGN-SYSTEM.md](10-DESIGN-SYSTEM.md)                                     | UI, UX, componentes e identidade                    | Frontend, mobile e novas telas                              |
| [11-MIGRACAO-DO-LEGADO.md](11-MIGRACAO-DO-LEGADO.md)                           | Procedimento para portar o Charme & Bela            | Ao analisar ou portar o legado                              |
| [12-INVENTARIO-LEGADO.md](12-INVENTARIO-LEGADO.md)                             | Capacidades, dados e riscos do legado               | Antes de planejar migração do legado                        |
| [13-REQUISITOS-PENDENTES-DO-PRODUTO.md](13-REQUISITOS-PENDENTES-DO-PRODUTO.md) | Requisitos decididos e em aberto                    | Ao especificar clínica, equipe, clientes, mensagens         |
| [14-GLASS-MODE.md](14-GLASS-MODE.md)                                           | Tokens, superfícies e regras do tema Glass          | Implementar ou avaliar Glass/Light Mode                     |
| [15-LIGHT-MODE.md](15-LIGHT-MODE.md)                                           | Base Light e limites do protótipo                   | Evoluir o painel e o onboarding                             |
| [16-DOMINIOS-E-PORTAL-WEB.md](16-DOMINIOS-E-PORTAL-WEB.md)                     | Domínios, DNS e roadmap do portal web               | Site, rotas `/c/`, portal do cliente, DNS                   |
| [17-NUCLEO-MULTI-TENANT.md](17-NUCLEO-MULTI-TENANT.md)                         | Modelo, validação e ativação do núcleo multi-tenant | Schema, membership, papéis, RLS e auditoria                 |

## Decisões (ADRs)

Numeração única desde 2026-12-19: a ADR de push, antes numerada 041 junto com a da Stripe, é a
**ADR-057** (a migration `0080` e commits antigos ainda dizem "ADR-041" para push).

### Base, infraestrutura e deploy

| ADR                                                             | Decisão                                         | Situação                               |
| --------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------- |
| [ADR-001](decisions/ADR-001-BASE-DO-REPOSITORIO.md)             | Base do repositório e fronteiras das aplicações | Aceita; parte substituída pela ADR-002 |
| [ADR-002](decisions/ADR-002-DIRECOES-DO-PRODUTO.md)             | Integrações, identidade e painel corporativo    | Aceita; substitui parte da ADR-001     |
| [ADR-003](decisions/ADR-003-BOOTSTRAP-DO-WORKSPACE.md)          | Bootstrap do workspace                          | Aceita                                 |
| [ADR-004](decisions/ADR-004-AMBIENTE-LOCAL-E-INTEGRACOES.md)    | Ambiente local e integrações iniciais           | Aceita                                 |
| [ADR-005](decisions/ADR-005-CONTAINER-E-DEPLOY-DA-API.md)       | Container e deploy da API                       | Aceita                                 |
| [ADR-006](decisions/ADR-006-DEPLOY-DO-ADMIN-NA-VERCEL.md)       | Deploy do admin na Vercel                       | Aceita                                 |
| [ADR-007](decisions/ADR-007-DEPLOY-WEB-DO-CLIENTE-NA-VERCEL.md) | Deploy web do cliente na Vercel                 | Aceita                                 |
| [ADR-008](decisions/ADR-008-DOMINIOS-E-PORTAL-WEB.md)           | Domínios e portal web do cliente                | Aceita                                 |

### Núcleo multi-tenant, sessão, equipe e acessos

| ADR                                                            | Decisão                                             | Situação |
| -------------------------------------------------------------- | --------------------------------------------------- | -------- |
| [ADR-009](decisions/ADR-009-NUCLEO-MULTI-TENANT.md)            | Núcleo multi-tenant                                 | Aceita   |
| [ADR-010](decisions/ADR-010-SESSAO-FIREBASE-EQUIPE.md)         | Sessão Firebase da equipe                           | Aceita   |
| [ADR-023](decisions/ADR-023-EQUIPE-E-ACESSOS.md)               | Equipe, horários e acessos da equipe                | Aceita   |
| [ADR-033](decisions/ADR-033-NIVEIS-DE-ACESSO-E-LINK-MAGICO.md) | Níveis de acesso ajustáveis e link mágico da equipe | Aceita   |
| [ADR-034](decisions/ADR-034-NIVEL-UNICO-EQUIPE.md)             | Recepção e Profissional viram um nível só: Equipe   | Aceita   |

### Cadastro do espaço e configurações

| ADR                                                                          | Decisão                                                      | Situação |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------ | -------- |
| [ADR-011](decisions/ADR-011-ONBOARDING-INICIAL.md)                           | Onboarding inicial da clínica                                | Aceita   |
| [ADR-013](decisions/ADR-013-ONBOARDING-COMPLETO-DA-CLINICA.md)               | Onboarding completo da clínica                               | Aceita   |
| [ADR-014](decisions/ADR-014-ONBOARDING-V3-E-MIDIA.md)                        | Onboarding v3 e mídia da clínica                             | Aceita   |
| [ADR-015](decisions/ADR-015-TEMAS-DO-ESPACO.md)                              | Temas do espaço                                              | Aceita   |
| [ADR-017](decisions/ADR-017-REGRAS-E-REVISAO-DO-ONBOARDING.md)               | Regras e revisão do onboarding                               | Aceita   |
| [ADR-022](decisions/ADR-022-CONFIGURACOES-EDITAVEIS-E-ENDERECOS-PUBLICOS.md) | Configurações editáveis, editor do site e endereços públicos | Aceita   |
| [ADR-036](decisions/ADR-036-TIPO-DO-ESPACO-E-PRIMEIRA-VISITA.md)             | Tipo do espaço e avaliação de primeira visita                | Aceita   |

### Site e páginas públicas

| ADR                                                           | Decisão                               | Situação |
| ------------------------------------------------------------- | ------------------------------------- | -------- |
| [ADR-021](decisions/ADR-021-PAGINAS-PUBLICAS-DAS-CLINICAS.md) | Páginas públicas das clínicas         | Aceita   |
| [ADR-028](decisions/ADR-028-DIRETORIO-PUBLICO-POR-NOME.md)    | Diretório público de espaços por nome | Aceita   |

### Agenda, clientes e ficha

| ADR                                                                       | Decisão                                                            | Situação |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------- |
| [ADR-012](decisions/ADR-012-AGENDA-E-CLIENTES-DO-GESTOR.md)               | Agenda e clientes do gestor                                        | Aceita   |
| [ADR-027](decisions/ADR-027-CADASTRO-DE-CLIENTES-E-VINCULO.md)            | Cadastro de clientes da clínica e vínculo com a conta Luminix      | Aceita   |
| [ADR-029](decisions/ADR-029-CONTA-DO-CLIENTE-E-AGENDAMENTO.md)            | Conta do cliente, vínculo com a clínica e agendamento pelo cliente | Aceita   |
| [ADR-030](decisions/ADR-030-FICHA-DE-ANAMNESE-POR-NIVEIS.md)              | Ficha de anamnese por níveis, reaproveitada entre espaços          | Aceita   |
| [ADR-031](decisions/ADR-031-AGENDA-FERIADOS-E-FECHAMENTOS.md)             | Agendamento em etapas, feriados e fechamentos por período          | Aceita   |
| [ADR-032](decisions/ADR-032-ANAMNESE-PELA-EQUIPE-PACOTES-E-APARELHOS.md)  | Anamnese pela equipe, pacotes de sessões e aparelhos alugados      | Aceita   |
| [ADR-035](decisions/ADR-035-CANCELAMENTOS-POR-MUDANCA-DE-AGENDA.md)       | Cancelamentos por mudança de agenda e dia exclusivo de locação     | Aceita   |
| [ADR-038](decisions/ADR-038-LINK-DE-CONFIRMACAO-E-ALERTAS-DA-ANAMNESE.md) | Link de confirmação por agendamento e alertas da anamnese          | Aceita   |
| [ADR-043](decisions/ADR-043-CONFIRMAR-PRESENCA-E-AREA-DA-CLIENTE.md)      | Confirmar presença pela área da cliente                            | Aceita   |
| [ADR-047](decisions/ADR-047-EXCLUSAO-DE-CONTA-E-FICHA-NO-VINCULO.md)      | Exclusão de conta da cliente e ficha ao adicionar um espaço        | Aceita   |
| [ADR-050](decisions/ADR-050-CONVITE-DA-FICHA-PARA-O-APP.md)               | Convite da ficha para o app                                        | Aceita   |
| [ADR-055](decisions/ADR-055-IDENTIFICACAO-CONSENTIMENTO-E-COOKIES.md)     | Identificação na ficha, consentimento de dados de saúde e cookies  | Aceita   |

### Pagamentos, sinal e assinatura

| ADR                                                                        | Decisão                                                          | Situação                                        |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------- |
| [ADR-016](decisions/ADR-016-STRIPE-CONNECT-INCORPORADO.md)                 | Stripe Connect incorporado à clínica                             | Aceita                                          |
| [ADR-018](decisions/ADR-018-CANCELAMENTO-TARDIO-E-FALTAS.md)               | Cancelamento tardio e faltas no onboarding                       | Aceita                                          |
| [ADR-019](decisions/ADR-019-SINAL-NO-ONBOARDING.md)                        | Sinal em Pagamentos e regras simplificadas                       | Aceita                                          |
| [ADR-020](decisions/ADR-020-TIPOS-DE-RESERVA-E-SINAL-SIMPLES.md)           | Tipos de reserva e destino do sinal simplificados                | Aceita                                          |
| [ADR-037](decisions/ADR-037-SINAL-POR-PIX-DO-ESPACO.md)                    | Sinal por Pix do espaço e regras aplicadas                       | Aceita                                          |
| [ADR-039](decisions/ADR-039-ASSINATURA-DO-LUMINIX.md)                      | Assinatura do Luminix (clínica → Luminix)                        | Aceita                                          |
| [ADR-040](decisions/ADR-040-PAGAMENTO-DOS-ATENDIMENTOS-PELO-APP.md)        | Pagamento do atendimento pelo app (etapa 1)                      | Aceita                                          |
| [ADR-041](decisions/ADR-041-SITUACAO-DA-CONTA-STRIPE-E-PROXIMOS-PASSOS.md) | Situação da conta Stripe, avisos e próximos passos               | Aceita; ponto do cadastro ampliado pela ADR-056 |
| [ADR-042](decisions/ADR-042-SINAL-PELO-APP.md)                             | Sinal pelo app e área da cliente em etapas                       | Aceita                                          |
| [ADR-044](decisions/ADR-044-PACOTES-AGENDAVEIS.md)                         | Pacotes agendáveis pela área da cliente                          | Aceita                                          |
| [ADR-046](decisions/ADR-046-DOMICILIO-E-ASSINATURA-NO-FINANCEIRO.md)       | Atendimento a domicílio e assinatura do Luminix no Financeiro    | Aceita                                          |
| [ADR-049](decisions/ADR-049-PRESENTE-DE-PACOTE.md)                         | Presente de pacote                                               | Aceita                                          |
| [ADR-056](decisions/ADR-056-ESPACO-FUNCIONA-SEM-STRIPE.md)                 | O espaço funciona sem a Stripe enquanto o cadastro não é enviado | Aceita (2026-12-19)                             |

### Painel, mídia e avisos

| ADR                                                          | Decisão                                                                       | Situação                        |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------- |
| [ADR-024](decisions/ADR-024-ACERVO-DE-MIDIA-PRIVADO.md)      | Acervo de mídia privado (Mídia)                                               | Aceita                          |
| [ADR-025](decisions/ADR-025-PAINEL-COM-DADOS-REAIS.md)       | Painel com dados reais: serviços, promoções, financeiro, estoque e relatórios | Aceita                          |
| [ADR-026](decisions/ADR-026-ATIVIDADES-AVISOS-E-PESQUISA.md) | Atividades, avisos e pesquisa no painel                                       | Aceita                          |
| [ADR-057](decisions/ADR-057-NOTIFICACOES-PUSH.md)            | Notificações push (navegador e app)                                           | Aceita (antiga ADR-041 de push) |

### Marketing, WhatsApp e Instagram

| ADR                                                                         | Decisão                                                                 | Situação |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------- |
| [ADR-045](decisions/ADR-045-MARCA-E-CRIATIVOS-DO-MARKETING.md)              | Memória da marca e biblioteca de criativos (Marketing)                  | Aceita   |
| [ADR-048](decisions/ADR-048-MOTOR-DE-DIRECAO-CRIATIVA.md)                   | Motor de direção criativa (Marketing com IA)                            | Aceita   |
| [ADR-051](decisions/ADR-051-WHATSAPP-PILOTO.md)                             | WhatsApp no piloto                                                      | Aceita   |
| [ADR-052](decisions/ADR-052-WHATSAPP-EM-ESCALA.md)                          | WhatsApp em escala (fila de envio, configuração no banco e API oficial) | Proposta |
| [ADR-053](decisions/ADR-053-PUBLICACAO-NO-INSTAGRAM.md)                     | Publicação no Instagram do espaço                                       | Aceita   |
| [ADR-054](decisions/ADR-054-MARKETING-PLANEJAMENTO-E-VOUCHER-AUTOMATICO.md) | Planejamento de postagens e voucher automático                          | Aceita   |

## Dívida técnica (TDs)

Prioridades: P0 risco crítico, P1 resolver em breve, P2 importante, P3 melhoria. Antes de
clientes reais, ver a lista "Aberto" da [auditoria mais recente](auditorias/).
Numeração única desde 2026-12-19: páginas públicas, antes TD-006 junto com mídia, é a **TD-021**.

| TD                                                                     | Assunto                                                  | Situação                                   |
| ---------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------ |
| [TD-001](technical-debt/TD-001-LEGADO-E-PENDENCIAS-DE-MIGRACAO.md)     | Riscos do legado e pendências da preparação              | Aberta                                     |
| [TD-002](technical-debt/TD-002-TOOLING-TRANSITIVO-DO-BOOTSTRAP.md)     | Dependências transitivas do tooling inicial              | Aberta                                     |
| [TD-003](technical-debt/TD-003-ATIVACAO-SEGURA-DO-NUCLEO.md)           | Ativação segura do núcleo multi-tenant                   | Aberta                                     |
| [TD-004](technical-debt/TD-004-DEPLOY-ADMIN-FORA-DA-MASTER.md)         | Admin publicado à frente de master                       | Resolvida em 2026-09-16                    |
| [TD-005](technical-debt/TD-005-FLUXOS-DE-ACESSO-E-LOADING.md)          | Fluxos de acesso e loading                               | Aberta                                     |
| [TD-006](technical-debt/TD-006-CICLO-DE-VIDA-DE-MIDIA.md)              | Ciclo de vida e cache de mídia                           | Aberta                                     |
| [TD-007](technical-debt/TD-007-VALIDACAO-ESTATICA-ONBOARDING.md)       | Validação estática preexistente do onboarding            | Resolvida em 2026-11-02                    |
| [TD-008](technical-debt/TD-008-ATIVACAO-FINANCEIRA.md)                 | Ativação financeira após o onboarding Connect            | Aberta                                     |
| [TD-009](technical-debt/TD-009-APLICACAO-DAS-REGRAS-DE-AGENDAMENTO.md) | Aplicação das regras no agendamento para clientes        | Parcial em 2026-11-23 (ADR-037)            |
| [TD-010](technical-debt/TD-010-CONFIGURACOES-PENDENTES.md)             | Pendências das Configurações, equipe e editor do site    | Aberta                                     |
| [TD-011](technical-debt/TD-011-ACERVO-DE-MIDIA.md)                     | Acervo de mídia: próximos passos conhecidos              | Aberta                                     |
| [TD-012](technical-debt/TD-012-AREA-DO-CLIENTE.md)                     | Área do cliente: pendências da primeira versão real      | Aberta                                     |
| [TD-013](technical-debt/TD-013-FERIADOS-E-FECHAMENTOS.md)              | Feriados e fechamentos: pendências da primeira versão    | Aberta                                     |
| [TD-014](technical-debt/TD-014-ANAMNESE-PACOTES-E-APARELHOS.md)        | Anamnese pela equipe, pacotes e aparelhos: pendências    | Aberta                                     |
| [TD-015](technical-debt/TD-015-CANCELAMENTOS-POR-MUDANCA-DE-AGENDA.md) | Cancelamentos por mudança de agenda: pendências          | Aberta                                     |
| [TD-016](technical-debt/TD-016-LINK-DE-CONFIRMACAO.md)                 | Link de confirmação e alertas da anamnese: pendências    | Aberta                                     |
| [TD-017](technical-debt/TD-017-ASSINATURA-DO-LUMINIX.md)               | Assinatura do Luminix: pendências                        | Aberta                                     |
| [TD-018](technical-debt/TD-018-PAGAMENTO-PELO-APP.md)                  | Pagamento do atendimento pelo app: etapas seguintes      | Aberta                                     |
| [TD-019](technical-debt/TD-019-MOTOR-DE-MARKETING.md)                  | Motor de marketing (ADR-048)                             | Aberta                                     |
| [TD-020](technical-debt/TD-020-REVISAO-DE-ENTREGA.md)                  | Revisão de entrega (segurança, performance e pendências) | Aberta (itens corrigidos listados à parte) |
| [TD-021](technical-debt/TD-021-PAGINAS-PUBLICAS-EM-ESCALA.md)          | Evolução das páginas públicas                            | Aberta                                     |
| [TD-022](technical-debt/TD-022-FUNCOES-DEFINER-CONFIAM-NO-ESPACO.md)   | Funções do banco que confiam no espaço recebido          | Aberta                                     |

## Prioridade das regras

Quando houver conflito:

1. Segurança e isolamento de tenant.
2. Integridade dos dados.
3. `AGENTS.md`.
4. Decisões ADR aceitas que substituam explicitamente decisões anteriores.
5. Arquitetura documentada, sincronizada com essas decisões.
6. Convenções locais do módulo.
7. Preferências de implementação.

Se documentos entrarem em contradição, não assumir silenciosamente qual está correto. Apontar a
inconsistência antes de realizar uma mudança estrutural.

## Como interpretar os documentos

Adotado descreve decisões vigentes; planejado descreve intenção ainda não implementada; em aberto
descreve decisões pendentes. Cenários em `tests/` são especificações, não testes executados.
Documentos vazios são pendências, não cobertura de testes.
