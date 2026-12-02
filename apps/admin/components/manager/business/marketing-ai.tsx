'use client'

import { Button } from '@heroui/react'
import { CalendarDays, Check, Copy, Info, Pencil, Wand } from 'lucide-react'
import { useState } from 'react'
import { TextAreaField } from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { dayText, addDays } from './marketing-model'
import type { MarketingPlanRequest } from './marketing-planner'
import { Chips, Poster, photoFor, photos, type PosterShape } from './marketing-visuals'

export type AiKind = 'art' | 'text' | 'campaign'

const kinds = [
  { id: 'art', label: 'Arte' },
  { id: 'text', label: 'Textos' },
  { id: 'campaign', label: 'Campanha' },
] as const

const goals = [
  { id: 'agenda', label: 'Preencher a agenda' },
  { id: 'service', label: 'Vender um serviço' },
  { id: 'comeback', label: 'Trazer clientes de volta' },
  { id: 'date', label: 'Data comemorativa' },
] as const
type Goal = (typeof goals)[number]['id']

const tones = [
  { id: 'warm', label: 'Acolhedor' },
  { id: 'direct', label: 'Direto' },
  { id: 'chic', label: 'Sofisticado' },
] as const
type Tone = (typeof tones)[number]['id']

/**
 * Demonstration only: fixed templates stand in for the model, so the owner can see how the
 * creation flow will work. Nothing leaves the browser until a piece is saved in the planner.
 */
function samples(goal: Goal, tone: Tone, service: string, brand: string) {
  const name = service.toLocaleLowerCase('pt-BR')
  const call = {
    warm: 'Chama a gente, vai ser um prazer te receber.',
    direct: 'Agende por mensagem.',
    chic: 'Reserve o seu horário.',
  }[tone]
  const base = {
    agenda: {
      titles: ['Agenda aberta nesta semana', 'Tem horário para você', 'Sua pausa cabe aqui'],
      text: `Abrimos horários para ${name} nesta semana em ${brand}.`,
    },
    service: {
      titles: [`${service} do seu jeito`, `Conheça: ${name}`, `Hora de ${name}`],
      text: `Já conhece o nosso ${name}? A gente explica como funciona e indica por onde começar.`,
    },
    comeback: {
      titles: ['Sentimos sua falta', 'Seu lugar está aqui', 'Vamos nos ver?'],
      text: `Faz um tempo que você não aparece em ${brand}. Que tal reservar um momento para você?`,
    },
    date: {
      titles: ['Presenteie com cuidado', 'Uma data para celebrar', 'Feito para comemorar'],
      text: `Data especial chegando: ${name} em ${brand} é um presente que se sente.`,
    },
  }[goal]
  return {
    titles: base.titles,
    captions: [`${base.text} ${call}`, `${base.titles[1]}. ${call}`],
    call,
  }
}

const shapes: PosterShape[] = ['arch', 'split', 'blob']

export function MarketingAiStudio({
  kind: initialKind,
  brandName,
  color,
  services,
  today,
  onClose,
  onPlan,
}: {
  kind: AiKind
  brandName: string
  color: string
  services: string[]
  today: string
  onClose: () => void
  onPlan: (request: MarketingPlanRequest) => void
}) {
  const [kind, setKind] = useState<AiKind>(initialKind)
  const [goal, setGoal] = useState<Goal>('agenda')
  const [tone, setTone] = useState<Tone>('warm')
  const options = services.length ? services.slice(0, 6) : ['Atendimento']
  const [service, setService] = useState(options[0]!)
  const [idea, setIdea] = useState('')
  const [shown, setShown] = useState(false)
  const [picked, setPicked] = useState(0)
  const [copied, setCopied] = useState<number>()
  const result = samples(goal, tone, service, brandName)
  const title = result.titles[picked] ?? result.titles[0]!
  const reset = () => {
    setShown(false)
    setCopied(undefined)
  }

  const texts = [
    { label: 'Legenda do post', text: result.captions[0]! },
    {
      label: 'Mensagem de WhatsApp',
      text: `Oi! Aqui é do ${brandName}. ${result.captions[1]}`,
    },
    {
      label: 'Hashtags',
      text: `#${service.replace(/\s+/g, '').toLocaleLowerCase('pt-BR')} #${brandName.replace(/\s+/g, '').toLocaleLowerCase('pt-BR')} #autocuidado`,
    },
  ]
  const campaign = [
    { offset: 0, format: 'Post', title: result.titles[0]! },
    { offset: 2, format: 'Story', title: result.titles[1]! },
    { offset: 4, format: 'Status', title: result.titles[2]! },
  ]

  return (
    <QuickModal
      isOpen
      size="xl"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title="Criar com IA"
      subtitle="Diga o que quer divulgar e compare as sugestões."
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            Fechar
          </Button>
          {shown && kind === 'art' ? (
            <Button
              onPress={() =>
                onPlan({
                  mode: 'single',
                  date: today,
                  topic: title,
                  subtitle: result.call,
                  caption: result.captions[0],
                })
              }
            >
              <Pencil size={15} aria-hidden /> Editar e salvar esta arte
            </Button>
          ) : null}
          {shown && kind === 'campaign' ? (
            <Button
              onPress={() =>
                onPlan({ mode: 'week', date: today, theme: idea.trim() || result.titles[0] })
              }
            >
              <CalendarDays size={15} aria-hidden /> Montar no calendário
            </Button>
          ) : null}
        </>
      }
    >
      <p className="mk-notice">
        <Info size={16} aria-hidden />
        Demonstração: a IA ainda não está conectada. As sugestões abaixo são modelos prontos para
        mostrar como vai funcionar.
      </p>
      <div className="mk-studio">
        <div className="mk-form">
          <span className="mk-label">O que criar</span>
          <Chips
            label="O que criar"
            value={kind}
            options={kinds}
            onChange={(value) => {
              setKind(value)
              reset()
            }}
          />
          <span className="mk-label">Objetivo</span>
          <Chips
            label="Objetivo"
            value={goal}
            options={goals}
            onChange={(value) => {
              setGoal(value)
              reset()
            }}
          />
          <span className="mk-label">Serviço</span>
          <Chips
            label="Serviço"
            value={service}
            options={options.map((item) => ({ id: item, label: item }))}
            onChange={(value) => {
              setService(value)
              reset()
            }}
          />
          <span className="mk-label">Jeito de falar</span>
          <Chips
            label="Jeito de falar"
            value={tone}
            options={tones}
            onChange={(value) => {
              setTone(value)
              reset()
            }}
          />
          <TextAreaField
            label="Algum detalhe? (opcional)"
            rows={2}
            maxLength={100}
            placeholder="Ex.: vagas na quinta à tarde"
            value={idea}
            onChange={setIdea}
          />
          <Button onPress={() => setShown(true)}>
            <Wand size={16} aria-hidden /> Ver sugestões
          </Button>
        </div>

        <div className="mk-stage" aria-live="polite">
          {!shown ? (
            <div className="mk-stage-empty">
              <Poster
                ratio="post"
                color={color}
                photo={photoFor(service)}
                eyebrow={brandName}
                title={service}
              />
              <small>As sugestões aparecem aqui.</small>
            </div>
          ) : kind === 'art' ? (
            <>
              <div className="mk-options" role="radiogroup" aria-label="Sugestões de arte">
                {result.titles.map((item, index) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={picked === index}
                    aria-label={item}
                    onClick={() => setPicked(index)}
                  >
                    <Poster
                      shape={shapes[index]}
                      color={color}
                      photo={index === 2 ? null : index === 1 ? photos.room : photoFor(service)}
                      eyebrow={brandName}
                      title={item}
                    />
                  </button>
                ))}
              </div>
              <small className="mk-muted">
                No editor, a arte final usa a cor e o logo da sua marca.
              </small>
            </>
          ) : kind === 'text' ? (
            <ul className="mk-texts">
              {texts.map((item, index) => (
                <li key={item.label}>
                  <header>
                    <strong>{item.label}</strong>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        void navigator.clipboard?.writeText(item.text).then(() => setCopied(index))
                      }
                    >
                      {copied === index ? (
                        <Check size={14} aria-hidden />
                      ) : (
                        <Copy size={14} aria-hidden />
                      )}
                      {copied === index ? 'Copiado' : 'Copiar'}
                    </Button>
                  </header>
                  <p>{item.text}</p>
                </li>
              ))}
            </ul>
          ) : (
            <ol className="mk-plan-steps">
              {campaign.map((item, index) => (
                <li key={item.offset}>
                  <Poster
                    ratio="square"
                    shape={shapes[index]}
                    color={color}
                    photo={index === 1 ? photos.room : photoFor(service)}
                    title={item.title}
                  />
                  <span>
                    <small>
                      {dayText(addDays(today, item.offset), {
                        weekday: 'short',
                        day: '2-digit',
                        month: 'short',
                      })}{' '}
                      · {item.format}
                    </small>
                    <strong>{item.title}</strong>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </QuickModal>
  )
}
