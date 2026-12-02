'use client'

import { Button } from '@heroui/react'
import { CalendarDays, Download, ImagePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  CheckboxField,
  DateInputField,
  SelectField,
  TextAreaField,
  TextInputField,
} from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import { priceLabel, promoPrice, type Promotion, type Service } from './catalog-model'
import { dateBr } from './format'
import {
  loadMarketingLogo,
  readMarketingImage,
  renderMarketingArt,
  writeMarketingArt,
  type MarketingArt,
} from './marketing-art'
import {
  effectiveMarketingIdentity,
  saveMarketingMedia,
  type MarketingBrandResource,
} from './marketing-identity'
import { PhotoDrop } from './marketing-kit'
import { Chips } from './marketing-visuals'

export type MarketingPlanRequest =
  | {
      mode: 'single' | 'week' | 'photos'
      date: string
      theme?: string
      topic?: string
      /** Text chosen in "Criar com IA"; used while the topic is unchanged. */
      subtitle?: string
      caption?: string
    }
  | { mode: 'promotion'; date: string; promotion: Promotion }

const formats = {
  post: 'Feed do Instagram',
  stories: 'Story do Instagram',
  status: 'Status do WhatsApp',
} as const
type Format = keyof typeof formats
type FormatChoice = Format | 'social'

export type PlanPiece = {
  id: string
  creative: {
    title: string
    caption: string
    kind: string
    hashtags?: string[]
    variables: Record<string, string>
    mediaItemId?: string
  }
  post?: {
    title: string
    caption: string
    scheduledOn: string
    format: Format
    channels: string[]
  }
}

function dateAfter(date: string, days: number) {
  const day = new Date(date + 'T12:00:00Z')
  day.setUTCDate(day.getUTCDate() + days)
  return day.toISOString().slice(0, 10)
}

function occasionOf(date: string) {
  if (!date) return ''
  const day = date.slice(5)
  if (day >= '12-21' && day <= '12-25') return 'Natal'
  if (day >= '12-29' || day === '01-01') return 'Ano Novo'
  if (day >= '03-12' && day <= '03-15') return 'Dia do Consumidor'
  if (day >= '06-08' && day <= '06-12') return 'Dia dos Namorados'
  if (day >= '09-12' && day <= '09-15') return 'Dia do Cliente'
  return ''
}

const seasonalDates = ['01-01', '03-15', '06-12', '09-15', '12-25']

function campaignDays(start: string, cadence: string) {
  if (!start) return []
  if (cadence === '7') return Array.from({ length: 7 }, (_, index) => dateAfter(start, index))
  return Array.from({ length: cadence === 'month' ? 4 : 1 }, (_, week) => {
    const first = week * 7
    const dates = Array.from({ length: 7 }, (_, index) => dateAfter(start, first + index))
    const chosen = [
      dates[0]!,
      ...dates.filter((day) => seasonalDates.includes(day.slice(5))),
      dates[2]!,
      dates[4]!,
    ]
    return [...new Set(chosen)].slice(0, 3).sort()
  }).flat()
}

async function compose(
  art: MarketingArt,
  logoUrl?: string | null,
  before?: File,
  after?: File,
  fit?: boolean,
) {
  const [logo, first, second] = await Promise.allSettled([
    loadMarketingLogo(logoUrl),
    before ? readMarketingImage(before) : undefined,
    after ? readMarketingImage(after) : undefined,
  ])
  const logoImage = logo.status === 'fulfilled' ? logo.value : undefined
  const a = first.status === 'fulfilled' ? first.value : undefined
  const b = second.status === 'fulfilled' ? second.value : undefined
  try {
    if (first.status === 'rejected') throw first.reason
    if (second.status === 'rejected') throw second.reason
    return renderMarketingArt(art, a && b ? [a, b] : undefined, logoImage, fit)
  } finally {
    logoImage?.close()
    a?.close()
    b?.close()
  }
}

type Draft = { date: string; title: string; subtitle: string; caption: string; format: Format }
const topics = [
  [
    'Conheça o nosso trabalho',
    'Descubra como funciona o atendimento.',
    'Quer saber como funciona o primeiro atendimento? Conta pra gente o que você procura e a gente te explica como começar.',
  ],
  [
    'Uma dica para sua próxima visita',
    'Salve para lembrar.',
    'Antes do seu horário, vale separar referências e anotar as suas dúvidas. Assim a gente conversa sobre o que faz sentido para você.',
  ],
  [
    'Bastidores do espaço',
    'Um pouco do que acontece por aqui.',
    'Cada atendimento começa muito antes de você chegar. Quer ver mais da nossa rotina? Conta nos comentários o que gostaria de conhecer.',
  ],
  [
    'Perguntas que ouvimos por aqui',
    'Mande a sua.',
    'Tem uma pergunta sobre o atendimento e ainda não fez? Pode mandar por mensagem. A gente responde antes de você decidir.',
  ],
  [
    'Seu próximo horário',
    'Consulte a disponibilidade.',
    'Quer reservar um momento para você? Mande uma mensagem para combinar o serviço e consultar os próximos horários.',
  ],
  [
    'Como escolher o seu atendimento',
    'Vamos conversar sobre suas opções.',
    'Se está em dúvida sobre o que agendar, conta para a gente o que você quer. A gente explica as opções e indica por onde começar.',
  ],
  [
    'Primeira vez por aqui?',
    'Saiba como dar o primeiro passo.',
    'Se é a sua primeira visita, fale com a gente antes de marcar. A gente conta como funciona e ajuda a organizar seu horário.',
  ],
  [
    'Do planejamento ao atendimento',
    'Veja o que acontece em cada etapa.',
    'A primeira conversa ajuda a alinhar o que você espera do atendimento. Tem algo que quer perguntar antes? Mande uma mensagem.',
  ],
  [
    'O que faz parte da nossa rotina',
    'Conheça mais do nosso trabalho.',
    'A gente gosta de explicar o que faz em cada etapa. Qual parte do nosso trabalho você gostaria de ver por aqui?',
  ],
  [
    'Organize sua próxima visita',
    'Consulte horários e serviços.',
    'Já sabe o que quer agendar? Fale com a gente para combinar o melhor horário e confirmar os detalhes.',
  ],
  [
    'Envie suas referências',
    'Sua ideia pode ser o ponto de partida.',
    'Tem uma referência salva? Pode mandar. Ela ajuda a gente a entender o que você gosta e conversar sobre as opções.',
  ],
  [
    'Quer receber novidades?',
    'Acompanhe a nossa agenda.',
    'Fique de olho nos próximos conteúdos. Quer tirar uma dúvida ou marcar um horário? Chame a equipe por mensagem.',
  ],
] as const

export function MarketingPlanner({
  api,
  request,
  brand,
  clinicName,
  today,
  services,
  onClose,
  onSaved,
}: {
  api: ClinicApi
  request: MarketingPlanRequest
  brand?: MarketingBrandResource
  clinicName: string
  today: string
  services: Service[]
  onClose: () => void
  onSaved: (date: string | null, count: number) => void
}) {
  const identity = effectiveMarketingIdentity(brand, clinicName)
  const isWeek = request.mode === 'week'
  const isPhoto = request.mode === 'photos'
  const promotion = request.mode === 'promotion' ? request.promotion : null
  const [date, setDate] = useState(request.date)
  const [theme, setTheme] = useState(request.mode === 'promotion' ? '' : (request.theme ?? ''))
  const [cadence, setCadence] = useState('3')
  const [topic, setTopic] = useState(
    request.mode !== 'promotion' && request.topic
      ? request.topic
      : isPhoto
        ? 'Antes e depois'
        : promotion
          ? promotion.name
          : 'Automático',
  )
  const [chosenFormat, setFormat] = useState<FormatChoice>()
  const [selected, setSelected] = useState(0)
  const [edit, setEdit] = useState<Record<number, { title?: string; caption?: string }>>({})
  const [before, setBefore] = useState<File>()
  const [after, setAfter] = useState<File>()
  const [fit, setFit] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [ids] = useState(() => Array.from({ length: 12 }, () => crypto.randomUUID()))
  const [uploaded, setUploaded] = useState<{ before: File; after: File; key: string; id: string }>()
  const service =
    services.find((item) => brand?.brand.highlights.includes(item.name)) ?? services[0]
  const days = campaignDays(date, cadence)
  const minDate = promotion && promotion.startsOn > today ? promotion.startsOn : today
  const promotable = promotion
    ? services.filter((item) => promotion.serviceIds.includes(item.id))
    : []
  const promoDetails = promotable.flatMap((item) => {
    const price = promotion && promoPrice(promotion, item)
    return price == null ? [] : [item.name + ' · ' + priceLabel(item, price)]
  })
  const validity = promotion?.endsOn ? 'Até ' + dateBr(promotion.endsOn) : ''
  const occasion = occasionOf(date)
  const useOccasion = topic === 'Natal' || (topic === 'Automático' && occasion !== '')
  const celebration = topic === 'Natal' ? 'Natal' : occasion
  const formatChoice =
    chosenFormat ??
    (!promotion && !isPhoto && celebration === 'Natal' && useOccasion ? 'social' : 'post')
  const format = formatChoice === 'social' ? 'stories' : formatChoice
  const info = brand?.brand.variables['marca.info']
  const voice = brand?.brand.voice
  const action =
    voice === 'Direto'
      ? 'Agende por mensagem.'
      : voice === 'Sofisticado'
        ? 'Entre em contato para reservar.'
        : 'Conta pra gente o que você procura. Vamos conversar!'
  const chosen =
    request.mode !== 'promotion' && request.caption && topic === request.topic ? request : null
  const single: Draft = chosen
    ? {
        date,
        title: topic,
        subtitle: chosen.subtitle ?? '',
        caption: chosen.caption!,
        format,
      }
    : promotion
      ? {
          date,
          title: promotion.name,
          subtitle: [promoDetails[0], validity].filter(Boolean).join(' • '),
          caption: [promotion.name, ...promoDetails.slice(0, 8), validity, action]
            .filter(Boolean)
            .join('\n')
            .slice(0, 2200),
          format,
        }
      : isPhoto
        ? {
            date,
            title: 'Antes e depois',
            subtitle: '',
            caption: `Um antes e depois de ${identity.name}. Quer saber mais sobre esse trabalho? Fale com a equipe.`,
            format,
          }
        : useOccasion
          ? {
              date,
              title: celebration === 'Natal' ? 'Feliz Natal!' : celebration,
              subtitle:
                celebration === 'Natal'
                  ? 'Obrigada por fazer parte do nosso ano.'
                  : 'Um abraço de toda a nossa equipe.',
              caption:
                celebration === 'Natal'
                  ? `Neste Natal, a equipe de ${identity.name} agradece a quem passou por aqui. ${service ? `Foi bom receber vocês e compartilhar nosso trabalho com ${service.name.toLocaleLowerCase('pt-BR')}.` : 'Cada visita fez parte da nossa história neste ano.'} Boas festas!`
                  : `Um abraço da equipe de ${identity.name} neste ${celebration}. Obrigada por acompanhar nosso trabalho!`,
              format,
            }
          : {
              date,
              title:
                topic !== 'Automático'
                  ? topic
                  : service
                    ? ('Conheça ' + service.name).slice(0, 120)
                    : topics[0][0],
              subtitle: info || topics[0][1],
              caption:
                topic === 'Dica para sua próxima visita'
                  ? topics[1][2]
                  : topic === 'Horários da semana'
                    ? topics[4][2]
                    : service && topic === 'Automático'
                      ? `Quer entender como funciona ${service.name.toLocaleLowerCase('pt-BR')} em ${identity.name}? ${action}`
                      : `Conheça ${identity.name}, o seu ${identity.kind.toLocaleLowerCase('pt-BR')}. ${action}`,
              format,
            }
  const drafts = (
    isWeek
      ? (days.length ? days : ['']).map((day, index): Draft => {
          const holiday = occasionOf(day)
          const [title, subtitle, caption] = topics[index]!
          if (holiday && seasonalDates.includes(day.slice(5)))
            return {
              date: day,
              title: holiday === 'Natal' ? 'Feliz Natal!' : holiday,
              subtitle:
                holiday === 'Natal' || holiday === 'Ano Novo'
                  ? 'Obrigada por fazer parte do nosso ano.'
                  : 'Um abraço de toda a nossa equipe.',
              caption:
                holiday === 'Natal' || holiday === 'Ano Novo'
                  ? `Boas festas da equipe de ${identity.name}! Obrigada a quem fez parte do nosso ano.`
                  : `Um abraço da equipe de ${identity.name}. Obrigada pela confiança em nosso trabalho!`,
              format: 'stories',
            }
          return {
            date: day,
            title: (index === 0 && service ? 'Conheça ' + service.name : title).slice(0, 120),
            subtitle: theme.trim() || (index === 0 && info ? info : subtitle),
            caption: [
              theme.trim(),
              index === 0 && service
                ? `Conheça ${service.name.toLocaleLowerCase('pt-BR')} em ${identity.name}. ${action}`
                : caption,
            ]
              .filter(Boolean)
              .join('\n\n'),
            format: index % 3 === 0 ? 'post' : index % 3 === 1 ? 'stories' : 'status',
          }
        })
      : [single]
  ).map((item, index) => ({ ...item, ...edit[index] }))
  const activeIndex = Math.min(selected, drafts.length - 1)
  const current = drafts[activeIndex]!
  const logoUrl = identity.logoUrl
  const { title, subtitle } = current
  const vertical = current.format !== 'post'
  const artName = identity.name
  const color = identity.color

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const canvas = await compose(
          { title, subtitle, name: artName, color, vertical },
          logoUrl,
          before,
          after,
          fit,
        )
        if (active) {
          setPreview(canvas.toDataURL('image/webp', 0.82))
          setPreviewError('')
        }
      } catch (failure) {
        if (active) {
          setPreview('')
          setPreviewError(
            failure instanceof Error ? failure.message : 'Não foi possível montar a prévia.',
          )
        }
      }
    }
    void refresh()
    return () => {
      active = false
    }
  }, [title, subtitle, artName, color, vertical, logoUrl, before, after, fit])

  function change(changes: { title?: string; caption?: string }) {
    setEdit((value) => ({ ...value, [activeIndex]: { ...value[activeIndex], ...changes } }))
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      let mediaItemId: string | undefined
      if (isPhoto && before && after) {
        const key = JSON.stringify([title, subtitle, artName, color, vertical, logoUrl, fit])
        if (uploaded?.before === before && uploaded.after === after && uploaded.key === key) {
          mediaItemId = uploaded.id
        } else {
          const canvas = await compose(
            { title, subtitle, name: artName, color, vertical },
            logoUrl,
            before,
            after,
            fit,
          )
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/png'),
          )
          if (!blob) throw new Error('Não foi possível salvar a montagem.')
          const saved = await saveMarketingMedia(
            api,
            new File([blob], 'antes-e-depois.png', { type: blob.type }),
            title,
          )
          mediaItemId = saved.id
          setUploaded({ before, after, key, id: saved.id })
        }
      }
      const entries =
        !isWeek && formatChoice === 'social'
          ? [current, { ...current, format: 'status' as const }]
          : drafts
      const tags = brand?.brand.hashtags ?? []
      const pieces: PlanPiece[] = entries.map((draft, index) => ({
        id: ids[index]!,
        creative: {
          title: draft.title.trim(),
          caption: draft.caption.trim(),
          kind: draft.format === 'post' ? 'image' : 'story',
          hashtags: tags,
          variables: {
            ...(isPhoto
              ? { 'imagem.autorizacao': 'Confirmada por quem preparou o criativo' }
              : writeMarketingArt({
                  title: draft.title.trim(),
                  subtitle: draft.subtitle,
                  name: artName,
                  color,
                  vertical: draft.format !== 'post',
                })),
            ...(theme.trim() ? { 'campanha.tema': theme.trim() } : {}),
            ...(promotion ? { 'promocao.id': promotion.id } : {}),
          },
          mediaItemId,
        },
        ...(draft.date
          ? {
              post: {
                title: draft.title.trim(),
                caption: [
                  draft.caption.trim(),
                  ...(draft.format === 'status' ? [] : [tags.join(' ')]),
                ]
                  .filter(Boolean)
                  .join('\n\n')
                  .slice(0, 2200),
                scheduledOn: draft.date,
                format: draft.format,
                channels: [draft.format === 'status' ? 'whatsapp' : 'instagram'],
              },
            }
          : {}),
      }))
      await api.post('marketing/plan', { pieces })
      onSaved(date || null, pieces.length)
    } catch (failure) {
      setError(
        failure instanceof Error && !/^Request failed|^Not found|^Clinic/.test(failure.message)
          ? failure.message
          : 'Não foi possível salvar os criativos. Tente novamente.',
      )
    } finally {
      setSaving(false)
    }
  }

  const valid =
    drafts.every(
      (draft) => !!draft.title.trim() && (draft.date ? draft.date >= minDate : isPhoto),
    ) &&
    (!isPhoto || Boolean(before && after && authorized && !previewError)) &&
    (!promotion?.endsOn || date <= promotion.endsOn)

  return (
    <QuickModal
      isOpen
      size="xl"
      className="mk-modal"
      onOpenChange={(open) => !open && !saving && onClose()}
      title={
        isWeek
          ? 'Planejar campanha'
          : isPhoto
            ? 'Montar antes e depois'
            : promotion
              ? 'Criar divulgação'
              : 'Gerar criativo'
      }
      subtitle={
        isWeek
          ? 'Escolha o intervalo e revise cada peça antes de colocar no calendário.'
          : 'Monte uma arte com a sua marca e revise a legenda.'
      }
      footer={
        <>
          <Button variant="secondary" onPress={onClose} isDisabled={saving}>
            Cancelar
          </Button>
          <Button isDisabled={!valid || saving} onPress={() => void save()}>
            <CalendarDays size={16} aria-hidden />
            {saving
              ? 'Salvando…'
              : !date
                ? 'Salvar criativo'
                : isWeek
                  ? 'Colocar peças no calendário'
                  : 'Salvar no calendário'}
          </Button>
        </>
      }
    >
      <div className="mk-planner">
        <div className="mk-plan-form">
          <DateInputField
            label={isWeek ? 'Começar em' : isPhoto ? 'Data (opcional)' : 'Data da postagem'}
            min={minDate}
            max={promotion?.endsOn ?? undefined}
            value={date}
            onChange={setDate}
          />
          {isWeek ? (
            <>
              <TextInputField
                label="Tema da campanha"
                value={theme}
                onChange={setTheme}
                maxLength={100}
                placeholder="Ex.: Semana da Beleza"
              />
              <span className="mk-label">Frequência</span>
              <Chips
                label="Frequência"
                value={cadence}
                options={[
                  { id: '3', label: '3 peças na semana' },
                  { id: '7', label: '1 por dia, 7 dias' },
                  { id: 'month', label: '4 semanas' },
                ]}
                onChange={setCadence}
              />
              <span className="mk-label">Peças da campanha (toque para revisar)</span>
              <ol className="mk-pieces">
                {drafts.map((item, index) => (
                  <li key={ids[index]}>
                    <button
                      type="button"
                      aria-pressed={activeIndex === index}
                      onClick={() => setSelected(index)}
                    >
                      <small>
                        {dateBr(item.date)} · {formats[item.format]}
                      </small>
                      <span>{item.title}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              {!isPhoto && !promotion ? (
                <SelectField
                  label="Assunto"
                  value={topic}
                  onChange={setTopic}
                  options={[
                    ...new Set([
                      ...(request.mode !== 'promotion' && request.topic ? [request.topic] : []),
                      'Automático',
                      'Dica para sua próxima visita',
                      'Conheça o espaço',
                      'Horários da semana',
                      'Natal',
                    ]),
                  ].map((item) => ({ id: item, label: item }))}
                />
              ) : null}
              <span className="mk-label">Formato</span>
              <Chips
                label="Formato"
                value={formatChoice}
                options={[
                  ...(Object.entries(formats) as [Format, string][]).map(([id, label]) => ({
                    id: id as FormatChoice,
                    label,
                  })),
                  ...(isPhoto
                    ? []
                    : [{ id: 'social' as FormatChoice, label: 'Story e Status juntos' }]),
                ]}
                onChange={setFormat}
              />
            </>
          )}
          {isPhoto ? (
            <>
              <div className="mk-photo-fields">
                <PhotoDrop label="Foto do antes" file={before} onChange={setBefore} />
                <PhotoDrop label="Foto do depois" file={after} onChange={setAfter} />
              </div>
              <span className="mk-label">Enquadramento</span>
              <Chips
                label="Enquadramento"
                value={fit ? 'fit' : 'fill'}
                options={[
                  { id: 'fit', label: 'Foto inteira' },
                  { id: 'fill', label: 'Preencher o quadro' },
                ]}
                onChange={(value) => setFit(value === 'fit')}
              />
              <CheckboxField
                isSelected={authorized}
                onChange={setAuthorized}
                label="Tenho autorização para divulgar estas imagens."
              />
            </>
          ) : null}
          <TextInputField
            label="Título da arte"
            value={current.title}
            onChange={(value) => change({ title: value })}
            maxLength={120}
          />
          <TextAreaField
            label="Legenda"
            value={current.caption}
            onChange={(value) => change({ caption: value })}
            maxLength={2200}
            rows={4}
          />
          {error || previewError ? (
            <p className="apt-error" role="alert">
              {error || previewError}
            </p>
          ) : null}
        </div>
        <div className="mk-plan-preview">
          {preview && (!isPhoto || (before && after)) ? (
            // The preview is generated on-device and never sent to the image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Prévia do criativo" />
          ) : (
            <span className="mk-preview-empty">
              <ImagePlus size={32} aria-hidden />
              <small>
                {isPhoto ? 'Escolha as duas fotos para ver a montagem.' : 'Montando a prévia…'}
              </small>
            </span>
          )}
          {preview && (!isPhoto || (before && after && authorized)) ? (
            <a href={preview} download={current.title + '.webp'}>
              <Download size={16} aria-hidden /> Baixar prévia
            </a>
          ) : null}
        </div>
      </div>
    </QuickModal>
  )
}
