# Design System do Luminix

Status: direção visual em definição. Este documento estabelece a arquitetura do sistema visual; não declara componentes implementados.

## Princípios

- Sofisticado e acolhedor, feminino sem infantilização.
- Pink como identidade, com poucas cores simultâneas.
- Hierarquia forte, baixo ruído e conteúdo operacional em primeiro plano.
- Mobile-first, acessível e confortável para uso prolongado.
- Animações comunicam estado ou relação espacial; não são decoração contínua.
- Componentes e semântica permanecem consistentes entre web e mobile.

## Modos visuais

O produto terá duas aparências sobre os mesmos componentes:

| ID técnico | Nome             | Objetivo                                                                       |
| ---------- | ---------------- | ------------------------------------------------------------------------------ |
| `glass`    | Glass Mode       | Identidade imersiva, translúcida e expressiva sobre background da marca        |
| `light`    | White/Light Mode | Superfícies claras, contraste estável e menor carga visual para uso prolongado |

`default` não deve ser o nome técnico de um modo. Ele representa qual tema o produto escolheu como padrão em determinado experimento ou versão. Isso permite trocar o padrão sem renomear tokens ou migrar preferências.

O modo ativo altera somente tokens e ativos visuais. Estrutura, conteúdo, permissões, comportamento e hierarquia de componentes não devem divergir entre os modos. Correções funcionais não podem ser duplicadas em duas árvores de UI.

Até haver teste com usuários, nenhum modo foi aprovado como padrão definitivo. Glass é o candidato inicial. A preferência pode ser armazenada por usuário e sincronizada opcionalmente, com fallback local antes da autenticação.

## Arquitetura de tokens

Os componentes usam tokens semânticos, nunca cores específicas do modo:

```text
theme
├── color
│   ├── background.canvas
│   ├── background.scrim
│   ├── surface.primary
│   ├── surface.secondary
│   ├── surface.raised
│   ├── surface.interactive
│   ├── border.subtle
│   ├── border.strong
│   ├── text.primary
│   ├── text.secondary
│   ├── text.muted
│   ├── action.primary
│   ├── action.primaryHover
│   ├── focus.ring
│   └── status.{success|warning|danger|info}
├── effect
│   ├── blur.{surface|overlay|navigation}
│   ├── saturation.surface
│   └── shadow.{surface|raised|focus}
├── radius.{sm|md|lg|xl|pill}
├── space.{...}
├── typography.{...}
└── motion.{duration|easing}
```

Tokens de marca, tokens semânticos e tokens de componente são camadas diferentes. Um componente pode usar `surface.primary`; ele não deve conhecer um valor RGBA ou o caminho de um background.

## Componentes compartilhados

Começar com componentes que tenham uso real: `Button`, `IconButton`, `Card`, `Input`, `Select`, `Checkbox`, `Modal`, `Sheet`, `Avatar`, `Badge`, `Tabs`, `NavigationItem`, `ListRow` e `BottomNavigation`. Variantes representam função (`primary`, `secondary`, `danger`, `quiet`) e densidade, sem criar componentes `GlassCard` e `WhiteCard` paralelos.

Estados obrigatórios: default, hover quando aplicável, pressed, focus-visible, selected, disabled, loading, error e success. Toda informação transmitida por cor precisa de texto, ícone ou outra pista.

## Backgrounds oficiais

- Desktop: [`assets/brand/backgrounds/desktop.png`](../assets/brand/backgrounds/desktop.png), 1672 × 941.
- Retrato/mobile: [`assets/brand/backgrounds/portrait.png`](../assets/brand/backgrounds/portrait.png), 941 × 1672.

No Glass Mode, o background cobre o viewport, permanece estável durante a navegação principal e recebe scrim quando necessário para preservar contraste. Evitar reposicionamento que coloque áreas muito claras atrás de texto. Em telas extensas, o conteúdo rola sobre uma camada fixa ou controlada; não repetir a imagem como mosaico.

No Light Mode, o background de marca pode aparecer em áreas de entrada, onboarding ou destaque. Telas operacionais usam canvas claro e superfícies opacas.

## Alternância e experimento

Durante o desenvolvimento, disponibilizar seletor de tema apenas em modo de desenvolvimento ou feature flag interna. O seletor troca a mesma rota e o mesmo estado de dados imediatamente, permitindo comparação real.

Registrar nos testes: legibilidade, fadiga percebida, velocidade para localizar ações, preferência declarada e problemas por dispositivo. Avaliar listas longas, formulários, agenda densa, tabelas, erros, teclado aberto e uso sob iluminação forte.

## Acessibilidade e fallback

- Validar contraste sobre os backgrounds reais em ambos os modos; transparência nominal não garante contraste.
- Respeitar `prefers-reduced-motion` e preferência equivalente no mobile.
- Quando o sistema solicitar redução de transparência, blur não for suportado ou o desempenho cair, aumentar opacidade da superfície e remover blur sem alterar layout.
- Foco por teclado deve ser claramente visível no web.
- Alvos de toque devem respeitar no mínimo 44 × 44 pontos lógicos.
- Texto operacional não deve ser colocado diretamente sobre o background.

## Referências e implementação

A especificação detalhada está em [14-GLASS-MODE.md](14-GLASS-MODE.md). Screenshots ficam em [`assets/references/design/glass-mode/`](../assets/references/design/glass-mode/README.md).

Não adicionar biblioteca visual ou de blur sem justificar compatibilidade web/mobile, peso, desempenho e manutenção. Quando o código existir, tokens deverão morar em package próprio apenas se houver consumidores reais entre aplicações.

## Biblioteca padrão de componentes — adotado em 2026-09-22

**HeroUI é o padrão para novos componentes e páginas.** Antes de implementar qualquer controle,
consultar o [catálogo oficial](https://heroui.com/docs/react/components) e sua API na versão instalada.
Usar os componentes HeroUI para botões, inputs, cards, tabelas, toast, spinner, skeleton, dropdown,
busca, modais, dialogs, breadcrumbs e demais equivalentes disponíveis. Adaptar tokens e composição
à marca; não substituir por controles nativos estilizados, shadcn ou componentes caseiros por hábito.
Exceções devem atender pedido explícito do usuário ou limitação concreta documentada.
HTML semântico continua apropriado para estrutura, títulos, listas e conteúdo.

- Admin web: `@heroui/react` e `@heroui/styles` 3.2.6, compatíveis com React 19 e Tailwind CSS 4.
  Essa dependência foi adicionada para usar os comportamentos acessíveis e componentes solicitados;
  a alternativa anterior era Base UI/shadcn. Não remover controles existentes em uma migração ampla.
- Mobile nativo: consultar HeroUI Native e sua compatibilidade com Expo antes da adoção; o pacote
  React web não pode ser importado automaticamente nos aplicativos nativos.
- Referências pessoais do **21st.dev** serão selecionadas pelo usuário posteriormente. Composições
  e animações específicas podem complementar HeroUI; não são autorização para importar templates
  ou novas dependências indiscriminadamente.
- A referência visual desta etapa é
  [`glass_desktop_design.png`](../assets/references/ui-inspiration/glass_desktop_design.png).
  Ela inspira a composição e não determina funcionalidades, permissões ou dados reais.

### Rascunho da Home do Gestor

Implementado na Home oficial `/clinics/:clinicId`, destino existente após login e conclusão do onboarding. `/dashboard` mantém a demonstração pública da mesma composição (`/home` é seu alias). Layout Glass responsivo, sidebar
recolhível, navegação móvel, cabeçalho, atalhos, clientes do dia, atividades, resumo e meta ilustrativos.
Os backgrounds oficiais são servidos pelas cópias idênticas em `apps/admin/public/brand/`.

`components/manager/` contém a composição e fixtures; `hooks/use-manager-layout.ts` controla sidebar
e busca Ctrl/⌘ K. A seção ativa fica no mesmo shell, sincronizada com `?secao=` sem remontar a
página. Título, placeholder e resultados da busca seguem a seção. A busca filtra páginas e exemplos
da seção atual, abre por teclado ou botão, e oferece estado vazio. Ações ainda não construídas abrem
um Modal HeroUI explicando o protótipo.
Cards, Button, Avatar, Chip, SearchField, Modal, ProgressBar e Table são HeroUI, com CSS e tokens do
experimento em `app/dashboard/manager.css`. Não foi criado um package compartilhado sem consumidores reais.

A Home autenticada recebe nome e status reais do contexto autorizado da clínica e nome de exibição
Firebase (fallback “Gestor” quando ausente). Agenda e clientes autenticados usam a API (ADR-012); na demonstração usam fixtures. Serviços,
estoque, marketing, relatórios e resumos ainda possuem exemplos identificados; financeiro inclui
o cadastro Stripe Connect em teste (ADR-016), sem checkout ou conciliação implementados. Essas fixtures
nunca são fallback para erro de API. A rota continua protegida pelo contexto e `clinic:manage`.
O layout recebe propriedades; a demonstração pública não importa nem consulta o contexto autenticado.

Configurações respeita `settings:manage` e, na clínica autenticada, mostra o cadastro persistido:
nome, identificador, situação, código, contato do onboarding, fuso, idioma, moeda, ocupações,
serviços e equipe. A página pública e o tema têm editores próprios. Agenda e Financeiro
concentram os controles de expediente e pagamentos. A conta no cabeçalho abre um menu com Minha
conta, Configurações e Sair. O gestor não troca de clínica. A lista `/clinics` continua sendo a
entrada após o login e o retorno quando o acesso é negado. Clínicas em rascunho mantêm o atalho ao
onboarding conforme `onboarding:manage`. Nenhuma migration ou mudança no fluxo de login foi necessária. O cache visual
distingue UID, clínica e revisão de autorização; respostas de acesso negado invalidam a entrada e a
interface não reutiliza contexto de outra sessão.
O painel de gestão abre em modo translúcido. **Ajustar design** permite personalizar a aparência
nesse navegador. O material e a paleta acompanham a navegação do painel conforme o guia de Glass Mode.

Validação inicial: conferir desktop/mobile, sidebar, busca por teclado, foco/Escape, modal e ausência
de overflow. Contraste formal, fadiga visual e performance em dispositivos modestos continuam
critérios de avaliação do experimento, não garantias já comprovadas.

### Navegação de Configurações

Configurações reúne Dados do espaço, Vitrine e site, Personalização, Contato, Equipe, Serviços
e Rotina. A barra quebra em duas colunas no celular. Vitrine e tema preservam seus editores,
Contato, Equipe e Serviços mostram os dados cadastrados, e Rotina abre Agenda e Financeiro.
A edição do cadastro de equipe e catálogo segue em preparação.

### Boas-vindas e novidades

Depois de concluir o onboarding, a gestora com acesso à Home entra no painel com as boas-vindas
abertas. Os atalhos de abrir e copiar a vitrine aparecem quando a leitura autenticada confirma
que ela está publicada. Ao iniciar o tour, o modal dá lugar a um balão que aponta para cada
controle (`apps/admin/components/manager/manager-tour.tsx`). Cada etapa (Início, Serviços,
Agenda, Vitrine, Clientes, extras do menu e fim) tem vários pontos; o painel escurece em volta do
ponto atual, mas **nada é bloqueado**: a pessoa pode tocar e usar a tela. Pontos com "Faça agora"
esperam um toque real no controle realçado (ex.: Novo serviço, Horários, Adicionar cliente) e
podem ser pulados. Com um modal do painel aberto, o tour entra em pausa e volta quando ele fecha;
o balão também pode ser minimizado. O alvo é achado por `data-manager-spotlight`, seletor CSS ou
rótulo do botão, com o título da seção como reserva. No celular o balão vira uma folha acima da
barra de navegação. O sino abre **Novidades e avisos**.

**Primeiros passos** (`first-steps.tsx`) é um balão flutuante em todas as seções, com anel de
progresso e o próximo passo, até a lista estar completa ou ser ocultada. Um toque abre a lista.

**Telas de estado** (404, sem acesso, entrar, erro, sem conexão) usam `StatusPage` e
`StatusArt` (ilustrações em SVG próprio) em `apps/web/components/status` e
`apps/admin/components/status` (cópias mantidas em sincronia). `AppStatus` com `alert` usa a
mesma tela. Queda de internet mostra um aviso flutuante (`ConnectionWatcher`) e o service worker
serve `/offline.html` quando uma navegação falha sem conexão.

**Modo leve** (`apps/admin/lib/performance.ts` e `app/perf-lite.css`): em aparelhos com
`deviceMemory <= 4` ou que não sustentam ~40 fps, `<html data-perf="lite">` desliga o desfoque
ao vivo (backdrop-filter), brilhos com blur animados e entradas em cascata dos modais. Pode ser
forçado em **Ajustar design → Modo leve**.

O rodapé do Início oferece **Debug → Simular boas-vindas** para reabrir esse mesmo modal e testar
as entradas do tour e da vitrine. **Debug → Voltar ao onboarding** exige `onboarding:manage` e
abre uma cópia temporária do cadastro original, com todas as etapas acessíveis. Campos, imagens
e paleta podem ser experimentados na aba. A conclusão simulada abre as boas-vindas. A simulação
não grava o cadastro, cria conta Stripe ou publica a vitrine.

O modal usa HeroUI e o tema atual. O catálogo fica em
`apps/admin/components/manager/manager-updates.ts`, em ordem do mais recente ao mais antigo.
Use um ID novo por versão ou aviso. A primeira entrada com `autoOpen: true` abre uma vez por
usuária e clínica no navegador. A leitura fica no armazenamento local. As boas-vindas têm
prioridade na chegada do onboarding. Para incluir um GIF ou WebP animado em boas-vindas ou em
uma atualização, adicione o arquivo e um quadro estático em `apps/admin/public` e configure
`src`, `still` e `alt`. O quadro estático atende a preferência por movimento reduzido.

A prévia pública do painel em `/dashboard?boas-vindas=1` usa somente dados de demonstração.

### Paletas do espaço — 2026-10-20

A escolha de paleta agora é funcional na etapa Clínica do onboarding e nas Configurações do
admin: Padrão (rosa), Grafite, Violeta, Dourado, Esmeralda e Azul. O seletor apresenta quadrados
com duas cores em diagonal e seleção indicada por check e contorno. A paleta é salva por clínica,
aplica-se ao onboarding e painel e pode ser alterada depois. Isso substitui a restrição de seletor
apenas experimental para **paletas**; Glass/Light continuam sendo modos distintos. Persistência,
compatibilidade e limites estão na [ADR-015](decisions/ADR-015-TEMAS-DO-ESPACO.md).
