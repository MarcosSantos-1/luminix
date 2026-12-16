/**
 * Conteúdo da página /funcionalidades.
 * Para adicionar um tópico, inclua um item em `featureGroups`. Para ilustrar um tópico,
 * preencha `media` com uma imagem, um clipe curto (MP4 sem som, em loop), um GIF ou um vídeo
 * incorporado; `gallery` mostra imagens extras em miniatura logo abaixo.
 * As capturas em /public/funcionalidades saem do painel real com dados fictícios.
 * `status`: só "em-breve" mostra selo na página (lista do que ainda falta lançar).
 */

import { TRIAL_DAYS } from './site'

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
          'O Luminix é o ecossistema de gestão para negócios de beleza e bem-estar: organiza o dia, cuida do dinheiro, atende as clientes e divulga o seu trabalho com IA.',
        points: [
          'Início com os clientes do dia, os próximos dias e as atividades recentes da equipe.',
          'Atalhos de um toque: novo agendamento, agenda semanal e adicionar cliente.',
          'Agenda, clientes, serviços, financeiro, estoque, marketing, relatórios e mídia no mesmo lugar.',
          'Site do espaço e app para as clientes, ligados ao painel em tempo real.',
          'Funciona no navegador do computador e do celular, e pode ser instalado como app.',
        ],
        media: shot(
          'inicio',
          'Tela Início do Luminix com os clientes do dia e as atividades recentes',
        ),
        faq: [
          {
            question: 'Preciso instalar alguma coisa?',
            answer:
              'Não. O painel abre no navegador. Se quiser, instale como app no celular ou no computador pelo botão de instalar do próprio navegador.',
          },
          {
            question: 'Serve para o meu tipo de negócio?',
            answer:
              'Foi feito para clínicas de estética, salões, studios, spas, barbearias, estúdios de tatuagem e espaços de bem-estar. Os textos do painel se ajustam ao tipo do espaço.',
          },
        ],
      },
      {
        id: 'primeiros-passos',
        title: 'Primeiros passos',
        status: 'disponivel',
        summary:
          'O cadastro é guiado: uma etapa por vez, e você pode parar e continuar depois. Depois, um tour rápido mostra onde fica cada coisa.',
        points: [
          `Crie a conta e teste por ${TRIAL_DAYS} dias, sem cartão.`,
          'Informe o tipo do espaço, o tema de cores, serviços, equipe, horários e regras.',
          'Sugestões prontas de serviços e produtos para o seu tipo de negócio.',
          'Tour guiado pelo painel na primeira entrada e uma lista de primeiros passos no Início.',
        ],
        faq: [
          {
            question: 'Quanto tempo leva?',
            answer: 'Com serviços e horários em mãos, poucos minutos.',
          },
          {
            question: 'Posso mudar o que escolhi no cadastro?',
            answer:
              'Sim. Tudo fica em Configurações: nome, tipo do espaço, tema, horários, serviços e regras.',
          },
        ],
      },
      {
        id: 'tema-do-espaco',
        title: 'Tema do espaço',
        status: 'disponivel',
        summary:
          'O tema escolhido no cadastro é a base de tudo: painel, site, área do cliente e artes do Marketing já nascem nessas cores.',
        points: [
          'Temas Rosa, Grafite, Violeta, Dourado, Esmeralda e Azul.',
          'Troque quando quiser em Configurações → Identidade do espaço.',
          'Cada lugar pode ganhar cor própria: site rosa, área do cliente preta e artes verdes, por exemplo.',
          'O que você já personalizou não muda quando o tema do espaço muda.',
        ],
        media: clip(
          'temas',
          'Troca de tema do painel entre rosa, violeta, esmeralda, dourado e grafite',
        ),
        faq: [
          {
            question: 'Se eu trocar o tema, meu site muda de cor?',
            answer:
              'Só se você nunca escolheu uma cor própria para o site. Depois de personalizar o site, a área do cliente ou as artes, eles ficam como você deixou.',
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
        faq: [
          {
            question: 'A busca acha configurações também?',
            answer:
              'Sim. Digite, por exemplo, "horário", "logo" ou "sinal" e ela leva direto ao ajuste.',
          },
        ],
      },
      {
        id: 'avisos',
        title: 'Avisos e atividades',
        status: 'disponivel',
        summary:
          'O sino reúne o que precisa da sua atenção e o que a equipe fez, para nada passar batido.',
        points: [
          'Atendimentos sem conclusão, produtos acabando, sinais a conferir e aniversários do dia.',
          'Atividades da equipe: agendamentos, lançamentos, cadastros e estoque.',
          'Avisos de artes prontas e de banners do app aguardando aprovação.',
          'Notificações no navegador e no celular, mesmo com o Luminix fechado.',
        ],
        media: shot('notificacoes', 'Painel de notificações com avisos e atividades novas'),
        faq: [
          {
            question: 'Como ligo as notificações no celular?',
            answer:
              'Em Configurações → Personalização e idioma, toque em ativar avisos neste aparelho e permita as notificações.',
          },
        ],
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
          'Ficha do atendimento com serviço, profissional, valor, pacote (1/8) e situação do pagamento.',
          'Horários de funcionamento e pausas respeitados automaticamente.',
        ],
        media: clip('agenda', 'Agenda semanal, ficha de um atendimento e visão do mês'),
        faq: [
          {
            question: 'Cada profissional vê só a própria agenda?',
            answer:
              'Depende do nível de acesso. Você decide em Equipe quem vê a agenda de todos e quem vê só a sua.',
          },
        ],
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
        faq: [
          {
            question: 'Consigo encaixar alguém fora do horário?',
            answer:
              'Sim. O Luminix avisa que está fora do expediente ou em cima de outro horário e pede para você confirmar.',
          },
        ],
      },
      {
        id: 'confirmacao',
        title: 'Confirmação, check-in e faltas',
        status: 'disponivel',
        summary:
          'Do lembrete à conclusão: confirme presença, faça o check-in e registre o pagamento sem planilha paralela.',
        points: [
          'Link de confirmação para a cliente, enviado por WhatsApp ou e-mail — ela confirma sem login.',
          'Check-in na chegada, remarcar, "não veio" e cancelar em um toque.',
          'Registro de pagamento antes, durante ou depois do atendimento.',
          'Cancelamento com recado para a cliente e regras de prazo aplicadas sozinhas.',
        ],
        media: shot(
          'confirmacao',
          'Ficha de atendimento com check-in, remarcar, não veio e cancelar',
        ),
        faq: [
          {
            question: 'O que a cliente vê no link de confirmação?',
            answer:
              'Dia, horário e serviço, com botões para confirmar, pedir para remarcar ou avisar que não é ela.',
          },
        ],
      },
      {
        id: 'concluir-atendimento',
        title: 'Concluir atendimento',
        status: 'disponivel',
        summary:
          'Ao terminar, o Luminix pergunta só o necessário em quatro toques: como foi pago, o que saiu do estoque, as fotos e pronto. O financeiro, o estoque e a ficha se atualizam sozinhos.',
        points: [
          'Pagou tudo, uma parte ou vai pagar depois, com Pix, cartão ou dinheiro; o que falta fica a receber.',
          'Produtos usados saem do estoque com a quantidade do serviço; ajuste se usou mais ou menos.',
          'Fotos de resultado e de antes e depois vão para o álbum da cliente, só para a equipe.',
          'Em pacote, mostra a sessão (2 de 4) e quanto falta pagar.',
          'Se fechar no meio, ele continua de onde você parou.',
          'A cliente recebe pelo WhatsApp o resumo do atendimento e do pagamento.',
        ],
        faq: [
          {
            question: 'E se for uma sessão de pacote?',
            answer:
              'O valor é o do pacote. Na primeira sessão você escolhe se a cliente pagou à vista, parcelado no cartão ou por sessão; nas próximas, o Luminix mostra quanto falta.',
          },
          {
            question: 'Preciso tirar foto sempre?',
            answer: 'Não. As fotos são opcionais; toque em "Pular fotos".',
          },
        ],
      },
      {
        id: 'atendimento-em-casa',
        title: 'Atendimento em casa',
        status: 'disponivel',
        summary:
          'Para quem atende a domicílio (massagem, manicure, maquiagem, depilação): a cliente pede pelo app, você vê onde é, quanto custa o deslocamento e aprova, recusa ou sugere outro horário.',
        points: [
          'Você escolhe quais serviços vão até a casa, quais dias da semana e quem da equipe sai para atender.',
          'Taxa de deslocamento e raio máximo: pedidos fora do raio nem aparecem para a cliente.',
          'Endereço com mapa e distância até o espaço; o horário já reserva o tempo de ida e volta.',
          'Nada é cobrado antes da sua aprovação. Depois de aprovar, a cliente paga pelo app ou na hora.',
          'Sugira outro horário em um toque; a cliente aceita pelo app e a agenda se ajusta.',
          'Ninguém da equipe atende em casa naquele dia? A opção some do app e o painel avisa.',
        ],
        faq: [
          {
            question: 'Posso atender em casa só alguns serviços?',
            answer: 'Sim. Você marca quais serviços aceitam atendimento em casa.',
          },
          {
            question: 'Como a cliente sabe a taxa?',
            answer:
              'O app mostra a taxa de deslocamento antes do pedido, somada ao valor do serviço.',
          },
          {
            question: 'O endereço da cliente fica salvo?',
            answer:
              'Fica no atendimento para a equipe chegar. Se ela excluir a conta, o endereço é apagado.',
          },
        ],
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
        faq: [
          {
            question: 'Feriados da minha cidade aparecem?',
            answer:
              'Os nacionais aparecem sozinhos. Feriados locais e dias de folga você marca no calendário.',
          },
        ],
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
        faq: [
          {
            question: 'Consigo trazer minhas clientes de outra planilha?',
            answer:
              'Sim, cadastrando pelo painel. Se tiver muitas, fale com o suporte pelo WhatsApp.',
          },
        ],
      },
      {
        id: 'ficha-do-cliente',
        title: 'Ficha da cliente',
        status: 'disponivel',
        summary:
          'Tudo de uma cliente em uma tela: resumo, dados, histórico, pacotes e próximos horários.',
        points: [
          'Atendimentos, total gasto, última visita e cliente desde quando.',
          'Pacotes em andamento com as sessões que faltam e o que ainda deve.',
          'Atalhos para agendar, chamar no WhatsApp, dar voucher e convidar para o app.',
          'Histórico completo de atendimentos e fotos.',
        ],
        media: shot('cliente-ficha', 'Ficha de uma cliente com resumo, pacote e alertas'),
        faq: [
          {
            question: 'Quem da equipe vê o CPF e o histórico?',
            answer:
              'Só quem tem permissão de ver clientes. Você controla isso nos níveis de acesso da equipe.',
          },
        ],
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
        faq: [
          {
            question: 'Posso pedir para a cliente atualizar a ficha?',
            answer:
              'Sim. Pela ficha da cliente você envia o pedido e ela responde pelo app ou pelo link.',
          },
        ],
      },
      {
        id: 'area-do-cliente',
        title: 'Área do cliente e app',
        status: 'disponivel',
        summary:
          'Suas clientes agendam, confirmam presença e acompanham pacotes pelo site do seu espaço ou pelo app.',
        points: [
          'Agendamento online seguindo as suas regras e horários.',
          'Confirmar presença, remarcar e cancelar dentro do prazo que você definir.',
          'Pacotes com as sessões usadas e as que faltam, e banners das suas campanhas.',
          'Uma conta para todos os espaços Luminix que a pessoa frequenta.',
          'Cor e destaques escolhidos por você, com prévia na hora.',
        ],
        media: shot('vitrine', 'Configurações de Vitrine e site com o editor da área do cliente'),
        faq: [
          {
            question: 'Como a cliente encontra o meu espaço no app?',
            answer:
              'Pelo código do espaço, pelo link do seu site ou pelo convite que você manda da ficha dela.',
          },
        ],
      },
      {
        id: 'convite-app',
        title: 'Convite para o app',
        status: 'disponivel',
        summary:
          'Chame a cliente que você já atende para usar o app: ela entra com a ficha que você já tem.',
        points: [
          'Convite pela ficha da cliente, por WhatsApp ou link.',
          'Ao entrar, ela já encontra o histórico e os pacotes dela.',
        ],
        faq: [
          {
            question: 'A cliente precisa preencher tudo de novo?',
            answer: 'Não. A conta dela é ligada à ficha que já existe no seu espaço.',
          },
        ],
      },
      {
        id: 'presentes',
        title: 'Presentes',
        status: 'disponivel',
        summary:
          'A cliente compra um pacote ou tratamento de presente pelo app e manda o link para quem vai ganhar.',
        points: [
          'Pagamento pelo app, com o valor caindo na sua conta.',
          'Quem ganha resgata pelo link, faz o cadastro e agenda pelo pacote dela.',
          'Quem deu o presente acompanha quando a pessoa agendou e usou.',
          'O presente vale 6 meses depois do resgate.',
        ],
        faq: [
          {
            question: 'O espaço precisa fazer alguma coisa?',
            answer:
              'Não. O pacote aparece na ficha de quem ganhou e as sessões entram na agenda como qualquer pacote.',
          },
        ],
      },
      {
        id: 'whatsapp-avisos',
        title: 'Mensagens pelo WhatsApp',
        status: 'disponivel',
        summary:
          'O número de atendimento do Luminix manda as mensagens do seu espaço no WhatsApp: confirmações, lembretes, o resumo do dia para você e as artes de marketing. Sem você precisar copiar e colar nada.',
        points: [
          'Confirmação assim que a cliente marca, remarca ou cancela, com dia, hora, profissional e endereço.',
          'Lembrete na véspera: a cliente responde SIM e a presença fica confirmada na agenda.',
          'Clientes do dia: todo dia cedo você recebe a lista de atendimentos, o valor previsto, alertas da ficha (alergias, gestação) e sinais por Pix para conferir.',
          'Artes pelo WhatsApp: peça "cria uma arte de escova para sábado" e a IA devolve a peça e a legenda.',
          'Aniversário e "sentimos sua falta" com voucher de verdade, só para quem aceitou receber novidades.',
          'Atendimento em casa: a cliente recebe o endereço confirmado e a profissional, a rota.',
        ],
        faq: [
          {
            question: 'Sai do meu número ou do número do Luminix?',
            answer:
              'Por enquanto, do número oficial de atendimento do Luminix, identificando o seu espaço em cada mensagem. Ligar o número do próprio espaço está nos planos.',
          },
          {
            question: 'A cliente pode parar de receber?',
            answer:
              'Sim. Lembretes de horário dependem do aceite na ficha; promoções dependem de um aceite separado, que ela pode retirar a qualquer momento.',
          },
          {
            question: 'Tem custo a mais?',
            answer: 'Não. As mensagens fazem parte da assinatura, dentro do uso justo do plano.',
          },
        ],
      },
      {
        id: 'whatsapp-ia',
        title: 'Atendente com IA no WhatsApp',
        status: 'disponivel',
        summary:
          'Um atendente virtual que responde dúvidas de preço e horário e marca pela conversa, até de madrugada.',
        points: [
          'Responde com os seus serviços, preços e regras, sem inventar.',
          'Mostra os horários livres e marca direto na agenda.',
          'Passa a conversa para você quando o assunto pede uma pessoa.',
        ],
        faq: [
          {
            question: 'Vai usar o meu número?',
            answer:
              'Começa pelo número do Luminix. O número do próprio espaço virá depois, com configuração guiada.',
          },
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
        faq: [
          {
            question: 'Como funciona o "a combinar"?',
            answer:
              'O site mostra que o valor é combinado e a equipe define o preço no atendimento. A cliente nunca paga esse serviço pelo app.',
          },
        ],
      },
      {
        id: 'pacotes',
        title: 'Pacotes e combos',
        status: 'disponivel',
        summary:
          'Venda várias sessões de um tratamento ou combos de serviços, e acompanhe cada sessão usada e cada parcela paga.',
        points: [
          'Preço do pacote, valor por sessão e quanto a cliente economiza.',
          'Pagamento à vista, parcelado no cartão ou por sessão (a cliente paga um pouco a cada visita).',
          'A cliente pode pedir o pacote pelo app; na primeira sessão ele é registrado para ela.',
          'Registrar venda e agendar sessões direto da ficha da cliente.',
        ],
        media: shot('pacotes', 'Pacotes de sessões com preço, validade e vendas'),
        faq: [
          {
            question: 'Como funciona a validade?',
            answer:
              'A validade é o prazo para começar. Se a primeira sessão for marcada dentro do prazo, o pacote não vence mais e as outras sessões podem ser feitas quando a cliente quiser.',
          },
          {
            question: 'E se a cliente pagar por sessão?',
            answer:
              'A cada atendimento o Luminix já sugere o valor da parcela (preço do pacote dividido pelas sessões), e você pode mudar se ela pagar outro valor.',
          },
        ],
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
          'Ao liberar a locação, a IA cria um banner limpo para o app avisando que a agenda abriu.',
        ],
        media: shot('aparelhos', 'Aparelhos alugados com datas de locação e serviços ligados'),
        faq: [
          {
            question: 'O banner aparece sozinho para as clientes?',
            answer:
              'Não. Ele fica aguardando a sua aprovação em Marketing e só depois aparece no app.',
          },
        ],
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
        faq: [
          {
            question: 'Como a baixa automática sabe o que foi usado?',
            answer:
              'Você liga os produtos a cada serviço com a quantidade usada. Ao concluir o atendimento, dá para ajustar antes de baixar.',
          },
        ],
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
          'Parcelas de pacotes acompanhadas até a última.',
          'Avisos de contas atrasadas ou vencendo e lançamentos manuais.',
        ],
        media: shot(
          'financeiro',
          'Financeiro com entradas, saídas, saldo e atendimentos a receber',
        ),
        faq: [
          {
            question: 'O que recebo pelo app entra sozinho?',
            answer: 'Sim. Pagamentos feitos pelo app são lançados no Financeiro automaticamente.',
          },
        ],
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
        faq: [
          {
            question: 'A comissão é calculada sozinha?',
            answer:
              'Sim, a partir dos atendimentos concluídos de cada profissional e da porcentagem que você definir.',
          },
        ],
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
        faq: [
          {
            question: 'Consigo levar os números para o contador?',
            answer: 'Sim. Baixe a planilha do período direto da página de Relatórios.',
          },
        ],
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
        faq: [
          {
            question: 'E se a cliente não pagar o sinal?',
            answer:
              'O horário fica reservado enquanto o espaço confere o Pix. A equipe confirma o recebimento ou cancela, pelo painel ou pelo WhatsApp.',
          },
        ],
      },
      {
        id: 'pagamento-online',
        title: 'Pagamento online pelo app',
        status: 'disponivel',
        summary:
          'A cliente paga atendimento, sinal, pacote ou presente com cartão ou Pix dentro do app, e o dinheiro cai na sua conta.',
        points: [
          'Conta de recebimentos ligada ao espaço, em Configurações → Recebimentos.',
          'Atendimento, sinal, pacotes e presentes pagos online.',
          'Reembolso de falta e cancelamento seguindo as suas regras.',
          'Tudo lançado no Financeiro sozinho.',
        ],
        faq: [
          {
            question: 'Quanto tempo o dinheiro leva para cair?',
            answer:
              'Segue o prazo da conta de recebimentos. Você acompanha cada pagamento pelo painel.',
          },
        ],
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
          'A semana de postagens, quem está fazendo aniversário e quem sumiu — tudo pronto para agir.',
        points: [
          'Postagens dos próximos 7 dias com legenda para copiar e botão "Publiquei".',
          'Aniversariantes da semana e clientes sumidas há mais de 60 dias.',
          'Voucher de presente em um toque, ou automático no aniversário.',
          'Mensagem pronta para mandar pelo WhatsApp.',
          'Artes aguardando a sua aprovação no topo da tela.',
        ],
        media: shot('mk-hoje', 'Marketing do dia com a semana de postagens e clientes para chamar'),
        faq: [
          {
            question: 'O Luminix publica nas minhas redes?',
            answer:
              'No Instagram, sim: ligue a conta e publique a arte direto de Suas artes. Nas outras redes, baixe a arte, copie a legenda e toque em "Publiquei" para acompanhar.',
          },
        ],
      },
      {
        id: 'imagens-ia',
        title: 'Criar com IA',
        status: 'disponivel',
        summary:
          'Artes e legendas criadas pela IA no estilo do seu espaço, em poucas perguntas — ou do jeito que você descrever.',
        points: [
          'Arte para postar, legendas e textos, campanha completa e banner do app.',
          'Perguntas simples em etapas: o que criar, sobre o quê e os últimos detalhes.',
          '"Criar livre": escreva o que quer e pronto.',
          'Ideias prontas a partir das promoções no ar, datas que vendem e seus serviços.',
          'A IA desenha a peça inteira, com os textos, nas cores da sua Marca.',
        ],
        media: shot('mk-criar', 'Opções de criação com IA e banners do app'),
        faq: [
          {
            question: 'Alguma coisa é publicada sem eu ver?',
            answer: 'Não. Toda arte fica em Suas artes para você revisar, aprovar e baixar.',
          },
          {
            question: 'Tem limite de artes?',
            answer:
              'Sim, 20 criativos por mês por espaço. Cada criativo conta uma vez, com todos os formatos (feed, story, quadrado); refazer conta como um novo. Textos, legendas e ideias não entram na conta.',
          },
        ],
      },
      {
        id: 'suas-artes',
        title: 'Suas artes',
        status: 'disponivel',
        summary:
          'Todas as artes criadas, no jeito de um post de rede social: imagem, legenda e os outros formatos agrupados.',
        points: [
          'Busca, filtro por mês e separação por formato: feed, stories e WhatsApp.',
          'Baixar, copiar a legenda e mandar no WhatsApp em um toque.',
          '"Refazer": diga o que mudar e a IA cria outra versão, guardando a anterior.',
          'Gere a mesma campanha em feed, story, quadrado ou banner.',
        ],
        media: shot('mk-artes', 'Suas artes separadas por formato'),
        faq: [
          {
            question: 'Refazer gasta um criativo do mês?',
            answer: 'Sim, cada nova versão conta como um criativo do mês.',
          },
        ],
      },
      {
        id: 'antes-e-depois',
        title: 'Antes e depois com IA',
        status: 'disponivel',
        summary:
          'Escolha a foto de antes e a de depois e a IA monta a arte em volta delas, sem retocar o resultado.',
        points: [
          'Use fotos da pasta Antes e depois ou da pasta da cliente.',
          'As duas fotos ficam fiéis, lado a lado, com os rótulos Antes e Depois.',
          'Sem promessa de resultado no texto.',
        ],
        media: shot(
          'mk-antes-depois',
          'Passo a passo do antes e depois escolhendo as fotos da cliente',
        ),
        faq: [
          {
            question: 'Preciso da autorização da cliente?',
            answer:
              'Sim. Peça a autorização antes de guardar as fotos; só use as fotos de quem permitiu.',
          },
        ],
      },
      {
        id: 'calendario-de-postagens',
        title: 'Calendário de postagens',
        status: 'disponivel',
        summary: 'Planeje o que postar, onde e quando. Constância é o que faz o perfil crescer.',
        points: [
          'Nova postagem em 3 passos: a arte, quando e onde, e a legenda.',
          'A arte e a legenda vêm de Suas artes; é só escolher o dia e a hora.',
          'Promoções aparecem nos dias em que estão valendo.',
          'Ideias guardadas, prontas para ganhar uma data.',
        ],
        media: shot('mk-calendario', 'Calendário mensal de postagens'),
        faq: [
          {
            question: 'Vou ser lembrada de postar?',
            answer:
              'As postagens do dia aparecem em Marketing → Hoje com a legenda pronta para copiar.',
          },
        ],
      },
      {
        id: 'promocoes',
        title: 'Promoções',
        status: 'disponivel',
        summary:
          'Desconto em porcentagem ou valor, por serviço e por período. O site mostra o preço riscado.',
        points: [
          'Início e fim definidos; a promoção sai do ar sozinha.',
          'Preço com desconto no site, no app e na agenda.',
          'Campanha com IA para divulgar a promoção em um toque.',
        ],
        media: shot('mk-promocoes', 'Promoção ativa com desconto e período'),
      },
      {
        id: 'marca-e-ia',
        title: 'Marca',
        status: 'disponivel',
        summary:
          'As cores e o jeito de falar que a IA usa em todas as artes e legendas do seu espaço.',
        points: [
          'Cores a partir do tema do espaço, ou personalizadas com o código exato.',
          'Tom de voz e para quem você fala.',
          'Avançado (opcional): letra, fotos, estilos, hashtags, palavras e regras da marca.',
          'Mudar as cores das artes não muda o site nem o app.',
        ],
        media: shot('mk-marca', 'Marca do espaço com cores das artes e jeito de falar'),
        faq: [
          {
            question: 'Preciso preencher tudo?',
            answer:
              'Não. As artes já saem com o tema do espaço. Quanto mais você contar, mais elas parecem suas.',
          },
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
          'Formato de página completa ou de links (como um link na bio).',
          'Capa, informações, serviços e galeria editáveis com prévia na hora.',
          'Botões para agendar e para a Minha área da cliente.',
          'Publique ou tire do ar quando quiser; o endereço é seu.',
        ],
        media: shot('editor-site', 'Editor do site público do espaço com prévia ao vivo'),
        faq: [
          {
            question: 'Posso usar meu próprio domínio?',
            answer:
              'O site fica no endereço do Luminix com o nome do seu espaço. Fale com o suporte se quiser usar um domínio seu.',
          },
        ],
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
        faq: [
          {
            question: 'As fotos vão para o site?',
            answer:
              'Só as que você escolher para a galeria do site. O resto fica privado para a equipe.',
          },
        ],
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
          'Você decide quem vê o quê, inclusive valores e dados das clientes.',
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
          'Cores do tema do espaço no painel inteiro.',
          'Ajuste de opacidade, desfoque, saturação e cor do vidro.',
          'Modo leve com menos efeitos, mais rápido em aparelhos simples.',
        ],
        media: shot('personalizacao', 'Configurações de personalização e avisos no navegador'),
        faq: [
          {
            question: 'O ajuste de vidro muda para toda a equipe?',
            answer: 'Não. Ele vale só para o aparelho em que você ajustou.',
          },
        ],
      },
    ],
  },
]

export const allFeatures = featureGroups.flatMap((group) => group.features)
