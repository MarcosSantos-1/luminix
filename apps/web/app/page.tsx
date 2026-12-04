import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Boxes,
  CalendarCheck,
  CalendarClock,
  CalendarX2,
  Check,
  ClipboardList,
  Globe,
  HandCoins,
  House,
  Megaphone,
  MessageCircle,
  Package,
  Percent,
  PiggyBank,
  Repeat,
  Send,
  ShoppingBag,
  Smartphone,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { LandingHeader } from '../components/landing/landing-header'
import { LandingFooter } from '../components/landing/landing-footer'
import { Pricing } from '../components/landing/pricing'
import { SupportFab } from '../components/landing/support-fab'
import { VideoButton } from '../components/landing/video-button'
import { WhatsAppLogo } from '../components/landing/whatsapp-logo'
import { adminUrl } from '../lib/admin-url'
import {
  AI_FEATURES_LIVE,
  PLAN_MONTHLY_PRICE,
  PLAN_YEARLY_PRICE,
  SUPPORT_WHATSAPP_URL,
  TRIAL_DAYS,
  formatBRL,
} from '../lib/site'
import './landing.css'
import './home.css'

const trialLabel = `Testar ${TRIAL_DAYS} dias grátis`
const monthly = formatBRL(PLAN_MONTHLY_PRICE)

/** A rotina que faz a gestora procurar um sistema — e o que muda com o Luminix. */
const pains: { icon: LucideIcon; pain: string; fix: string }[] = [
  {
    icon: MessageCircle,
    pain: 'Respondendo WhatsApp até meia-noite',
    fix: 'As clientes agendam sozinhas pelo seu site e pelo WhatsApp, a qualquer hora.',
  },
  {
    icon: CalendarX2,
    pain: 'Cliente que marca e não aparece',
    fix: 'Sinal no Pix ou no cartão, lembrete e confirmação automáticos.',
  },
  {
    icon: PiggyBank,
    pain: 'Fim do mês sem saber quanto sobrou',
    fix: 'Caixa, comissões e estoque fechando sozinhos, em uma tela.',
  },
]

/** O resto do sistema: tudo o que o espaço já precisa no dia a dia, sem módulo à parte. */
const everyday: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Wallet, title: 'Financeiro e caixa', text: 'Entradas, despesas e o lucro do mês.' },
  { icon: HandCoins, title: 'Comissões', text: 'Quanto cada profissional rendeu.' },
  { icon: Boxes, title: 'Estoque', text: 'Aviso antes do produto acabar.' },
  { icon: ClipboardList, title: 'Fichas e anamnese', text: 'Histórico de cada cliente.' },
  {
    icon: House,
    title: 'Atendimento em domicílio',
    text: 'A cliente agenda em casa e você aprova.',
  },
  { icon: Users, title: 'Equipe e férias', text: 'Agendas, folgas e fechamentos.' },
  { icon: TrendingUp, title: 'Relatórios', text: 'O que mais vende e quem mais volta.' },
  { icon: Smartphone, title: 'App da cliente', text: 'Horários, pacotes e avisos no celular.' },
]

const later: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ShoppingBag, title: 'Loja na área da cliente', text: 'Venda produtos pelo app.' },
  { icon: Repeat, title: 'Assinaturas', text: 'Planos mensais de tratamento no cartão.' },
]

const audiences = [
  {
    id: 'studios',
    name: 'Studios',
    href: '/para/tatuagem',
    image: '/landing/foto-tatuador.webp',
    alt: 'Tatuador sorrindo com um tablet em seu estúdio',
    line: 'Sessões longas, sinal e portfólio.',
    tags: ['Tatuagem', 'Piercing', 'Sobrancelhas', 'Cílios'],
  },
  {
    id: 'saloes',
    name: 'Salões',
    href: '/para/cabeleireiras',
    image: '/landing/foto-salao.webp',
    alt: 'Cabeleireira atendendo uma cliente sorridente no salão',
    line: 'Várias cadeiras, comissões e estoque.',
    tags: ['Cabelo', 'Coloração', 'Barbearia'],
  },
  {
    id: 'unhas',
    name: 'Unhas',
    href: '/para/manicures',
    image: '/landing/foto-manicure.webp',
    alt: 'Manicure fazendo o acabamento das unhas de uma cliente',
    line: 'Manutenção em dia e agenda pelo link.',
    tags: ['Manicure', 'Nail designer', 'Alongamento'],
  },
  {
    id: 'espacos',
    name: 'Espaços',
    href: '/para/estetica',
    image: '/landing/foto-massagem.webp',
    alt: 'Massoterapeuta sorrindo ao lado da maca',
    line: 'Salas, pacotes e clientes que voltam.',
    tags: ['Massoterapia', 'Quiropraxia', 'Spa'],
  },
  {
    id: 'clinicas',
    name: 'Clínicas',
    href: '/para/estetica',
    image: '/landing/foto-estetica.webp',
    alt: 'Esteticista aplicando tratamento facial em uma cliente',
    line: 'Fichas, fotos de evolução e financeiro.',
    tags: ['Facial', 'Corporal', 'Depilação', 'Avançada'],
  },
]

const needs = [
  ['Celular ou computador', 'Funciona no navegador. Nada para instalar.'],
  ['Seus serviços', 'Nome, duração e preço de cada um.'],
  ['Seus horários', 'Dias e horas em que você atende.'],
  ['Nome do espaço', 'Logo e fotos são opcionais.'],
]

const steps = [
  ['Crie sua conta', 'E-mail e senha. Sem cartão.'],
  ['Configure seu espaço', 'Cadastro guiado, uma etapa por vez.'],
  ['Mande o link', 'As clientes já podem agendar sozinhas.'],
]

const questions = [
  [
    `Como funciona o teste de ${TRIAL_DAYS} dias?`,
    `Você cria a conta e usa o Luminix completo por ${TRIAL_DAYS} dias. Não pedimos cartão. No fim, você decide se continua.`,
  ],
  [
    'Quanto custa depois do teste?',
    `${monthly} por mês ou ${formatBRL(PLAN_YEARLY_PRICE)} por ano, com todos os recursos. Você paga no Pix ou no cartão.`,
  ],
  [
    'Minhas clientes conseguem agendar sem falar comigo?',
    'Sim. Seu espaço ganha um site com serviços, valores, fotos e horários livres. A cliente escolhe, agenda e, se você quiser, já paga o sinal. Você só recebe o aviso.',
  ],
  [
    'E o atendimento por WhatsApp com IA?',
    AI_FEATURES_LIVE
      ? 'A IA responde suas clientes no WhatsApp, tira dúvidas sobre serviços e valores e marca o horário direto na sua agenda.'
      : 'Está chegando. A IA vai responder suas clientes no WhatsApp, tirar dúvidas sobre serviços e valores e marcar direto na sua agenda. Quando liberar, aparece no seu painel.',
  ],
  [
    'Serve para o meu tipo de negócio?',
    'Se você atende com hora marcada — studio, salão, espaço ou clínica — serve. Serviços, equipe e horários são configurados do seu jeito.',
  ],
  [
    'Preciso entender de tecnologia?',
    'Não. O cadastro é guiado, e um tour mostra cada parte do painel. Você pode parar e continuar depois.',
  ],
  [
    'Sou cliente de um espaço. Onde entro?',
    'Pela Área do cliente: você encontra o seu espaço, agenda, confirma presença e acompanha seus pacotes.',
  ],
]

function Soon() {
  return AI_FEATURES_LIVE ? null : <span className="hm-soon">Em breve</span>
}

export default function HomePage() {
  return (
    <div className="lp hm" id="topo">
      <LandingHeader />
      <main id="conteudo">
        {/* ───────────── Hero ───────────── */}
        <section className="lp-hero" id="inicio" aria-labelledby="hero-title">
          <div className="lp-hero-copy">
            <p className="lp-kicker">Para studios, salões, espaços e clínicas</p>
            <h1 id="hero-title">
              Agenda cheia, <span className="lp-mark">sem viver no WhatsApp.</span>
            </h1>
            <p className="lp-lead">
              Suas clientes agendam e pagam o sinal sozinhas, pelo seu site e pelo WhatsApp. O
              Luminix confirma, lembra e organiza o caixa — enquanto você atende.
            </p>
            <div className="lp-hero-actions">
              <a className="lp-btn lp-btn-primary" href={adminUrl('/cadastro')}>
                {trialLabel} <ArrowRight size={18} aria-hidden />
              </a>
              <VideoButton>Ver em 2 minutos</VideoButton>
            </div>
            <ul className="lp-hero-notes">
              <li>
                <Check size={15} aria-hidden /> Sem cartão
              </li>
              <li>
                <Check size={15} aria-hidden /> {monthly}/mês depois
              </li>
              <li>
                <Check size={15} aria-hidden /> Nada para instalar
              </li>
            </ul>
          </div>

          <div className="lp-hero-visual">
            <span className="lp-dots lp-hero-dots" aria-hidden />
            <span className="lp-hero-block" aria-hidden />
            <div className="lp-hero-photo">
              <Image
                src="/landing/hero.webp"
                alt="Profissional de estética sorrindo em sua clínica"
                width={1392}
                height={1130}
                priority
                sizes="(min-width: 960px) 46vw, 92vw"
              />
            </div>
            <div className="hm-toast hm-toast-top" aria-hidden>
              <span className="hm-toast-icon">
                <CalendarCheck size={16} />
              </span>
              <span>
                <b>Novo agendamento pelo site</b>
                Juliana · Limpeza de pele, amanhã 14h
              </span>
            </div>
            <div className="hm-toast hm-toast-bottom" aria-hidden>
              <span className="hm-toast-icon is-green">
                <Wallet size={16} />
              </span>
              <span>
                <b>Sinal recebido</b>
                R$ 40,00 no Pix
              </span>
            </div>
            <a className="lp-sticker" href={adminUrl('/cadastro')} aria-label={trialLabel}>
              <b>{TRIAL_DAYS}</b>
              <span>
                dias
                <br />
                grátis
              </span>
            </a>
          </div>
        </section>

        {/* ───────────── A dor ───────────── */}
        <section className="lp-section hm-pains" id="o-que-e" aria-labelledby="pains-title">
          <span id="para-seu-espaco" aria-hidden />
          <div className="lp-heading hm-center">
            <p className="lp-kicker">Reconhece o seu dia?</p>
            <h2 id="pains-title">Você abriu um espaço, não uma central de atendimento.</h2>
          </div>
          <ul className="hm-pain-grid">
            {pains.map(({ icon: Icon, pain, fix }) => (
              <li key={pain}>
                <span className="hm-icon">
                  <Icon size={22} aria-hidden />
                </span>
                <s>{pain}</s>
                <p>
                  <Check size={16} aria-hidden /> {fix}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* ───────────── Pilar 1: agenda que se preenche sozinha ───────────── */}
        <section className="lp-section hm-pillar" id="funcionalidades" aria-labelledby="p1-title">
          <div className="hm-pillar-copy">
            <p className="lp-kicker">Agendamento 24 horas</p>
            <h2 id="p1-title">Suas clientes agendam sozinhas. Até de madrugada.</h2>
            <p className="lp-lead">
              Seu espaço ganha um site com serviços, valores, fotos e horários livres. A cliente
              escolhe, agenda e paga o sinal — sem esperar você responder.
            </p>
            <ul className="hm-points">
              <li>
                <Globe size={18} aria-hidden /> Site próprio com o seu link e as suas cores
              </li>
              <li>
                <MessageCircle size={18} aria-hidden /> WhatsApp com IA que responde e marca na
                agenda <Soon />
              </li>
              <li>
                <BellRing size={18} aria-hidden /> Aviso no seu celular a cada novo horário
              </li>
            </ul>
          </div>
          <div className="hm-pillar-visual hm-chat-visual" aria-hidden>
            <div className="hm-phone">
              <div className="hm-chat-head">
                <span className="hm-avatar">L</span>
                <span>
                  <b>Studio Lumière</b>
                  <small>responde na hora</small>
                </span>
              </div>
              <div className="hm-chat">
                <p className="is-in">Oi! Tem horário para limpeza de pele amanhã?</p>
                <p className="is-out">
                  Oi, Juliana! Amanhã tenho 10h, 14h e 16h30. A limpeza custa R$ 150 e leva 60 min.
                  Qual prefere? 😊
                </p>
                <p className="is-in">14h!</p>
                <p className="is-out">
                  Prontinho: amanhã às 14h. Para garantir, o sinal de R$ 40 é por este Pix 👇
                </p>
                <div className="hm-chat-card">
                  <CalendarCheck size={16} />
                  <span>
                    <b>Agendado</b> Limpeza de pele · amanhã 14h
                  </span>
                </div>
              </div>
            </div>
            <div className="hm-site-card">
              <Image
                src="/landing/foto-sala.webp"
                alt=""
                width={1000}
                height={1000}
                sizes="220px"
              />
              <span>
                <b>luminix.beauty/c/seu-espaco</b>
                <i>Agendar horário</i>
              </span>
            </div>
          </div>
        </section>

        {/* ───────────── Pilar 2: menos faltas, mais caixa ───────────── */}
        <section className="lp-section hm-pillar hm-pillar-flip" aria-labelledby="p2-title">
          <div className="hm-pillar-copy">
            <p className="lp-kicker">Menos faltas, mais caixa</p>
            <h2 id="p2-title">Horário marcado é horário pago.</h2>
            <p className="lp-lead">
              Cobre o sinal no Pix ou no cartão, mande lembrete e confirmação automáticos e traga a
              cliente de volta com pacotes e promoções.
            </p>
            <ul className="hm-points">
              <li>
                <Wallet size={18} aria-hidden /> Sinal no Pix ou no cartão, direto na sua conta
              </li>
              <li>
                <CalendarClock size={18} aria-hidden /> Lembrete e confirmação de presença
              </li>
              <li>
                <Package size={18} aria-hidden /> Pacotes de sessões e promoções com prazo
              </li>
            </ul>
          </div>
          <div className="hm-pillar-visual hm-money-visual" aria-hidden>
            <div className="hm-money-card hm-money-main">
              <small>Caixa de hoje</small>
              <b>R$ 1.240,00</b>
              <div className="hm-bars">
                <span style={{ ['--h' as string]: '40%' }} />
                <span style={{ ['--h' as string]: '62%' }} />
                <span style={{ ['--h' as string]: '48%' }} />
                <span style={{ ['--h' as string]: '78%' }} />
                <span style={{ ['--h' as string]: '100%' }} />
              </div>
            </div>
            <div className="hm-money-card hm-money-a">
              <span className="hm-toast-icon is-green">
                <Check size={15} />
              </span>
              <span>
                <b>Presença confirmada</b>
                Camila · hoje, 10h30
              </span>
            </div>
            <div className="hm-money-card hm-money-b">
              <span className="hm-toast-icon">
                <Package size={15} />
              </span>
              <span>
                <b>Pacote · sessão 4 de 10</b>
                Drenagem linfática
              </span>
            </div>
            <div className="hm-money-card hm-money-c">
              <span className="hm-toast-icon is-violet">
                <Percent size={15} />
              </span>
              <span>
                <b>-20% na terça</b>
                Promoção até sexta
              </span>
            </div>
          </div>
        </section>

        {/* ───────────── Pilar 3: marketing com IA ───────────── */}
        <section className="lp-section hm-pillar" aria-labelledby="p3-title">
          <div className="hm-pillar-copy">
            <p className="lp-kicker">
              Marketing com IA <Soon />
            </p>
            <h2 id="p3-title">Seu Instagram pronto, sem agência.</h2>
            <p className="lp-lead">
              A IA usa seu logo, seus serviços e seus preços para criar as artes, montar o
              calendário do mês e escrever as legendas. Você aprova e ela publica.
            </p>
            <ul className="hm-points">
              <li>
                <Sparkles size={18} aria-hidden /> Artes e campanhas com a cara do seu espaço
              </li>
              <li>
                <Megaphone size={18} aria-hidden /> Calendário de posts e datas comemorativas
              </li>
              <li>
                <Send size={18} aria-hidden /> Publicação no Instagram com a sua aprovação
              </li>
            </ul>
          </div>
          <div className="hm-pillar-visual hm-posts-visual" aria-hidden>
            <div className="hm-post hm-post-1">
              <Image
                src="/landing/foto-estetica.webp"
                alt=""
                width={1000}
                height={1000}
                sizes="240px"
              />
              <span>
                <b>-20%</b> Limpeza de pele
              </span>
            </div>
            <div className="hm-post hm-post-2">
              <Image
                src="/landing/foto-manicure.webp"
                alt=""
                width={667}
                height={1000}
                sizes="200px"
              />
              <span>Unhas de festa ✨</span>
            </div>
            <div className="hm-post hm-post-3">
              <Image
                src="/landing/foto-salao.webp"
                alt=""
                width={1000}
                height={1000}
                sizes="200px"
              />
              <span>Agenda de sábado aberta</span>
            </div>
            <div className="hm-approve">
              <Sparkles size={16} />
              <span>
                <b>3 posts prontos para esta semana</b>
                Legendas e horários sugeridos
              </span>
              <i>Aprovar</i>
            </div>
          </div>
        </section>

        {/* ───────────── O dia a dia inteiro ───────────── */}
        <section className="lp-section hm-whole" aria-labelledby="whole-title">
          <div className="hm-whole-panel">
            <div className="hm-whole-head">
              <div>
                <p className="lp-kicker">E o dia a dia inteiro</p>
                <h2 id="whole-title">Tudo o que o espaço precisa, já incluso.</h2>
              </div>
              <Link className="lp-link" href="/funcionalidades">
                Ver todas as funcionalidades <ArrowUpRight size={17} aria-hidden />
              </Link>
            </div>
            <ul className="hm-feature-grid">
              {everyday.map(({ icon: Icon, title, text }) => (
                <li key={title}>
                  <span className="hm-icon">
                    <Icon size={20} aria-hidden />
                  </span>
                  <b>{title}</b>
                  <small>{text}</small>
                </li>
              ))}
            </ul>
            <div className="hm-later">
              <p>Chegando depois</p>
              <ul>
                {later.map(({ icon: Icon, title, text }) => (
                  <li key={title}>
                    <Icon size={18} aria-hidden />
                    <span>
                      <b>{title}</b> {text}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ───────────── Para quem ───────────── */}
        <section className="lp-section hm-who" id="para-quem" aria-labelledby="who-title">
          <div className="lp-heading">
            <p className="lp-kicker">Para quem é</p>
            <h2 id="who-title">Feito para o seu tipo de negócio.</h2>
          </div>
          <div className="hm-who-grid">
            {audiences.map((audience) => (
              <Link className="hm-who-card" href={audience.href} key={audience.id}>
                <Image
                  src={audience.image}
                  alt={audience.alt}
                  width={1000}
                  height={1000}
                  sizes="(min-width: 960px) 20vw, 78vw"
                />
                <span className="hm-who-info">
                  <b>
                    {audience.name} <ArrowUpRight size={18} aria-hidden />
                  </b>
                  <small>{audience.line}</small>
                  <span className="hm-who-tags">
                    {audience.tags.map((tag) => (
                      <i key={tag}>{tag}</i>
                    ))}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* ───────────── Como começar ───────────── */}
        <section className="lp-section lp-start" id="como-comecar" aria-labelledby="start-title">
          <div className="lp-start-top">
            <div className="lp-start-visual">
              <span className="lp-dots" aria-hidden />
              <Image
                className="lp-start-art"
                src="/landing/checklist.webp"
                alt="Esteticista com o notebook na mão e a lista de tarefas toda marcada"
                width={900}
                height={900}
                sizes="(min-width: 960px) 40vw, 92vw"
              />
            </div>
            <div className="lp-start-copy">
              <p className="lp-kicker">Para começar</p>
              <h2 id="start-title">Você só precisa de 4 coisas.</h2>
              <ol className="lp-needs">
                {needs.map(([title, text]) => (
                  <li key={title}>
                    <div>
                      <strong>{title}</strong>
                      <span>{text}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="lp-steps">
            <h3>Do cadastro ao primeiro agendamento em 3 passos</h3>
            <ol>
              {steps.map(([title, text], index) => (
                <li key={title}>
                  <span aria-hidden>{index + 1}</span>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </li>
              ))}
            </ol>
            <a className="lp-btn lp-btn-light" href={adminUrl('/cadastro')}>
              {trialLabel} <ArrowRight size={18} aria-hidden />
            </a>
          </div>
        </section>

        <Pricing
          title={`Tudo isso por ${monthly} por mês.`}
          lead={`Sem módulo pago à parte. Comece com ${TRIAL_DAYS} dias grátis, sem cartão, e depois pague no Pix ou no cartão.`}
        />

        {/* ───────────── FAQ + suporte ───────────── */}
        <section className="lp-section lp-faq" id="duvidas" aria-labelledby="faq-title">
          <div className="lp-faq-side">
            <p className="lp-kicker">Dúvidas</p>
            <h2 id="faq-title">Perguntas de quem está começando.</h2>
            <div className="lp-support" id="suporte">
              <strong>Prefere falar com uma pessoa?</strong>
              <p>A gente responde em horário comercial.</p>
              <div>
                <a
                  className="lp-support-whats"
                  href={SUPPORT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppLogo size={19} /> Chamar no WhatsApp
                </a>
              </div>
            </div>
          </div>
          <div className="lp-faq-list">
            {questions.map(([question, answer]) => (
              <details key={question} name="faq">
                <summary>
                  {question}
                  <span aria-hidden />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ───────────── Clientes ───────────── */}
        <aside className="lp-client" id="para-clientes">
          <p>
            <strong>É cliente de um espaço que usa o Luminix?</strong> Seu caminho é outro.
          </p>
          <Link href="/acesso">
            Área do cliente <ArrowRight size={16} aria-hidden />
          </Link>
        </aside>

        {/* ───────────── CTA final ───────────── */}
        <section className="lp-final" aria-labelledby="final-title">
          <div className="lp-final-copy">
            <h2 id="final-title">Teste no seu espaço, com as suas clientes.</h2>
            <p>{TRIAL_DAYS} dias grátis, sem cartão, para ver sua agenda andar sozinha.</p>
            <div className="lp-hero-actions">
              <a className="lp-btn lp-btn-light" href={adminUrl('/cadastro')}>
                {trialLabel} <ArrowRight size={18} aria-hidden />
              </a>
              <VideoButton className="lp-play lp-play-on-dark">Ver o vídeo</VideoButton>
            </div>
          </div>
          <div className="lp-final-visual">
            <Image
              src="/landing/phone.webp"
              alt="Profissional usando o Luminix no celular"
              width={1000}
              height={1000}
              sizes="(min-width: 960px) 34vw, 80vw"
            />
          </div>
        </section>
      </main>
      <LandingFooter />
      <SupportFab afterId="inicio" />
    </div>
  )
}
