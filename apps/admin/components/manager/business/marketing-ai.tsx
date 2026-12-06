'use client'

import { Button } from '@heroui/react'
import { Check, Copy, Info, Wand } from 'lucide-react'
import { useState } from 'react'
import {
  CheckboxField,
  DateInputField,
  MoneyField,
  SelectField,
  TextAreaField,
  TextInputField,
} from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { useWorkspaceSignals } from '../workspace/workspace-signals'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { apiMessage, formatOptions, type AiInfo, type FormatId } from './marketing-engine-model'
import { Chips } from './marketing-visuals'
import './marketing-engine.css'

export type AiKind = 'art' | 'text' | 'campaign' | 'beforeAfter'

/** What a suggestion already knows when it opens the creation flow. */
export type AiPrefill = {
  objective?: string
  occasion?: string
  serviceId?: string
  promotionId?: string
  instructions?: string
  formats?: FormatId[]
  eventDate?: string
}

const kinds = [
  { id: 'art', label: 'Uma arte' },
  { id: 'campaign', label: 'Campanha completa' },
  { id: 'beforeAfter', label: 'Antes e depois' },
  { id: 'text', label: 'Só legendas' },
] as const

const objectives = [
  { id: 'service', label: 'Divulgar um serviço' },
  { id: 'promotion', label: 'Promoção' },
  { id: 'booking', label: 'Abrir agenda' },
  { id: 'seasonal', label: 'Data comemorativa' },
  { id: 'institutional', label: 'Apresentar o espaço' },
  { id: 'free', label: 'Ideia livre' },
] as const

const cents = (value: string) => Number(value.replace(/\D/g, '')) || null

type Captions = { captions: string[]; whatsapp: string; hashtags: string[] }

export function MarketingAiStudio({
  api,
  kind: initialKind,
  prefill,
  today,
  onClose,
  onCreated,
}: {
  api: ClinicApi
  kind: AiKind
  prefill?: AiPrefill
  today: string
  onClose: () => void
  onCreated: () => void
}) {
  const info = useClinicResource<AiInfo>(api, 'marketing/ai')
  const signals = useWorkspaceSignals()
  const [kind, setKind] = useState<AiKind>(initialKind)
  const [objective, setObjective] = useState(prefill?.objective ?? 'service')
  const [serviceId, setServiceId] = useState(prefill?.serviceId ?? '')
  const [promotionId, setPromotionId] = useState(prefill?.promotionId ?? '')
  const [occasion, setOccasion] = useState(prefill?.occasion ?? '')
  const [instructions, setInstructions] = useState(prefill?.instructions ?? '')
  const [price, setPrice] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [eventDate, setEventDate] = useState(prefill?.eventDate ?? '')
  const [single, setSingle] = useState<FormatId>(prefill?.formats?.[0] ?? 'portrait')
  const [many, setMany] = useState<FormatId[]>(prefill?.formats ?? ['portrait', 'story', 'banner'])
  const [family, setFamily] = useState('auto')
  const [photo, setPhoto] = useState('')
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  const [showPrice, setShowPrice] = useState(false)
  const [showContact, setShowContact] = useState(false)
  const [showQr, setShowQr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [texts, setTexts] = useState<Captions>()
  const [copied, setCopied] = useState<number>()
  // One key per intention: tapping twice never creates (or pays) twice.
  const [requestKey] = useState(() => crypto.randomUUID())

  const data = info.data
  const promotions = (data?.promotions ?? []).filter((item) => item.serviceIds.includes(serviceId))
  const formats = kind === 'campaign' ? many : [single]
  const pair = kind === 'beforeAfter'
  const nothing = pair ? !before || !after : !serviceId && !instructions.trim() && !occasion.trim()
  const left = data ? Math.max(0, data.usage.imageLimit - data.usage.images) : 0

  async function submit() {
    setBusy(true)
    setError('')
    const base = {
      objective,
      serviceId: serviceId || null,
      instructions: instructions.trim(),
      occasion: objective === 'seasonal' ? occasion.trim() : '',
    }
    try {
      if (kind === 'text') {
        setTexts(await api.post<Captions>('marketing/ai/captions', { ...base, showPrice }))
      } else {
        await api.post('marketing/ai/campaigns', {
          ...base,
          ...(pair
            ? {
                objective: 'service',
                instructions:
                  base.instructions ||
                  'Arte de antes e depois do tratamento com as fotos enviadas.',
                beforePhotoId: before,
                afterPhotoId: after,
              }
            : {}),
          requestKey,
          formats,
          family,
          promotionId: objective === 'promotion' ? promotionId || null : null,
          priceCents: objective === 'promotion' && !promotionId ? cents(price) : null,
          validUntil: objective === 'promotion' && !promotionId ? validUntil || null : null,
          eventDate: objective === 'booking' ? eventDate || null : null,
          photoItemId: pair ? null : photo || null,
          showPrice,
          showContact,
          showQr,
        })
        showToast(
          'Estamos gerando sua imagem. Ela aparece no Estúdio em cerca de um minuto.',
          'info',
        )
        signals?.refresh()
        onCreated()
      }
    } catch (reason) {
      setError(apiMessage(reason instanceof ClinicApiError ? reason.message : ''))
    } finally {
      setBusy(false)
    }
  }

  const copy = (text: string, index: number) =>
    void navigator.clipboard?.writeText(text).then(() => setCopied(index))

  return (
    <QuickModal
      isOpen
      size="lg"
      className="mk-modal mke-modal"
      onOpenChange={(open) => !open && onClose()}
      title="Criar com IA"
      subtitle="Conte o que quer divulgar. A direção de arte e os textos ficam com a gente."
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            Fechar
          </Button>
          <Button
            isDisabled={
              busy ||
              !data?.enabled ||
              nothing ||
              !formats.length ||
              (kind !== 'text' && left < formats.length)
            }
            onPress={() => void submit()}
          >
            <Wand size={16} aria-hidden />
            {busy ? 'Enviando…' : kind === 'text' ? 'Escrever legendas' : 'Criar'}
          </Button>
        </>
      }
    >
      {data && !data.enabled ? (
        <p className="mk-notice">
          <Info size={16} aria-hidden />A criação com IA ainda não está ligada neste ambiente. As
          peças já criadas continuam no Estúdio.
        </p>
      ) : null}
      {info.error ? <p className="mk-notice">{info.error}</p> : null}
      <div className="mk-form">
        <span className="mk-label">O que criar</span>
        <Chips label="O que criar" value={kind} options={kinds} onChange={setKind} />
        {pair ? (
          data?.beforeAfterPhotos.length ? (
            <div className="mke-pair">
              <PhotoPick
                label="Foto de antes"
                photos={data.beforeAfterPhotos}
                value={before}
                other={after}
                onChange={setBefore}
              />
              <PhotoPick
                label="Foto de depois"
                photos={data.beforeAfterPhotos}
                value={after}
                other={before}
                onChange={setAfter}
              />
            </div>
          ) : (
            <p className="mk-notice">
              <Info size={16} aria-hidden />
              Guarde as fotos em Mídia (pasta Antes e depois ou na pasta da cliente) para usar aqui.
            </p>
          )
        ) : (
          <>
            <span className="mk-label">Objetivo</span>
            <Chips
              label="Objetivo"
              value={objective}
              options={objectives}
              onChange={setObjective}
            />
          </>
        )}
        <SelectField
          label="Serviço"
          value={serviceId || 'none'}
          onChange={(value) => {
            setServiceId(value === 'none' ? '' : value)
            setPromotionId('')
          }}
          options={[
            { id: 'none', label: 'Nenhum em especial' },
            ...(data?.services ?? []).map((item) => ({ id: item.id, label: item.name })),
          ]}
        />
        {objective === 'seasonal' ? (
          <TextInputField
            label="Qual data?"
            value={occasion}
            onChange={setOccasion}
            maxLength={80}
            placeholder="Ex.: Natal, Dia das Mães, Outubro Rosa"
          />
        ) : null}
        {objective === 'promotion' && promotions.length ? (
          <SelectField
            label="Promoção cadastrada"
            value={promotionId || 'none'}
            onChange={(value) => setPromotionId(value === 'none' ? '' : value)}
            options={[
              { id: 'none', label: 'Informar o valor agora' },
              ...promotions.map((item) => ({ id: item.id, label: item.name })),
            ]}
          />
        ) : null}
        {kind !== 'text' && !pair && objective === 'promotion' && !promotionId ? (
          <div className="mke-pair">
            <MoneyField label="Valor promocional" value={price} onChange={setPrice} />
            <DateInputField
              label="Vale até"
              value={validUntil}
              onChange={setValidUntil}
              min={today}
            />
          </div>
        ) : null}
        {kind !== 'text' && !pair && objective === 'booking' ? (
          <DateInputField label="Dia (opcional)" value={eventDate} onChange={setEventDate} />
        ) : null}
        <TextAreaField
          label="O que você quer dizer? (opcional)"
          rows={3}
          maxLength={600}
          placeholder="Escreva do seu jeito. Ex.: quero lotar a quinta à tarde."
          value={instructions}
          onChange={setInstructions}
        />

        {kind === 'text' ? null : (
          <>
            <span className="mk-label">Formato</span>
            {kind === 'campaign' ? (
              <Chips
                label="Formatos"
                multiple
                value={many}
                options={formatOptions}
                onChange={(id) =>
                  setMany((list) =>
                    list.includes(id) ? list.filter((item) => item !== id) : [...list, id],
                  )
                }
              />
            ) : (
              <Chips label="Formato" value={single} options={formatOptions} onChange={setSingle} />
            )}
            <span className="mk-label">Estilo</span>
            <Chips
              label="Estilo"
              scroll
              value={family}
              options={[{ id: 'auto', label: 'Automático' }, ...(data?.families ?? [])]}
              onChange={setFamily}
            />
            {!pair && data?.photos.length ? (
              <>
                <span className="mk-label">Imagem</span>
                <div className="mke-photos" role="radiogroup" aria-label="Imagem">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!photo}
                    onClick={() => setPhoto('')}
                  >
                    <Wand size={20} aria-hidden />
                    Criar com IA
                  </button>
                  {data.photos.slice(0, 11).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={photo === item.id}
                      aria-label={item.title || 'Foto do espaço'}
                      onClick={() => setPhoto(item.id)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.url} alt="" />
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            <CheckboxField
              label="Mostrar o preço do serviço"
              isSelected={showPrice}
              onChange={setShowPrice}
            />
            <CheckboxField
              label="Mostrar o contato"
              isSelected={showContact}
              onChange={setShowContact}
            />
            {data?.business.whatsapp ? (
              <CheckboxField
                label="Incluir QR Code do WhatsApp"
                isSelected={showQr}
                onChange={setShowQr}
              />
            ) : null}
            <small className="mk-muted">
              A IA desenha a peça inteira, com os textos. Confira preços e datas antes de aprovar.
            </small>
            {data ? (
              <small className="mk-muted">
                Restam {left} de {data.usage.imageLimit} artes com IA neste mês. Nada é publicado
                sem você aprovar.
              </small>
            ) : null}
          </>
        )}
        {error ? (
          <p className="mk-notice" role="alert">
            <Info size={16} aria-hidden />
            {error}
          </p>
        ) : null}
        {texts ? (
          <ul className="mk-texts">
            {[
              ...texts.captions.map((text, index) => ({ label: `Legenda ${index + 1}`, text })),
              ...(texts.whatsapp ? [{ label: 'WhatsApp', text: texts.whatsapp }] : []),
              ...(texts.hashtags.length
                ? [{ label: 'Hashtags', text: texts.hashtags.join(' ') }]
                : []),
            ].map((item, index) => (
              <li key={item.label}>
                <header>
                  <strong>{item.label}</strong>
                  <Button size="sm" variant="secondary" onPress={() => copy(item.text, index)}>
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
        ) : null}
      </div>
    </QuickModal>
  )
}

/** Picks one photo of the library for a before/after piece (the other side is shown taken). */
function PhotoPick({
  label,
  photos,
  value,
  other,
  onChange,
}: {
  label: string
  photos: AiInfo['beforeAfterPhotos']
  value: string
  other: string
  onChange: (id: string) => void
}) {
  return (
    <div className="mk-form">
      <span className="mk-label">{label}</span>
      <div className="mke-photos" role="radiogroup" aria-label={label}>
        {photos.slice(0, 40).map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={value === item.id}
            aria-label={item.title || 'Foto'}
            disabled={other === item.id}
            onClick={() => onChange(item.id)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.url} alt="" />
          </button>
        ))}
      </div>
    </div>
  )
}
