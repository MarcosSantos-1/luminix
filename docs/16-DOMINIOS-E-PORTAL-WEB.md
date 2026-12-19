# Domínios e portal web — operação e roadmap

## Mapa adotado

| Endereço                            | Projeto Vercel   | Pasta                | Estado                                               |
| ----------------------------------- | ---------------- | -------------------- | ---------------------------------------------------- |
| `luminix.beauty/`                   | `luminix-web`    | `apps/web`           | Landing responsiva, caminhos de gestão e cliente     |
| `luminix.beauty/acesso`             | `luminix-web`    | `apps/web`           | Orientações para clientes; sem coleta de credenciais |
| `luminix.beauty/c/<slug>`           | `luminix-web`    | `apps/web`           | Página real por publicação opt-in; demo separada     |
| `luminix.beauty/c/<slug>/meu-plano` | `luminix-web`    | `apps/web`           | Aviso sem login/dados privados                       |
| `www.luminix.beauty`                | `luminix-web`    | `apps/web`           | Redirect 308 para o domínio principal cadastrado     |
| `app.luminix.beauty/`               | `luminix-admin`  | `apps/admin`         | Sem sessão → `/login`; com sessão → clínica          |
| `app.luminix.beauty/cadastro`       | `luminix-admin`  | `apps/admin`         | Cadastro da gestora (Firebase)                       |
| `app.luminix.beauty/login`          | `luminix-admin`  | `apps/admin`         | Login da gestora (Firebase)                          |
| URL `luminix-client.vercel.app`     | `luminix-client` | `apps/mobile-client` | Revisão do shell mobile, não portal web              |

Referência: [ADR-008](decisions/ADR-008-DOMINIOS-E-PORTAL-WEB.md).

## Comandos

```bash
pnpm install
pnpm dev:web
pnpm build:web
pnpm lint:web
pnpm typecheck:web
pnpm test:web
pnpm check
pnpm vercel:web:preview
# Publicação somente com intenção explícita:
pnpm vercel:web:production
```

Web local usa porta 3001 e admin usa 3000. Todos os projetos Vercel conectados usam `master` para
Production e demais branches/PRs para Preview. O CI GitHub valida o workspace, mas não bloqueia por
si só o deploy Git da Vercel. Validar Preview e CI antes de integrar mudanças em `master`.

Na fase inicial autorizada, entrega validada segue commit/push direto em `master`, conforme
AGENTS.md. O script manual de Preview usa `--target preview` explicitamente.

`NEXT_PUBLIC_ADMIN_URL` define o destino da gestão. `API_URL` é server-only e aponta para
`https://luminix-api.fly.dev` por padrão; em desenvolvimento pode apontar à API local.
Aplicar as migrations de páginas públicas (0020 a 0023) e publicar a API antes do web e do admin.
Para invalidar o cache após alterações, configurar o mesmo `CLINIC_CACHE_SECRET` no web
(Vercel) e na API (Fly). Configurar `PUBLIC_CLINIC_WEB_ORIGIN` na API com a origem HTTPS pública do
web. A ausência da notificação mantém a atualização por janela de até um minuto.

## Roadmap

1. **Base e topologia — implementadas nesta etapa.** Shell web, rotas, testes da fixture, projetos e
   associações de domínio. Nenhum cadastro real é inventado a partir do slug.
2. **Clínicas publicáveis na API — implementado.** Migration 0020, publicação opt-in e projeção
   pública restrita de clínica ativa. GET/PUT autenticados em `/clinics/:ref/publication` exigem
   `settings:manage`; GET público `/public/clinics/:slug` retorna 404 para não publicada/inativa.
3. **Página real da clínica — implementada.** Tema e dados salvos, serviços ativos por categoria,
   frases introdutórias, localização, horários e redes opcionais. A revisão do onboarding sugere a
   capa, oferece publicação e entrega o link para compartilhar. A gestão permite personalizar
   a vitrine, publicar e retirar do ar. Agendamento online e editor das frases seguem pendentes.
   Páginas em `noindex` durante preparação. Contrato e segurança: [ADR-021](decisions/ADR-021-PAGINAS-PUBLICAS-DAS-CLINICAS.md).
4. **Portal privado — pendente.** `/acesso` orienta clientes e sinaliza que o portal está em preparação;
   não solicita CPF/senha nem simula autenticação. Implementar identidade CPF/senha e recuperação segura conforme
   ADR-002 e documentação de autenticação. A API valida identidade + vínculo + clínica em cada
   operação; testar alteração de URL, IDs de outra clínica e vínculo removido. Só depois conectar
   `/meu-plano` a dados reais. `noindex` não é proteção de acesso.
5. **Admin e ambientes — pendente.** Cadastro em `/cadastro` e login em `/login` usam Firebase da
   equipe. Separar Preview/Production antes de dados reais, revisar cookies host-only, CORS,
   recuperação de conta e configuração Firebase dos domínios autorizados.
6. **Cutover DNS — ação manual abaixo.** Confirmar Production, HTTPS, rotas e redirects antes de
   distribuir links. Não apontar DNS para um projeto sem deployment Production válido.
7. **Semi-white-label — posterior.** Domínios personalizados verificados apontam ao mesmo web e são
   mapeados à clínica; admin continua compartilhado. Não implementar por suposição de Host header.

## Hostinger: ativar domínio quando estiver pronto

Manter registro e nameservers na Hostinger. Não é necessário transferir domínio ou comprar outro.
Na Vercel, consultar:

- `luminix-web → Settings → Domains`;
- `luminix-admin → Settings → Domains`.

Snapshot obtido da API de configuração Vercel em 2026-09-15 (revalidar no painel antes de aplicar):

| Tipo  | Nome na Hostinger | Conteúdo                               | TTL |
| ----- | ----------------- | -------------------------------------- | --- |
| A     | `@`               | `216.198.79.1`                         | 300 |
| A     | `@`               | `64.29.17.1`                           | 300 |
| CNAME | `www`             | `f0c83549c09391b8.vercel-dns-017.com.` | 300 |
| CNAME | `app`             | `c12064a3d544a40c.vercel-dns-017.com.` | 300 |

Os dois A são a lista recomendada de IPv4 no snapshot. Substituir o A antigo de `@` (`2.57.91.91`),
sem mantê-lo junto dos destinos Vercel. Substituir o CNAME antigo de `www` (`luminix.beauty`) pelo
destino recomendado. Verificar conflitos A/AAAA/CNAME **apenas nesses nomes**. Preservar MX, TXT e
demais registros de email/verificação. DNS não contém caminhos `/c/...`.

Depois de propagação, confirmar `Valid Configuration` nos dois projetos e SSL provisionado, testar
home, `/c/demonstracao`, 404 de clínica desconhecida, `/home` no admin e redirect `www`.

```bash
vercel domains inspect luminix.beauty
vercel domains inspect app.luminix.beauty
```

Rollback DNS: restaurar o A e CNAME anteriores acima; guardar export/snapshot completo antes de
qualquer edição. Propagação/cache impede rollback instantâneo. Rollback de código usa deployment
Vercel anterior validado, não restauração manual de banco.

Documentação oficial: [domínio com DNS externo](https://vercel.com/docs/domains/set-up-custom-domain).

## Site público e documentos legais — 2026-11-02

Landing reorganizada em apresentação, benefícios, configuração guiada, área da cliente, FAQ
expansível e footer. Header e footer em `components/marketing`; estilos em `app/marketing.css`.
Navegação mobile e FAQ usam `details/summary` nativos: conteúdo semântico acessível sem instalar
HeroUI (não presente no web) apenas para duas divulgações. O admin mantém HeroUI nos controles.
A prévia de agenda é ilustrativa; removidas alegações de adoção e métricas não comprovadas.

`/acesso` deixa de pedir CPF/senha em formulário sem backend. Oferece orientação para falar com o
estabelecimento, demonstração explicitamente identificada e caminho separado à gestão. Não cria
busca pública de clínicas ou acesso a agendamentos que ainda não existem.

`/termos` e `/privacidade` são documentos públicos preliminares v0.1, datados de 2026-11-02.
A pedido do usuário, nome do responsável é fictício e identificado como tal; razão social,
CPF/CNPJ, endereço e canal de contato permanecem a preencher. Não foi inventado CNPJ ou e-mail
operacional. Completar identidade, canal, retenção, transferências e revisão jurídica antes de
clientes reais. Links do cadastro abrem o domínio público em nova aba para preservar preenchimento.
A apresentação dessas páginas não implementa registro versionado do aceite (TD-005).

Referências utilizadas: [LGPD, texto atualizado](https://www2.camara.leg.br/legin/fed/lei/2018/lei-13709-14-agosto-2018-787077-normaatualizada-pl.html)
e [ANPD — Direitos dos titulares](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados-1/direito-dos-titulares).

## Validação operacional — 2026-11-03

Migration `0020_public_clinic_pages.sql` aplicada no destino Neon confirmado
`ep-bitter-fog-acchavo1.sa-east-1.aws.neon.tech/neondb`. Nenhum perfil publicado automaticamente.
API publicada no Fly; `/health` retorna 200 e slug desconhecido retorna 404 pela nova projeção.
`pnpm check` passou: 108 testes API, 23 admin e 4 web, além de lint, TypeScript e builds.
Revisão visual local em desktop e mobile (320/390 px), navegação por categorias e termos.
Editor de frases, agendamentos e fluxo privado seguem explicitamente pendentes.

## Landing, funcionalidades e páginas de anúncio — 2026-11-14

Home refeita (mobile first, com fotos) e posicionada como **ecossistema de gestão**, não agenda:
agenda é um módulo entre financeiro, estoque, equipe, relatórios, marketing, WhatsApp com IA e
app do cliente. Oferta informada pelo usuário: 12 dias grátis sem cartão, Pix ou cartão,
mensal R$ 99,90 e anual R$ 900,00.

| Rota               | Conteúdo                                                    | Fonte dos textos  |
| ------------------ | ----------------------------------------------------------- | ----------------- |
| `/`                | Hero, o que é, para quem, ecossistema, começar, planos, FAQ | `app/page.tsx`    |
| `/funcionalidades` | Estilo documentação: menu lateral com busca + tópicos       | `lib/features.ts` |
| `/para/<slug>`     | Páginas de anúncio sem menu, uma por público                | `lib/ad-pages.ts` |

Slugs de anúncio: `seu-espaco` (geral), `tatuagem` (tema grafite), `estetica` (clínicas,
massoterapia e quiropraxia), `cabeleireiras`, `manicures`. Novo público = novo item em
`lib/ad-pages.ts`; slug desconhecido responde 404 (`dynamicParams = false`).

Organização: componentes em `components/landing`, estilos em `app/landing.css` (escopo `.lp`,
tokens em variáveis; `data-theme="graphite"` troca a paleta), anúncios em `app/para/ads.css`,
docs em `app/funcionalidades/docs.css`. Constantes comerciais (dias de teste, preços, WhatsApp,
e-mail, URL do vídeo) em `lib/site.ts`; etiquetas de módulos em `lib/modules.ts`. Imagens em
`public/landing/*.webp`, geradas a partir de `referencias/Luminix-Page/assets` (fora do repositório; 48 MB em
PNG viraram 1,2 MB). `/acesso`, `/termos` e `/privacidade` seguem com `components/marketing`.

Pendências conhecidas:

- `SUPPORT_WHATSAPP_URL` e `SUPPORT_EMAIL` são provisórios; `DEMO_VIDEO_EMBED_URL` vazio mostra
  "Vídeo em produção" no modal.
- Selos "Disponível"/"Em breve" em `lib/features.ts` e `lib/modules.ts` foram estimados; revisar
  contra o que o painel entrega. WhatsApp com IA, imagens por IA, app do cliente, anamnese e
  pagamentos online estão como "em breve".
- Retratos dos cartões "Para quem" vieram com moldura embutida; regenerar sem moldura.
- Trocar o mockup ilustrado por capturas reais do painel; adicionar depoimentos quando houver.
- Indexação (2026-12-19): o layout continua `noindex` por padrão; home, `/funcionalidades` e
  páginas legais ligam a indexação por `marketingMetadata` (`lib/site.ts`), que também põe a
  prévia de link `public/og/luminix.jpg` (1200×630, JPEG pequeno para o WhatsApp). `/para/*` tem a
  prévia, mas segue `noindex`. `robots.txt` e `sitemap.xml` saem de `app/robots.ts` e
  `app/sitemap.ts` (lista em `INDEXED_PATHS`).
- Sites dos espaços (`/c/*`) seguem `noindex`, com prévia própria (nome, frase e logo ou foto do
  espaço), nunca a imagem do Luminix, que é anúncio para donas e não para as clientes.
- `/acesso` e páginas legais ainda usam o cabeçalho antigo.
- Planejado pelo usuário: seção por tipo de negócio na home e mais páginas de nicho (barbearia,
  depilação etc.).

### Anúncios (Instagram/Facebook)

- Apontar cada anúncio para a página do público correspondente em `/para/<slug>`, nunca para a
  home: menu e links extras são saídas antes do cadastro.
- O título da página deve repetir a promessa do anúncio; "12 dias grátis, sem cartão" aparece
  na primeira dobra.
- Antes de investir: Pixel da Meta com API de Conversões, evento no clique do botão e evento de
  cadastro concluído em `app.luminix.beauty` (outro domínio), e UTM em todos os links. Repassar
  os UTMs da landing para o link de cadastro ainda não está implementado.
- Testar o cadastro completo dentro do navegador do Instagram; login social costuma falhar ali.
- Criativo: vídeo vertical de 15 a 20 s mostrando o sistema no celular; o mesmo vídeo serve ao
  modal da página.

## Área do cliente web — 2026-11-15

Implementada em `apps/web`, rota `/cliente`, mobile first com layout próprio para telas largas
(barra inferior adaptativa no celular, menu lateral a partir de 960 px). Substitui as orientações
de `/acesso` e o aviso de `/c/<slug>/meu-plano`, que agora redirecionam.

| Rota                    | Conteúdo                                                           |
| ----------------------- | ------------------------------------------------------------------ |
| `/cliente/entrar`       | Login por e-mail e senha (ADR-027; CPF não é credencial)           |
| `/cliente/cadastro`     | Cadastro da conta Luminix, com aceite dos termos                   |
| `/cliente/anamnese`     | Ficha nível I: foto obrigatória, sexo, nascimento, saúde           |
| `/cliente/espacos`      | Seletor (PR21): busca por nome (parcial) ou código, minimapa       |
| `/cliente`              | Home: destaques em slider, atalhos, próximos horários, serviços    |
| `/cliente/servicos`     | Busca, categorias, ordenação, filtro de promoção e detalhe         |
| `/cliente/agendar`      | Serviço, dia, horário e pagamento simulado; também remarca         |
| `/cliente/agenda`       | Semana/mês, linha do tempo do dia, próximos, remarcar e cancelar   |
| `/cliente/historico`    | Atendimentos e pagamentos, com totais                              |
| `/cliente/notificacoes` | Avisos com lido/não lido; sino na home                             |
| `/cliente/perfil`       | Dados, ficha, senha, notificações, idioma, ajuda, sobre, avaliação |

Sequência depois do cadastro (revisão de 2026-11-15): ficha de anamnese **da conta**, uma vez →
escolha do espaço por nome ou código → confirmação com minimapa do Google, logo e
endereço → tela de preparação → home. Nada é vinculado sem essa confirmação: os botões do site da
clínica levam a `/cliente?espaco=<slug>` e o slug só abre a confirmação daquele espaço.

Ao entrar em um espaço, a cliente marca se ele pode usar a ficha da conta (`shareAnamnesis`). Sem
a permissão, o espaço exige uma ficha própria antes do primeiro acesso. Fichas específicas por
tipo de espaço (níveis II–III) seguem pendentes. A busca aceita parte do nome (3+ caracteres, sem
diferenciar acentos ou maiúsculas), o código ou o endereço colado; só espaços publicados e ativos
aparecem, inclusive os de endereço personalizado ([ADR-028](decisions/ADR-028-DIRETORIO-PUBLICO-POR-NOME.md)).

O tema do espaço ativo (`data-theme`, mesmas seis paletas da vitrine) colore toda a área; telas
sem espaço usam o tema neutro `luminix`. No celular a barra inferior tem Histórico, Serviços,
Início (centro), Agenda e Perfil; agendar fica nos atalhos da home, nos serviços e na agenda.

Organização: telas em `app/cliente`, componentes em `components/client-app`, modelo e regras em
`lib/client-app`, estilos em `app/cliente/cliente.css` (escopo `.ca`). Os dados públicos do espaço
vêm da mesma projeção da vitrine por `GET /api/espacos/<slug>`; `GET /api/espacos?q=` combina o
endereço/código exato com `GET /public/clinic-search?q=` da API (até 8 resultados por nome, 60
requisições/minuto por IP, cache de um minuto por termo no web) e com as demonstrações.

### Estado: conta real desde 2026-11-16

Conta (Firebase), perfil, ficha, espaços e agendamentos vivem no servidor (ADR-029, migration
0034, rotas `/client/*` da API). Web e app usam a mesma conta. O aparelho guarda só o espaço ativo,
preferências e quais avisos foram lidos. O agendamento cai na agenda da clínica; com mais de uma
profissional para o serviço, a cliente escolhe (foto e nome) antes dos horários.

Fluxos guiados (2026-11-16): uma janela por vez no celular. Espaços: lista com "Acessar outro
espaço" → código (máscara `AA-0000`) ou nome → confirmação com mapa → escolha da ficha (da conta ou
só do espaço). Agendamento: serviço → profissional (quando houver escolha) → dia e horário →
pagamento (só se a clínica aceitar pagamento no app, `payment_preferences.accept_in_app`) →
revisão. No desktop do site o agendamento continua em uma página só. Ficha em etapas por nível,
com validade anual: ADR-030.

Configuração: `NEXT_PUBLIC_API_URL` e `NEXT_PUBLIC_FIREBASE_*` no web; `EXPO_PUBLIC_API_URL`,
`EXPO_PUBLIC_WEB_URL` e `EXPO_PUBLIC_FIREBASE_*` no app (ver `.env.example` de cada um).
Pendências conhecidas em TD-012. Espaços de demonstração não aceitam vínculo (não existem no banco).

### Aplicativo Expo — iniciado em 2026-11-15

`apps/mobile-client` usa Expo 57 com `expo-router`. Preview web local: `pnpm dev:mobile-client`
e abrir a versão web (porta 8081). Para usar o diretório publicado no simulador ou aparelho,
configure as duas origens HTTPS do exemplo. Depois de mudar as origens, reinicie o Metro com
`pnpm --filter @luminix/mobile-client exec expo start --clear`.

| Rota                   | Conteúdo                                                            |
| ---------------------- | ------------------------------------------------------------------- |
| `/` (`app/index`)      | Login, ficha inicial quando necessária e seleção em Meus espaços    |
| `/boas-vindas`         | Apresentação em três páginas com paralaxe e troca de tom            |
| `/entrar`, `/cadastro` | Login e cadastro por e-mail, com provedores conforme a plataforma   |
| `/permissoes`          | Notificações, localização e câmera, pedidas uma a uma, com o motivo |
| `/espacos`             | Encontrar espaço: código com máscara `AA-0000` ou nome (parcial)    |
| `/espaco/<slug>`       | Confirmação: localização, nome, endereço e tela de preparação       |
| `/(tabs)`              | Início (centro), Serviços, Agenda, Histórico e Perfil               |

Organização: rotas em `app/`, tema e paletas em `src/theme.ts` (as mesmas seis do web), estado em
`src/store.tsx` (AsyncStorage), leitura pública em `src/api.ts` e componentes animados em `src/ui`.
A busca e os dados do espaço vêm de `EXPO_PUBLIC_WEB_URL` (`/api/espacos`), que por isso aceita
leitura cross-origin. Animações usam só `Animated` do React Native, sem dependência extra.

Estado e limites:

- O login usa Firebase. A API fornece a conta, os vínculos e a ficha.
- Início e Serviços leem o diretório publicado. Agenda e Histórico usam os agendamentos da API.
  A cliente pode confirmar presença pelos detalhes de um horário futuro na Agenda.
- A agenda consulta os dias de abertura, os pacotes e os meios de pagamento do espaço. Sinal Pix,
  confirmação de presença, retomada do checkout e comprovantes usam os endpoints autenticados.
- No iOS, Apple usa a capability do App ID. Google nativo precisa de um build com o SDK e
  `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. O iOS também usa `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`;
  no Android, registrar o package e a impressão SHA-1 de cada assinatura no projeto Google.
  Os IDs são públicos. As chaves privadas dos provedores ficam fora do app.
- No celular a localização abre o aplicativo de mapas; o minimapa embutido existe só na versão
  web do app. Mapa nativo (`react-native-maps` ou WebView) fica para a próxima etapa.
- Faltam: ícone e splash, EAS/builds, push real, deep link `luminix://espaco/<slug>`, armazenamento
  seguro da sessão e mover tipos/regras comuns para `packages/contracts`.
- Publicar nas lojas só depois da identidade real e do vínculo validado pela API (itens 1 e 2).
