'use client'

import { Button } from '@heroui/react'
import { ArrowRight } from 'lucide-react'
import { addDays, dayText, iso, atNoon } from './marketing-model'
import type { MarketingPlanRequest } from './marketing-planner'
import { Panel, Poster, display, photos, type PosterShape } from './marketing-visuals'

type Campaign = {
  id: string
  title: string
  text: string
  /** MM-DD the campaign is about; without it, it can start any day. */
  on?: string
  photo: string | null
  shape: PosterShape
}

const campaigns: Campaign[] = [
  {
    id: 'agenda',
    title: 'Agenda da semana',
    text: 'Para preencher os horários que sobraram.',
    photo: photos.salon,
    shape: 'split',
  },
  {
    id: 'natal',
    title: 'Natal e fim de ano',
    text: 'Agradecimento, vagas das festas e vale-presente.',
    on: '12-25',
    photo: photos.room,
    shape: 'arch',
  },
  {
    id: 'volta',
    title: 'Volte a se cuidar',
    text: 'Para quem sumiu e para quem está começando agora.',
    photo: photos.massage,
    shape: 'blob',
  },
  {
    id: 'mulher',
    title: 'Mês da Mulher',
    text: 'Uma semana de conteúdo para março.',
    on: '03-08',
    photo: photos.skin,
    shape: 'arch',
  },
  {
    id: 'namorados',
    title: 'Dia dos Namorados',
    text: 'Presentes e horários antes do dia 12.',
    on: '06-12',
    photo: photos.nails,
    shape: 'split',
  },
  {
    id: 'cliente',
    title: 'Semana do Cliente',
    text: 'Reconheça quem volta sempre.',
    on: '09-15',
    photo: null,
    shape: 'blob',
  },
]

/** A week before the next occurrence of the date, never in the past. */
function startFor(campaign: Campaign, today: string) {
  if (!campaign.on) return today
  const year = Number(today.slice(0, 4))
  const next = `${year}-${campaign.on}` >= today ? year : year + 1
  const start = addDays(iso(atNoon(`${next}-${campaign.on}`)), -7)
  return start < today ? today : start
}

export function MarketingCampaigns({
  today,
  color,
  brandName,
  onPlan,
}: {
  today: string
  color: string
  brandName: string
  onPlan?: (request: MarketingPlanRequest) => void
}) {
  const sorted = campaigns
    .map((campaign) => ({ ...campaign, start: startFor(campaign, today) }))
    .sort((a, b) => a.start.localeCompare(b.start))
  return (
    <Panel
      title="Campanhas prontas"
      hint="Escolha uma, revise peça por peça e coloque no calendário."
    >
      <ul className="mk-campaigns">
        {sorted.map((campaign) => (
          <li key={campaign.id}>
            <Poster
              ratio="wide"
              shape={campaign.shape}
              color={color}
              photo={campaign.photo}
              eyebrow={brandName}
              title={campaign.title}
            />
            <div>
              <strong className={display.className}>{campaign.title}</strong>
              <p>{campaign.text}</p>
              <footer>
                <small>
                  {campaign.on
                    ? `Começa em ${dayText(campaign.start, { day: '2-digit', month: 'short' })}`
                    : 'Pode começar hoje'}
                </small>
                {onPlan ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      onPlan({ mode: 'week', date: campaign.start, theme: campaign.title })
                    }
                  >
                    Montar <ArrowRight size={14} aria-hidden />
                  </Button>
                ) : null}
              </footer>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
