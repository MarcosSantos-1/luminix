# Dívida técnica

Objetivo:

Registrar problemas conhecidos que não justificam correção imediata.

Cada item deve possuir:

```text
ID:
Data:
Módulo:
Problema:
Impacto atual:
Risco futuro:
Workaround atual:
Quando deve ser resolvido:
Prioridade:
Status:
```

Prioridades:

```text
P0 — risco crítico
P1 — resolver em breve
P2 — importante
P3 — melhoria
```

Exemplo:

```text
TD-004

Módulo:
media

Problema:
Uploads ainda passam pelo backend antes do storage.

Impacto:
Uso desnecessário de bandwidth e memória.

Quando resolver:
Antes de liberar vídeos para clínicas.

Prioridade:
P2
```

---

## Lista atual

A lista com a situação de cada TD fica no [índice da documentação](../README.md#dívida-técnica-tds).
Páginas públicas, antes numerada TD-006 junto com mídia, é a TD-021 desde 2026-12-19.

## Situação revisada em 2026-11-02

- TD-004: resolvida (integração da principal).
- TD-007: resolvida (check agregado verde; PGlite com concorrência limitada).
- TD-001: aberta para riscos do legado; fronteira corporativa documental já resolvida.
- TD-002: dependências transitivas ainda exigem revisão antes do build nativo; não reavaliadas por esta entrega.
- TD-003: critérios de ativação e identidade do cliente ainda abertos.
- TD-005: acesso visual/persistência corrigidos; termos, consentimentos, conteúdo e ensaio hospedado pendentes.
- TD-006: retenção/limpeza e domínio de mídia pendentes.
- TD-008: cobrança, eventos, conciliação, pacotes e billing pendentes.
- TD-009: regras e sinal aplicados (Pix do espaço na ADR-037, pelo app na ADR-042); aceite por reserva, isenção e avisos pendentes.

Consulte os arquivos por ID para critérios de fechamento. Onboarding concluído não encerra essas
frentes. A sequência de implementação e os caminhos de código estão em `../00-ARQUITETURA.md`.

- [TD-012 — Área do cliente](TD-012-AREA-DO-CLIENTE.md)
- [TD-020 — Revisão de entrega (segurança, performance e pendências)](TD-020-REVISAO-DE-ENTREGA.md)
- [TD-021 — Evolução das páginas públicas](TD-021-PAGINAS-PUBLICAS-EM-ESCALA.md)
- [TD-022 — Funções do banco que confiam no espaço recebido](TD-022-FUNCOES-DEFINER-CONFIAM-NO-ESPACO.md)
