/**
 * Conteúdo da página /funcionalidades.
 * Para adicionar um tópico, inclua um item em `featureGroups`. Para ilustrar um tópico,
 * preencha `media` com uma imagem, um clipe curto (MP4 sem som, em loop), um GIF ou um vídeo
 * incorporado; `gallery` mostra imagens extras em miniatura logo abaixo.
 * As capturas em /public/funcionalidades saem do painel real com dados fictícios.
 * `status` controla o selo "Disponível" / "Em breve" — revise conforme os lançamentos.
 */

export type FeatureStatus = 'disponivel' | 'em-breve'

export type FeatureImage = { src: string; alt: string }

export type FeatureMedia =
  | ({ type: 'image' | 'gif' } & FeatureImage)
  | { type: 'clip'; src: string; poster: string; alt: string }
  | { type: 'video'; src: string; title: string }

export type Feature = {
  id: string
  title: string
  status: FeatureStatus
  summary: string
  points: string[]
  media?: FeatureMedia
  gallery?: FeatureImage[]
  faq?: { question: string; answer: string }[]
}

export type FeatureGroup = { title: string; features: Feature[] }

const shot = (name: string, alt: string): FeatureMedia => ({
  type: 'image',
  src: `/funcionalidades/${name}.webp`,
  alt,
})

const clip = (name: string, alt: string): FeatureMedia => ({
  type: 'clip',
  src: `/funcionalidades/${name}.mp4`,
  poster: `/funcionalidades/${name}-poster.webp`,
  alt,
})

const thumb = (name: string, alt: string): FeatureImage => ({
  src: `/funcionalidades/${name}.webp`,
  alt,
})

export const featureGroups: FeatureGroup[] = [
  {
    title: 'Começando',
    features: [
      {
        id: 'visao-geral',
        title: 'Visão geral',
        status: 'disponivel',
        summary:
          'O Luminix é o painel de gestão para negócios de beleza e bem-estar: organiza o dia, cuida do dinheiro, atende seus clientes e ajuda a divulgar o seu trabalho.',
        points: [
          'Início com os clientes do dia, os próximos dias e as atividades recentes da equipe.',
          'Atalhos de um toque: novo agendamento, agenda semanal e adicionar cliente.',
          'Agenda, clientes, serviços, financeiro, estoque, marketing, relatórios e mídia no mesmo lugar.',
          'Funciona no navegador do computador e do celular, e pode ser instalado como app.',
        ],
        media: shot(
          'inicio',
          'Tela Início do Luminix com os clientes do dia e as atividades recentes',
        ),
      },
      {
        id: 'primeiros-passos',
        title: 'Primeiros passos',
        status: 'disponivel',
        summary:
          'O cadastro é guiado: uma etapa por vez, e você pode parar e continuar depois. Depois, um tour rápido mostra onde fica cada coisa.',
        points: [
          'Crie a conta com e-mail e senha — sem cartão.',
          'Informe o tipo do espaço, serviços, equipe, horários e regras.',
          'Sugestões prontas de serviços e produtos para o seu tipo de negócio.',
          'Tour guiado pelo painel na primeira entrada.',
        ],
        faq: [
          {
            question: 'Quanto tempo leva?',
            answer: 'Com serviços e horários em mãos, poucos minutos.',
          },
        ],
      },
      {
        id: 'busca-rapida',
        title: 'Busca e atalhos',
        status: 'disponivel',
        summary:
          'Encontre qualquer coisa sem sair do que está fazendo: clientes, serviços, produtos, páginas e ajustes.',
        points: [
          'Atalho Ctrl/⌘ + K abre a busca em qualquer tela.',
          'Resultados de clientes, serviços, promoções, produtos e configurações.',
          'Botão + para criar agendamento, cliente, produto ou lançamento de qualquer lugar.',
        ],
        media: clip('busca', 'Busca rápida do Luminix encontrando a página de Estoque'),
      },
      {
        id: 'avisos',
        title: 'Avisos e atividades',
        status: 'disponivel',
        summary:
          'O sino reúne o que precisa da sua atenção e o que a equipe fez, para nada passar batido.',
        points: [
          'Atendimentos sem conclusão, produtos acabando e aniversários do dia.',
          'Atividades da equipe: agendamentos, lançamentos, cadastros e estoque.',
          'Avisos no navegador e no celular, mesmo com o Luminix fechado.',
        ],
        media: shot('notificacoes', 'Painel de notificações com avisos e atividades novas'),
      },
    ],
  },
  {
    title: 'Agenda',
    features: [
      {
        id: 'agenda',
        title: 'Agenda',
        status: 'disponivel',
        summary:
          'Veja a semana ou o mês inteiro, abra cada atendimento e saiba na hora o que está confirmado, pago ou pendente.',
        points: [
          'Visualização por semana e por mês, com o dia de hoje em destaque.',
          'Status claros: agendado, confirmado, chegou, concluído, faltou, cancelado e remarcado.',
          'Ficha do atendimento com serviço, profissional, valor e situação do pagamento.',
          'Horários de funcionamento e pausas respeitados automaticamente.',
        ],
        media: clip('agenda', 'Agenda semanal, ficha de um atendimento e visão do mês'),
      },
      {
        id: 'novo-agendamento',
        title: 'Novo agendamento',
        status: 'disponivel',
        summary:
          'Marque um horário em poucos toques: cliente, serviço, profissional, dia e hora — sem conflito de agenda.',
        points: [
          'Clientes recentes à mão e cadastro rápido de cliente novo no meio do agendamento.',
          'Sessões de pacote da cliente aparecem primeiro, prontas para agendar.',
          'Escolha a profissional ou "sem preferência" para quem estiver livre.',
          'Horários disponíveis, fora do expediente e ocupados indicados na hora.',
        ],
        media: clip('novo-agendamento', 'Passo a passo de um novo agendamento no Luminix'),
      },
      {
        id: 'confirmacao',
        title: 'Confirmação, check-in e faltas',
        status: 'disponivel',
        summary:
          'Do lembrete à conclusão: confirme presença, faça o check-in e registre o pagamento sem planilha paralela.',
        points: [
          'Link de confirmação para a cliente, enviado por WhatsApp ou e-mail.',
          'Check-in na chegada, remarcar, "não veio" e cancelar em um toque.',
          'Registro de pagamento antes, durante ou depois do atendimento.',
          'Ao concluir, o estoque usado é baixado sozinho.',
        ],
        media: shot(
          'confirmacao',
          'Ficha de atendimento com check-in, remarcar, não veio e cancelar',
        ),
      },
      {
        id: 'feriados',
        title: 'Feriados e dias especiais',
        status: 'disponivel',
        summary:
          'O Luminix avisa os feriados que estão chegando e pergunta se você vai abrir — antes que alguém marque.',
        points: [
          'Para cada feriado: fechar, abrir normal ou abrir em outro horário.',
          'Férias e ausências da equipe aparecem no calendário do mês.',
          'Dias fechados ficam indisponíveis para agendamento pelo site e pelo app.',
        ],
        media: shot('agenda-feriados', 'Aviso de feriados chegando com opções de fechar ou abrir'),
        gallery: [thumb('agenda-mes', 'Agenda em visão de mês com feriados e férias da equipe')],
      },
      {
        id: 'rotina',
        title: 'Rotina e horários',
        status: 'disponivel',
        summary: 'O horário que se repete toda semana, do espaço e de cada profissional.',
        points: [
          'Dias de funcionamento, horário de abertura e fechamento.',
          'Intervalos e pausas, como almoço.',
          'Horários próprios para cada profissional.',
          'Copie um dia para os outros dias abertos em um toque.',
        ],
        media: shot('rotina', 'Configuração da rotina semanal com horários e intervalos'),
      },
    ],
  },
  {
    title: 'Clientes',
    features: [
      {
        id: 'clientes',
        title: 'Clientes',
        status: 'disponivel',
        summary:
          'Todas as suas clientes com contato, histórico e quanto já gastaram — e quem precisa de atenção.',
        points: [
          'Resumo: total de clientes, novas no mês, sumidas e aniversariantes.',
          'Busca por nome, telefone, e-mail ou CPF, com filtros.',
          'Selos como "aniversário no mês", "horário marcado" e "tem observações".',
          'Vouchers para presentear ou recompensar clientes.',
        ],
        media: shot('clientes', 'Lista de clientes com resumo de novas, sumidas e aniversariantes'),
      },
      {
        id: 'ficha-do-cliente',
        title: 'Ficha da cliente',
        status: 'disponivel',
        summary:
          'Tudo de uma cliente em uma tela: resumo, dados, histórico, pacotes e próximos horários.',
        points: [
          'Atendimentos, total gasto, última visita e cliente desde quando.',
          'Pacotes em andamento com as sessões que faltam.',
          'Atalhos para agendar, chamar no WhatsApp e dar voucher.',
          'Histórico completo de atendimentos.',
        ],
        media: shot('cliente-ficha', 'Ficha de uma cliente com resumo, pacote e alertas'),
      },
      {
        id: 'anamnese',
        title: 'Anamnese digital',
        status: 'disponivel',
        summary:
          'Ficha de avaliação preenchida pela cliente ou pela equipe, com alertas que aparecem na hora do atendimento.',
        points: [
          'Níveis de ficha conforme o tipo de atendimento do espaço.',
          'Contraindicações em destaque na ficha do atendimento (ex.: alergias, gestação).',
          'A cliente pode preencher antes, pelo site ou pelo app.',
          'Validade da ficha controlada automaticamente.',
        ],
        media: shot('agenda-ficha', 'Atendimento com alertas da anamnese: gestante e alergia'),
      },
      {
        id: 'area-do-cliente',
        title: 'Área do cliente',
        status: 'disponivel',
        summary:
          'Suas clientes agendam, confirmam presença e acompanham pacotes pelo site do seu espaço ou pelo app.',
        points: [
          'Agendamento online seguindo as suas regras e horários.',
          'Confirmar presença, remarcar e cancelar dentro do prazo que você definir.',
          'Uma conta para todos os espaços Luminix que a pessoa frequenta.',
          'Cor e destaques da área do cliente escolhidos por você, com prévia na hora.',
        ],
        media: shot('vitrine', 'Configurações de Vitrine e site com o editor da área do cliente'),
      },
      {
        id: 'whatsapp-ia',
        title: 'WhatsApp com IA',
        status: 'em-breve',
        summary: 'Um atendente virtual que responde seus clientes e marca horários por você.',
        points: [
          'Agendamento direto pela conversa.',
          'Confirmações e lembretes automáticos.',
          'Mensagem para aniversariantes.',
        ],
      },
    ],
  },
  {
    title: 'Serviços e estoque',
    features: [
      {
        id: 'servicos',
        title: 'Serviços',
        status: 'disponivel',
        summary: 'Seu catálogo com preço, duração e quem faz. Mudou aqui, mudou no site na hora.',
        points: [
          'Serviços por categoria, com preço fixo, "a partir de" ou "a combinar".',
          'Pausar um serviço tira ele do site sem apagar nada.',
          'Avisos de serviço sem profissional e de promoção rodando.',
          'Tabela de preços pronta para compartilhar.',
        ],
        media: shot('servicos', 'Catálogo de serviços com promoções e categorias'),
      },
      {
        id: 'pacotes',
        title: 'Pacotes e combos',
        status: 'disponivel',
        summary:
          'Venda várias sessões de um tratamento ou combos de serviços, e acompanhe cada sessão usada.',
        points: [
          'Preço do pacote, valor por sessão e quanto a cliente economiza.',
          'Validade em dias e quantas vendas estão em uso.',
          'Registrar venda e agendar sessões direto da ficha da cliente.',
        ],
        media: shot('pacotes', 'Pacotes de sessões com preço, validade e vendas'),
      },
      {
        id: 'aparelhos',
        title: 'Salas e aparelhos alugados',
        status: 'disponivel',
        summary:
          'Aparelhos e salas que dependem de agenda — inclusive equipamentos alugados por dia.',
        points: [
          'Cadastre aparelhos, fornecedor e valor do aluguel.',
          'Marque os dias de locação para liberar os serviços na agenda.',
          'Serviços que dependem de aparelho só aparecem nos dias disponíveis.',
        ],
        media: shot('aparelhos', 'Aparelhos alugados com datas de locação e serviços ligados'),
      },
      {
        id: 'estoque',
        title: 'Estoque',
        status: 'disponivel',
        summary:
          'Saiba o que tem, o que está acabando e o que cada atendimento consome — com baixa automática.',
        points: [
          'Produtos por categoria, com nível de aviso e valor em estoque.',
          'Controle de validade: vencendo e vencidos em destaque.',
          'Botões "Usei" e "Chegou" para ajustar em um toque.',
          'Sugestões de produtos para o seu tipo de espaço e histórico de movimentações.',
        ],
        media: shot('estoque', 'Estoque com produtos acabando, validade e valor em estoque'),
      },
    ],
  },
  {
    title: 'Dinheiro',
    features: [
      {
        id: 'financeiro',
        title: 'Financeiro',
        status: 'disponivel',
        summary: 'Entradas, saídas e o que ainda vai entrar no mês, sem planilha paralela.',
        points: [
          'Entradas, saídas, saldo do mês e previsão do que vai entrar.',
          'Atendimentos a receber, prontos para lançar com a forma de pagamento.',
          'Avisos de contas atrasadas ou vencendo.',
          'Lançamentos manuais de entrada e saída.',
        ],
        media: shot(
          'financeiro',
          'Financeiro com entradas, saídas, saldo e atendimentos a receber',
        ),
      },
      {
        id: 'contas-e-equipe',
        title: 'Contas fixas e pagamento da equipe',
        status: 'disponivel',
        summary:
          'Aluguel, luz e internet lembrados todo mês, e o custo de cada pessoa da equipe calculado.',
        points: [
          'Contas fixas com vencimento, valor previsto e baixa em um toque.',
          'Gráfico de para onde foi o dinheiro e comparação dos últimos meses.',
          'Salário, benefícios e comissão sobre os atendimentos de cada profissional.',
        ],
        media: shot('contas-fixas', 'Gráficos de despesas e contas fixas do mês'),
      },
      {
        id: 'relatorios',
        title: 'Relatórios',
        status: 'disponivel',
        summary:
          'Os números do seu negócio em gráficos simples, comparados com o período anterior.',
        points: [
          'Atendimentos, ticket médio, faltas, clientes novas, entradas e saldo.',
          'Ritmo da semana: o dia mais cheio e os horários preferidos.',
          'Clientes que voltaram, formas de pagamento e serviços mais procurados.',
          'Resultado por profissional e planilha para baixar.',
        ],
        media: shot('relatorios', 'Relatórios com indicadores do mês e gráfico dia a dia'),
      },
      {
        id: 'sinal',
        title: 'Sinal e regras de agendamento',
        status: 'disponivel',
        summary:
          'Defina como suas clientes podem marcar, cancelar e remarcar — e peça sinal por Pix para garantir o horário.',
        points: [
          'Antecedência mínima e até quantos dias à frente a agenda abre.',
          'Prazos para cancelar e remarcar, e regras para serviços especiais.',
          'Sinal por Pix do próprio espaço, com lista de sinais para conferir.',
          'Prévia das regras do jeito que a cliente vai ler.',
        ],
        media: shot('regras', 'Regras de agendamento, cancelamento e remarcação'),
        gallery: [thumb('regras-sinal', 'Configuração do sinal por Pix')],
      },
      {
        id: 'pagamento-online',
        title: 'Pagamento online pelo app',
        status: 'em-breve',
        summary: 'Cobrança com cartão e Pix direto pelo app, com o dinheiro caindo na sua conta.',
        points: ['Sinal e atendimento pagos online.', 'Acompanhamento dos recebimentos no painel.'],
      },
    ],
  },
  {
    title: 'Marketing',
    features: [
      {
        id: 'marketing-hoje',
        title: 'Marketing do dia',
        status: 'disponivel',
        summary:
          'O que postar hoje e amanhã, quem está fazendo aniversário e quem sumiu — tudo pronto para agir.',
        points: [
          'Postagens do dia com legenda para copiar e botão "Publiquei".',
          'Aniversariantes do mês e clientes sumidas há mais de 60 dias.',
          'Mensagem pronta para mandar pelo WhatsApp em um toque.',
          'Link do seu site para divulgar.',
        ],
        media: shot(
          'mk-hoje',
          'Marketing com postagens do dia, aniversariantes e clientes sumidas',
        ),
      },
      {
        id: 'calendario-de-postagens',
        title: 'Calendário de postagens',
        status: 'disponivel',
        summary: 'Planeje o que postar, onde e quando. Constância é o que faz o perfil crescer.',
        points: [
          'Calendário do mês com o que está planejado e o que já foi publicado.',
          'Ideias guardadas, prontas para ganhar uma data.',
          'Datas comemorativas do setor para não perder nenhuma.',
        ],
        media: shot('mk-calendario', 'Calendário mensal de postagens'),
      },
      {
        id: 'criativos',
        title: 'Criativos',
        status: 'disponivel',
        summary:
          'Artes, legendas, hashtags e prompts guardados em um só lugar, prontos para reaproveitar.',
        points: [
          'Situações: rascunho, aprovado, publicado e arquivado.',
          'Busca por título, legenda ou hashtag.',
          'Separação entre o que foi feito pela equipe e o que foi gerado por IA.',
        ],
        media: shot('mk-criativos', 'Biblioteca de criativos com artes e legendas'),
      },
      {
        id: 'promocoes',
        title: 'Promoções',
        status: 'disponivel',
        summary:
          'Desconto em porcentagem ou valor, por serviço e por período. O site mostra o preço riscado.',
        points: [
          'Início e fim definidos; a promoção sai do ar sozinha.',
          'Preço com desconto no site e na agenda.',
          'Texto pronto para copiar e mandar no WhatsApp.',
        ],
        media: shot('mk-promocoes', 'Promoção ativa com desconto e período'),
      },
      {
        id: 'marca-e-ia',
        title: 'Marca e IA',
        status: 'disponivel',
        summary:
          'A memória da sua marca: tom de voz, público, palavras e hashtags. Guia a equipe hoje e a IA amanhã.',
        points: [
          'Jeito de falar, para quem você fala e palavras que usa ou evita.',
          'Hashtags fixas e serviços em destaque.',
          'Identidade visual puxada da sua vitrine: logo, cores e fotos.',
        ],
        media: shot('mk-marca', 'Aba Marca e IA com identidade visual e tom de voz'),
      },
      {
        id: 'imagens-ia',
        title: 'Artes e legendas por IA',
        status: 'disponivel',
        summary: 'Artes para posts e legendas criadas no estilo do seu espaço, para você aprovar.',
        points: [
          'Crie peças para promoções, datas comemorativas e campanhas do seu espaço.',
          'Use as cores, os serviços e o tom de voz da sua marca.',
          'Revise, aprove e baixe as artes pela biblioteca de Criativos.',
        ],
      },
    ],
  },
  {
    title: 'Seu espaço',
    features: [
      {
        id: 'pagina-do-espaco',
        title: 'Site do seu espaço',
        status: 'disponivel',
        summary:
          'Um site próprio com serviços, fotos, horários e contato — editado clicando direto na página.',
        points: [
          'Formatos de página prontos e fundo à sua escolha.',
          'Capa, informações, serviços e galeria editáveis com prévia na hora.',
          'Botões para agendar e para a área do cliente.',
          'Publique ou tire do ar quando quiser; o endereço é seu.',
        ],
        media: shot('editor-site', 'Editor do site público do espaço com prévia ao vivo'),
      },
      {
        id: 'midia',
        title: 'Mídia',
        status: 'disponivel',
        summary:
          'O acervo de fotos do seu espaço: clientes, antes e depois, marketing e equipe — privado e organizado.',
        points: [
          'Pastas prontas e pastas suas, com lixeira.',
          'Envie várias fotos de uma vez, arrastando para a tela.',
          'Fotos por cliente e por atendimento.',
          'Privado: só a sua equipe vê.',
        ],
        media: shot('midia', 'Acervo de fotos com pastas de clientes, antes e depois e marketing'),
      },
      {
        id: 'equipe',
        title: 'Equipe e acessos',
        status: 'disponivel',
        summary: 'Cada pessoa da equipe com seu acesso, seus horários e seu nível de permissão.',
        points: [
          'Níveis de acesso: quem gerencia, quem atende, quem recepciona.',
          'Convite por e-mail ou link de acesso, sem senha para decorar.',
          'Horários, serviços e comissões por profissional.',
          'Você decide quem vê o quê.',
        ],
        media: shot('equipe', 'Equipe com profissionais, cargos e níveis de acesso'),
      },
      {
        id: 'personalizacao',
        title: 'Personalização do painel',
        status: 'disponivel',
        summary:
          'Deixe o painel com a sua cara: cores, efeito de vidro e modo leve para celulares simples.',
        points: [
          'Temas Padrão, Grafite, Violeta, Dourado, Esmeralda e Azul.',
          'Ajuste de opacidade, desfoque, saturação e cor do vidro.',
          'Modo leve com menos efeitos, mais rápido em aparelhos simples.',
        ],
        media: clip(
          'temas',
          'Troca de tema do painel entre rosa, violeta, esmeralda, dourado e grafite',
        ),
        gallery: [thumb('personalizacao', 'Configurações de personalização e avisos no navegador')],
      },
    ],
  },
]

export const allFeatures = featureGroups.flatMap((group) => group.features)
