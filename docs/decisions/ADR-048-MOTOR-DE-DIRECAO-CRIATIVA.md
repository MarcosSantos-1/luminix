# ADR-048 — Motor de direção criativa (Marketing com IA)

Status: **adotada e implementada** (2026-12-05). Migration `0104_marketing_creative_engine.sql`.
Continua o ADR-045. As seções 1 a 9 são o plano aprovado; o que ficou diferente e os resultados
estão na seção 11.

## 1. Diagnóstico

Já existe e será reaproveitado:

| Peça                                                                   | Onde                                                         |
| ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| Página Marketing (Hoje, Calendário, Criativos, Campanhas, Marca)       | `apps/admin/components/manager/business/marketing-*`         |
| Memória da marca e biblioteca de criativos (`source='ai'` já previsto) | migrations `0051`, `0088`; `modules/marketing/routes.ts`     |
| "Criar com IA" **só de demonstração** (modelos fixos no navegador)     | `marketing-ai.tsx`                                           |
| Autorização por espaço, RLS, auditoria, funções SECURITY DEFINER       | `shared/tenant/*`                                            |
| R2 público e privado com URL assinada                                  | `modules/clinics/media-storage.ts`, `shared/integrations/r2` |
| Trabalho em segundo plano no próprio processo                          | `modules/push/worker.ts`                                     |
| Permissão `marketing:manage` e bloqueio de escrita sem plano           | `authorized-route.ts`                                        |

Lacunas:

- Não há chamada à OpenAI, fila de geração, registro de custo nem composição de imagem no servidor
  (a arte atual é desenhada em canvas no navegador, com fontes do sistema).
- O acervo aceita variantes de até 1600 px e 2,5 MB, validadas pelo navegador: não serve para um
  story 1080×1920 gerado no servidor.
- O app do cliente não tem lugar para exibir banner.
- As 38 referências cobrem bem estética/beleza e datas; **não há nenhuma de tatuagem/urbano nem
  de banner horizontal**. Várias têm marca d'água ou marca de terceiros; algumas usam antes e depois.

## 2. Arquitetura

Tudo dentro de `apps/api` (sem serviço novo). A chave fica só no servidor.

```
apps/api/src/modules/marketing/
  routes.ts            (existente; sem mudança de contrato)
  ai-routes.ts         pedir, acompanhar, aprovar, editar, avaliar, baixar
  engine/
    openai.ts          cliente HTTP (fetch), timeouts, uso e custo
    pricing.ts         tabela de preços por modelo
    schemas.ts         JSON Schema estrito dos retornos + validação
    context.ts         dados do espaço permitidos (lista fechada)
    identity.ts        perfil visual com valores iniciais
    families.ts        10 famílias de direção artística
    references.ts      seleção de 1 a 3 referências
    references.catalog.json
    direction.ts       estratégia + copy + direção de arte (1 chamada)
    production.ts      prompt de imagem por formato e modo
    compose.ts         composição em camadas (sharp + fontkit)
    quality.ts         checagens por código + 1 revisão visual
    worker.ts          fila, reserva de custo, retomada
apps/api/scripts/marketing/analyze-references.ts   importa e analisa a pasta
apps/api/assets/fonts/                              fontes OFL
```

Admin: `marketing-ai.tsx` vira o fluxo real; novos `marketing-library` (aprovar, editar texto,
avaliar, baixar/compartilhar) e `marketing-visual-identity`. Rotas novas entram na lista do proxy.

## 3. Banco (migration `0104`)

- `marketing_brand.visual jsonb`: paleta, intensidade, tipografia, sofisticação, ousadia,
  quantidade de texto, fotos, geometria, famílias preferidas, evitar. Tudo opcional.
- `marketing_campaigns`: objetivo, conceito (estratégia), família, serviço/data, situação.
- `marketing_generations`: campanha, criativo, tipo, formato, modo, situação, chave de
  idempotência (única por espaço), briefing, texto, composição (camadas), prompt, referências,
  família, modelos, uso, custo, avaliação, chaves no R2, erro, tentativas, lease, versão, origem.
- `marketing_feedback`: positivo/negativo, motivos e comentário por geração.
- `marketing_ai_usage`: livro de custos (só inclusão), uma linha por chamada.

Todas com `clinic_id`, RLS forçada, `prevent_tenant_move`, auditoria e escrita por função. O limite
global usa função SECURITY DEFINER que devolve apenas o total. O resultado também vira um registro
em `marketing_creatives` (`source='ai'`, `draft`), então a biblioteca e o calendário continuam.

## 4. Fluxo de geração

1. Pedido (serviço, promoção ou texto livre; objetivo; formatos) com chave de idempotência.
2. Reserva de custo e de cota; sem saldo, recusa antes de chamar a OpenAI.
3. `queued → directing`: uma chamada de texto devolve estratégia, copy, briefing visual e
   composição. Campanha: um conceito, uma composição por formato.
4. `generating`: imagem por formato, no tamanho nativo da proporção.
5. `composing`: logo, preço, telefone, data, QR e textos críticos aplicados pelo código.
6. `reviewing`: checagens por código (área segura, contraste, texto que estoura, preço) e uma
   revisão visual. Reprovou: **no máximo 1** nova tentativa; persistindo, `needs_attention`.
7. `ready` (rascunho). Nada é publicado ou enviado sozinho.

Regras de verdade: preço, desconto e contato vêm do banco ou do que a dona digitou; o texto do
modelo com número que não está nos fatos é recusado. Sem antes e depois, depoimento ou promessa de
resultado. Cliente, prontuário e anamnese nunca entram no contexto (lista fechada de campos).

**Modos.** Híbrido (padrão quando há informação exata): a IA gera foto/fundo/elementos com espaço
reservado, o Luminix escreve. Integral (datas e peças conceituais com pouco texto): a IA desenha
também a tipografia, e a revisão confere a ortografia.

**Contra layout engessado.** A direção de arte escolhe e parametriza gramáticas de composição de
cada família (âncoras, cortes, formas, sobreposição, escala do título); o código só garante
limites. A composição fica salva: trocar texto, preço ou cor não gera imagem nova.

**Formatos** (gerados já na proporção, sem esticar):

| Saída                    | Geração   | Final     |
| ------------------------ | --------- | --------- |
| Feed quadrado            | 1024×1024 | 1080×1080 |
| Feed vertical / WhatsApp | 1088×1360 | 1080×1350 |
| Story / Status           | 1152×2048 | 1080×1920 |
| Banner 2:1               | 1536×768  | 1600×800  |

**Referências.** O script analisa cada imagem uma vez e grava só a descrição estruturada (os 13
atributos pedidos). A seleção cruza objetivo, família, identidade e formato. Por padrão vai só a
descrição para o modelo; enviar a imagem como referência visual fica como opção configurável, por
risco de cópia. As imagens de terceiros não entram no Git.

## 5. Armazenamento

R2 privado, `{clinicId}/marketing/{generationId}/v{n}/(base|final|thumb).(webp)`, URL assinada de
15 min, download como anexo. Base sem texto é guardada para reedição. Fotos usadas como entrada:
somente logo, vitrine pública e pastas "Marketing"/"Espaço" do acervo; nunca "Clientes" nem
"Antes e depois".

## 6. Custos

Preços oficiais em 2026-12-05 (US$ por milhão de tokens): modelos de imagem 2.6/2.5/2 — saída 30,
entrada de imagem 8, texto 5; `gpt-6.1-terra` 1/5; `gpt-6-luna` 0,10/0,50.

- Padrão: direção e revisão em `gpt-6.1-terra`, legendas avulsas em `gpt-6-luna`, imagem em
  `gpt-image-2.6-sunburst` qualidade média. Não usar `gpt-image-2` (desliga em 10/02/2027).
- Estimativa por peça: **US$ 0,05–0,10** (média) e US$ 0,20–0,30 (alta). É estimativa a partir da
  tabela do `gpt-image-2`; o custo real será medido pelo `usage` de cada resposta.
- Testes desta entrega: teto de **US$ 5** (análise das 38 referências ≈ US$ 0,20).
- Configuração por ambiente: modelos, qualidade, limite global diário e mensal, limite mensal por
  espaço, regenerações por peça, gerações simultâneas (1).

## 7. Dependências

`sharp` (composição e WebP), `fontkit` (texto como vetor, sem depender de fontes do contêiner),
pacotes `@fontsource` (licença OFL) e um gerador de QR pequeno. Sem SDK da OpenAI e sem navegador
headless (não cabe em 256 MB).

## 8. Riscos

| Risco                                       | Mitigação                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Memória do Fly (256 MB) ao compor 1080×1920 | uma geração por vez, `sharp` sem cache; se faltar, 512 MB (custo: pede autorização)          |
| Máquina desliga no meio (`auto_stop`)       | estado no banco, lease e retomada; a tela consulta enquanto gera                             |
| Retomada cobrar duas vezes                  | cada etapa salva o resultado; imagem já paga não é pedida de novo                            |
| Layout montado por código parecer genérico  | gramáticas por família, revisão visual, avaliação nos testes; modo integral como alternativa |
| Erro de português no modo integral          | revisão confere; reprovou, cai para híbrido                                                  |
| Cópia de referência ou de marca             | descrição por padrão, instrução explícita, sem fine-tuning                                   |
| Chave temporária                            | produção só com chave definitiva em `fly secrets`                                            |
| Sem referência de tatuagem e de banner      | família guiada por texto; pedir referências ao dono                                          |

## 9. Escopo

**Primeira versão (ponta a ponta):** análise das referências; identidade visual com padrões
automáticos; criativo avulso e campanha (principal, story, banner, legenda, WhatsApp); dois modos;
quatro formatos; biblioteca com aprovar, editar texto, avaliar, baixar e compartilhar; histórico;
custos e limites; datas comemorativas e sugestões a partir do que a página Hoje já calcula; criação
livre; cinco testes em espaços fictícios.

**Depois:** exibir o banner aprovado no app do cliente; editor visual de arrastar; sugestões pela
disponibilidade da agenda; publicação no Instagram com aprovação; carrossel e vídeo.

## 10. Testes

Limpeza de pele editorial; promoção com preço e dados exatos; data comemorativa tipográfica;
estúdio de tatuagem; banner 2:1. Em dois espaços fictícios criados por script, com o dono como
membro, para aparecerem no seletor de espaços do painel. Cada peça é registrada com custo, QA e
comparação com as diretrizes.

## 11. Implementado, diferenças do plano e resultados

**Código:** `apps/api/src/modules/marketing/` (`ai-routes.ts`, `context.ts`, `engine/*`),
`apps/api/scripts/marketing/` (`marketing:references`, `marketing:demo`), painel em
`marketing-ai.tsx`, `marketing-engine.tsx` (aba Estúdio IA) e `marketing-visual-identity.tsx`.

**Diferenças do plano:**

- Enviar a imagem da referência como entrada ficou de fora: só a descrição vai ao modelo.
- A fila e o livro de custos não têm `SELECT` para o runtime; só as funções os acessam.
- Aprovar usa a rota de criativos já existente. Não há edição visual de posições: só textos e cor
  principal, remontando a mesma imagem.
- O catálogo tem 40 referências (as 38 mais dois exemplos de banner enviados em 2026-12-05).

**Configuração:** `OPENAI_API_KEY` no servidor liga a geração; sem ela o painel mostra o histórico
e avisa que a criação está desligada. Produção continua sem chave até existir uma definitiva
(`fly secrets set OPENAI_API_KEY=...`). Limites padrão: US$ 5/dia e US$ 30/mês globais, US$ 5 e 40
artes/mês por espaço.

**Testes reais** (espaços fictícios `demo-aurora` e `demo-corvo`, no login do dono): limpeza de
pele editorial, promoção com preço, Natal em modo integral, flash day de tatuagem, banner 2:1 e
uma campanha de três formatos. Custo medido: US$ 0,13 na análise das referências e US$ 0,48 em
geração (9 imagens). Por peça: US$ 0,04 (banner) a US$ 0,07.

| Avaliação              | Observado                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| Aparência profissional | Boa: título grande, cor da marca, foto realista, sem neon ou brilhos                         |
| Diversidade            | Cinco composições distintas; a campanha repete a pessoa e muda o enquadramento               |
| Fidelidade             | Preço, data e contato iguais ao cadastro; Natal sem erro de grafia                           |
| Legibilidade           | Boa na maioria; a limpeza de pele ficou marcada para conferência (assinatura junto à toalha) |
| Frente às referências  | Menos camadas, flores e sobreposições que as melhores referências; tende ao sóbrio           |

Defeitos achados nos testes e corrigidos no compositor: preço quebrado em duas linhas, texto
cruzando a borda de um painel, pessoa pequena no recorte, fita decorativa sobre o nome. A revisão
automática não é infalível (aprovou a peça com a fita); a aprovação humana continua obrigatória.

## 12. Mudança após a avaliação do dono (2026-12-05)

O dono não gostou das peças com texto aplicado pelo Luminix (sem estilo, sem vida). **Padrão novo:
a IA desenha a peça inteira, com tipografia, preço, data e contato.** O sistema continua definindo
os textos a partir dos fatos e a revisão confere cada um, refazendo no máximo uma vez. O Luminix só
sobrepõe o arquivo do logo e o QR Code, quando pedidos. Foto do acervo vai como imagem de entrada.

O modo híbrido (seções 4, 6 e 11) fica no código apenas para `mode: "hybrid"` na API; o painel não
o oferece, e por isso a edição de textos sem nova geração não aparece nas peças novas.

Riscos: preço ou palavra errada na arte (a aprovação humana é a barreira final) e mudar um texto
exige gerar de novo. Este modo não foi reavaliado com geração paga depois da mudança.

## 13. Banner automático da locação (2026-12-06)

Migration `0105_marketing_app_banners.sql`. Marcar ou liberar uma locação com "Liberar agendamento
e criar o banner" gera um banner 2:1 do primeiro serviço do aparelho, um por locação. A agenda é
liberada na hora; o banner só chega às clientes depois de **aprovado**, quando é copiado para o
bucket público. Aparece como primeiro cartão do carrossel da área do cliente e do app enquanto a
locação estiver liberada e não tiver terminado (cache público de até 1 minuto). Avisos no topo do
painel mostram a geração em andamento e o banner aguardando aprovação.

O app instalado nos celulares só mostra o banner depois de uma nova build. Imagens públicas de
banners retirados não são apagadas (ver TD-019).

- Desde 2026-12-10 o limite padrão é de 20 criativos por mês e por espaço (antes 30).

### Ajustes e créditos de criação em 2026-12-24

A migration 0196 agrupa as versões da mesma arte por espaço e mês. Cada crédito cobre duas
versões, incluindo a criação na primeira dupla. Contam apenas campanhas com ao menos uma
geração em fila ou concluída sem falha. Formatos da mesma campanha continuam juntos. A reserva
e o custo em dólares continuam por geração, inclusive nos ajustes incluídos no crédito.

No painel, Refazer preserva o identificador da campanha original a partir desta versão.
No WhatsApp, a série usa o mesmo par de arquivos importados, inclusive se a ordem mudar.
Um novo envio das fotos inicia outra série. A IA vê as fotos para definir a composição.
O modelo de imagem gera a camada de fundo e o compositor aplica fotos e título separadamente.

### Antes e depois desenhado pela IA em 2026-12-24

Substitui o último parágrafo acima. O modelo de imagem desenha a peça inteira (título, rótulos,
chamada, assinatura com a logo e decoração) e deixa duas janelas para as fotos, guiado por um
molde. O sistema encontra as janelas e coloca nelas as fotos originais, que continuam sem passar
por edição generativa. Se o desenho perder uma janela, é pedido mais uma vez; depois disso o
compositor por código monta a peça. A produção gera em qualidade `high` (cerca de US$ 0,08 por
peça nos testes).
