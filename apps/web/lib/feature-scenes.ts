/**
 * Animated "creatives" of /funcionalidades: a photo with a WhatsApp-like conversation whose
 * messages arrive one by one, in a loop (works like a GIF, but sharp and light).
 * `from`: "in" = message received by the phone shown, "out" = sent by it.
 */
export type SceneMessage = {
  from: 'in' | 'out'
  text: string
  /** Small card inside the bubble (art, map, voucher). */
  card?: { title: string; detail: string; tone?: 'pink' | 'green' | 'gold' }
}

export type Scene = {
  step: string
  title: string
  photo: string
  photoAlt: string
  /** Without `initial`, the avatar is the Luminix logo. */
  chat: { name: string; status: string; badge?: string; initial?: string }
  messages: SceneMessage[]
}

/** The client's messages leave from the official schedule number. */
const agenda = (badge: string) => ({ name: 'Luminix Agenda', status: 'conta comercial', badge })
const owner = (badge: string) => ({ name: 'Luminix', status: 'seu assistente', badge })

export const scenes: Record<string, Scene[]> = {
  'whatsapp-ia': [
    {
      step: 'Conversa',
      title: 'Responde e marca por você',
      photo: '/landing/atendimento2.webp',
      photoAlt: 'Cliente usando o celular em um café',
      chat: agenda('IA'),
      messages: [
        { from: 'out', text: 'Oi! Tem horário para limpeza de pele amanhã?' },
        {
          from: 'in',
          text: '*Bella Estética*: tenho 10h, 14h e 16h30. A limpeza custa R$ 150 e leva 60 min. Qual prefere?',
        },
        { from: 'out', text: '14h!' },
        {
          from: 'in',
          text: '✨ *Bella Estética*\n\nSeu horário está marcado!\n\n💆 Limpeza de pele\n📅 11/12/2026, 14:00',
        },
      ],
    },
  ],
  'whatsapp-avisos': [
    {
      step: 'Para a cliente',
      title: 'Confirma e lembra sozinho',
      photo: '/landing/atendimento.webp',
      photoAlt: 'Cliente sorrindo enquanto lê uma mensagem no celular',
      chat: agenda('Automático'),
      messages: [
        {
          from: 'in',
          text: '✨ *Bella Estética*\n\nSeu horário está marcado!\n\n💆 Limpeza de pele\n📅 12/12/2026, 14:00',
        },
        {
          from: 'in',
          text: '⏰ *Bella Estética*\n\nVocê vem? Confirme seu horário.\n\nResponda *SIM* para confirmar ou *REMARCAR*.',
        },
        { from: 'out', text: 'SIM' },
        { from: 'in', text: '✅ Presença confirmada!\n📅 12/12/2026, 14:00\nTe esperamos 💕' },
      ],
    },
    {
      step: 'Para a dona',
      title: 'Clientes do dia às 7h',
      photo: '/landing/foto-estetica.webp',
      photoAlt: 'Profissional de estética preparando a sala',
      chat: owner('Todo dia'),
      messages: [
        {
          from: 'in',
          text: 'Bom dia, Marina! Hoje são 6 atendimentos, R$ 1.240 previstos.',
          card: {
            title: '09h Carla · Limpeza de pele',
            detail: '11h Bia · Drenagem  ·  14h Duda · Laser axila (alergia a látex)',
            tone: 'pink',
          },
        },
        { from: 'in', text: '2 sinais por Pix aguardam conferência. Abrir no painel?' },
        { from: 'out', text: 'Já confiro, obrigada!' },
      ],
    },
    {
      step: 'Marketing',
      title: 'Arte pronta no seu WhatsApp',
      photo: '/landing/foto-salao.webp',
      photoAlt: 'Salão de beleza com cadeiras e espelhos',
      chat: owner('IA'),
      messages: [
        { from: 'out', text: 'Cria uma arte de escova para sábado, 15% off' },
        {
          from: 'in',
          text: 'Pronto! Fiz no estilo da sua marca, com legenda para o Instagram.',
          card: { title: 'Escova de sábado · 15% off', detail: 'Feed 4:5 + story', tone: 'gold' },
        },
        { from: 'out', text: 'Perfeita, pode mandar pro app das clientes' },
      ],
    },
    {
      step: 'Relacionamento',
      title: 'Aniversário com presente',
      photo: '/landing/foto-manicure.webp',
      photoAlt: 'Mãos com unhas recém-feitas',
      chat: agenda('Com aceite'),
      messages: [
        {
          from: 'in',
          text: 'Feliz aniversário, Júlia! O Studio Lis separou um presente para você.',
        },
        {
          from: 'in',
          text: 'Use até 31/12 no app:',
          card: {
            title: 'Voucher de R$ 30',
            detail: 'Em qualquer serviço de unhas',
            tone: 'green',
          },
        },
        { from: 'out', text: 'Que amor!! Já vou marcar' },
      ],
    },
  ],
  'atendimento-em-casa': [
    {
      step: 'Pedido',
      title: 'A cliente pede pelo app',
      photo: '/landing/foto-massagem.webp',
      photoAlt: 'Massagem relaxante sendo feita em casa',
      chat: {
        name: 'Pedido em casa',
        status: 'Massagem relaxante · 60 min',
        badge: 'Novo',
        initial: 'M',
      },
      messages: [
        {
          from: 'in',
          text: 'Fernanda pediu atendimento em casa, sábado às 10h.',
          card: {
            title: 'Vila Mariana · 4,2 km',
            detail: 'Taxa de deslocamento R$ 25 · dentro do raio',
            tone: 'pink',
          },
        },
        { from: 'out', text: 'Sugerir 11h' },
        { from: 'in', text: 'Fernanda aceitou 11h. Pagamento liberado no app.' },
        { from: 'in', text: 'Lembrete enviado com endereço e rota para a Ana.' },
      ],
    },
  ],
  'concluir-atendimento': [
    {
      step: 'Depois do atendimento',
      title: 'Fechou, e a cliente recebe',
      photo: '/landing/facial.webp',
      photoAlt: 'Tratamento facial em uma clínica de estética',
      chat: agenda('Automático'),
      messages: [
        {
          from: 'in',
          text: '💖 *Bella Estética*\n\nObrigada pela visita, Carla!\nPagamento de R$ 180 recebido por Pix.',
        },
        {
          from: 'in',
          text: 'Pacote Limpeza de pele:',
          card: { title: 'Sessão 2 de 4', detail: 'Próxima sugerida: 9 de janeiro', tone: 'green' },
        },
        { from: 'out', text: 'Pode marcar o dia 9 às 14h' },
      ],
    },
  ],
  'convite-app': [
    {
      step: 'Convite',
      title: 'Ela entra com a ficha pronta',
      photo: '/landing/atendimento2.webp',
      photoAlt: 'Cliente usando o celular em um café',
      chat: agenda('Convite'),
      messages: [
        { from: 'in', text: '✨ *Studio Lis*\n\nJúlia, agora você marca seus horários pelo app!' },
        {
          from: 'in',
          text: 'Seu histórico e o pacote já estão lá:',
          card: {
            title: 'Entrar no app do Studio Lis',
            detail: 'luminix.beauty/convite',
            tone: 'pink',
          },
        },
        { from: 'out', text: 'Entrei! Já vi minhas 3 sessões' },
      ],
    },
  ],
  presentes: [
    {
      step: 'Presente',
      title: 'Um tratamento de presente',
      photo: '/landing/foto-sala.webp',
      photoAlt: 'Sala de atendimento decorada',
      chat: { name: 'Bia', status: 'online', initial: 'B' },
      messages: [
        { from: 'out', text: 'Mãe, comprei um presente pra você 💝' },
        {
          from: 'out',
          text: 'É só abrir e agendar:',
          card: {
            title: 'Pacote Drenagem · 5 sessões',
            detail: 'Bella Estética · vale 6 meses',
            tone: 'gold',
          },
        },
        { from: 'in', text: 'Ai filha!! Já marquei a primeira pra terça' },
      ],
    },
  ],
}
