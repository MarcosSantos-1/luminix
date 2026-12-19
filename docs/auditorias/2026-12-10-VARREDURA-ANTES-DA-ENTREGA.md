# Varredura antes da entrega (2026-12-10)

Escopo: API, painel, site e área do cliente. Os apps Android/iOS ficaram de fora. Não é um teste de
invasão: foi revisão de código, dependências, cabeçalhos, latência e largura de tela.

## Corrigido nesta varredura

| Área         | Antes                                                                | Depois                                                      |
| ------------ | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| Segurança    | Next.js 16.3.5 com falhas críticas publicadas (execução remota)      | 16.4.6; Fastify 5.12.8                                      |
| Segurança    | 124 alertas de dependências, 7 críticos                              | 57 alertas, nenhum crítico                                  |
| Segurança    | Erro inesperado da API podia devolver o texto interno (SQL/provedor) | Resposta genérica; `nosniff` e HSTS na API                  |
| Segurança    | Site podia ser colocado em iframe por terceiros                      | Só o próprio site e o painel                                |
| Estabilidade | Recuperação de conta limitada por IP (o painel inteiro usa um IP)    | Limite por pessoa logada                                    |
| Latência     | Funções da Vercel nos EUA, API e banco em São Paulo                  | `regions: ["gru1"]` em admin e web (conferir após publicar) |
| Consultas    | Cálculo de estorno rodava também em atendimentos já encerrados       | Só nos abertos                                              |

Medido antes da troca de região: página de um espaço 1,5 s até o primeiro byte; chamada do painel
sem login 0,39 s; a API direta 0,09 s.

## Aberto: resolver antes de clientes reais

1. **Um banco só para desenvolvimento e produção** (TD-003). Testes e migrations rodam no banco que
   vai receber clientes. Separar ambientes e credenciais; revisar a exceção de publicação direta do
   `AGENTS.md`.
2. **Pagamentos em modo teste** (TD-017, TD-018). Assinatura live depende do CNPJ; as clínicas de
   teste vencem em 22/12/2026. Antes de dinheiro real: chaves live, nome público no Connect e
   conciliar estorno `pending` (hoje é registrado como devolvido).
3. **LGPD** (TD-011, TD-012, ADR-055). Mídia apagada continua no R2; não há consentimento de uso de
   imagem; a foto da ficha fica dentro do banco; a versão dos termos aceita no cadastro não é
   guardada.
4. **WhatsApp**. Lembretes vão sem aceite (decisão de 2026-12-10) e não há como uma cliente parar.
   A Meta exige isso, e o número é compartilhado entre os espaços.
5. **Falha de envio não se repete** (TD-020 #1; e-mails também, TD-015 #2). O aviso se perde.
6. **Aceite das regras de cancelamento por reserva** não é guardado (TD-009). Importa mais agora que
   a cliente cancela fora do prazo sozinha.

## Aberto: segurança

- Limite de requisições fica na memória de cada máquina (TD-006, TD-016). Com duas máquinas, o
  limite real é o dobro e zera a cada publicação.
- O link de confirmação permite ligar a ficha sem conta à conta de quem o abrir (risco aceito).
- Webhook da Zapster tem o segredo no endereço, e há scripts com chaves na pasta acima do
  repositório (`openai-chave.sh`, `instagram-chaves.ps1`, `zapster-*.sh`). Mover para um cofre e
  trocar as chaves.
- Dos 57 alertas restantes, a maior parte vem de ferramentas e do Expo. Rodar `pnpm audit` a cada
  entrega.
- Falta `Content-Security-Policy` de scripts no painel e no site.

## Aberto: desempenho e consumo

- Avisos do WhatsApp varrem todos os espaços a cada minuto (ADR-052). Aguenta o piloto, não mil
  espaços; a fila no banco já está desenhada na ADR.
- Cada requisição logada faz 5 a 6 idas ao banco antes do trabalho (TD-020 #5).
- Fotos de ficha em `data:` URL pesam no banco e nas respostas (TD-012).
- Arquivos órfãos no R2 (fotos não concluídas) acumulam custo (TD-011).

## Aberto: produto

- Perfil "Profissional" vê a agenda inteira (TD-010).
- Remarcar não revalida pacote; aparelho alugado não limita atendimentos simultâneos (TD-014).
- Combos: mudança de agenda confere só o serviço principal (TD-015).
- E-mail de contato do site (`contato@`) difere do usado nos e-mails (`suporte@`).
- Falta aviso antes de o Pix da assinatura vencer (TD-017).

## Responsividade

Seções do painel, entrada, cadastro, páginas públicas, `/confirmar` e `/pagar` conferidas a
320–360 px com dados fictícios. Só o Marketing passava da largura a 320 px (corrigido). A área
logada da cliente não foi conferida.
