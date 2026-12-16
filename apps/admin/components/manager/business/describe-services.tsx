'use client'

import { Button } from '@heroui/react'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { TextAreaField } from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import type { Service, TeamMember } from './catalog-model'

const batch = 40

/**
 * Services without a description (usually read from a photo of the price list): the AI writes a
 * draft, the manager edits and saves.
 */
export function DescribeServices({
  api,
  services,
  team,
  onSaved,
}: {
  api: ClinicApi
  services: Service[]
  team: TeamMember[]
  onSaved: (message: string) => void
}) {
  const [drafts, setDrafts] = useState<{ service: Service; text: string }[] | null>(null)
  const [busy, setBusy] = useState<'' | 'writing' | 'saving'>('')
  const [error, setError] = useState('')
  const missing = services.filter((service) => !service.description.trim())
  if (!missing.length) return null

  async function write() {
    setBusy('writing')
    setError('')
    try {
      const chosen = missing.slice(0, batch)
      const answer = await api.post<{ descriptions: { id: string; description: string }[] }>(
        'onboarding/descriptions-ai',
        { services: chosen.map(({ id, name, category }) => ({ id, name, category })) },
      )
      const texts = new Map(answer.descriptions.map((item) => [item.id, item.description]))
      setDrafts(chosen.map((service) => ({ service, text: texts.get(service.id) ?? '' })))
    } catch {
      setError('A IA não respondeu agora. Tente de novo ou escreva em “Editar”.')
    } finally {
      setBusy('')
    }
  }

  async function save() {
    setBusy('saving')
    setError('')
    let done = 0
    try {
      for (const { service, text } of drafts ?? []) {
        if (!text.trim()) continue
        await api.put(`catalog/services/${service.id}`, {
          name: service.name,
          category: service.category,
          description: text.trim(),
          priceCents: service.priceCents,
          priceType: service.priceType,
          durationMinutes: service.durationMinutes,
          bookingMode: service.bookingMode,
          audience: service.audience,
          sensitive: service.sensitive,
          // Kept as they are: only who is already linked and still in the team.
          ...(team.length && service.professionalIds?.length
            ? { professionalIds: service.professionalIds }
            : {}),
        })
        done += 1
      }
      setDrafts(null)
      onSaved(`${done} ${done === 1 ? 'descrição salva' : 'descrições salvas'}.`)
    } catch {
      setError('Não foi possível salvar tudo. Tente de novo.')
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <div className="svc-todo" role="note">
        <Sparkles size={20} aria-hidden />
        <div>
          <strong>
            {missing.length === 1
              ? '1 serviço precisa ser completado'
              : `${missing.length} serviços precisam ser completados`}
          </strong>
          <p>
            Estão sem descrição. A IA escreve um rascunho e você ajusta. Depois, em “Editar”,
            confira duração, produtos usados e quem faz.
          </p>
          {error && !drafts ? (
            <p className="apt-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <Button isDisabled={busy !== ''} onPress={() => void write()}>
          {busy === 'writing' ? 'Escrevendo…' : 'Preencher com IA'}
        </Button>
      </div>
      {drafts ? (
        <QuickModal
          isOpen
          onOpenChange={(open) => !open && setDrafts(null)}
          size="lg"
          title="Confira as descrições"
          subtitle="A IA pode errar: ajuste o que quiser antes de salvar."
          footer={
            <>
              {error ? (
                <span className="apt-error qm-foot-start" role="alert">
                  {error}
                </span>
              ) : null}
              <Button variant="secondary" onPress={() => setDrafts(null)}>
                Cancelar
              </Button>
              <Button isDisabled={busy !== ''} onPress={() => void save()}>
                {busy === 'saving' ? 'Salvando…' : 'Salvar descrições'}
              </Button>
            </>
          }
        >
          <div className="svc-step">
            {drafts.map(({ service, text }) => (
              <TextAreaField
                key={service.id}
                label={service.name}
                rows={2}
                maxLength={1200}
                value={text}
                onChange={(value) =>
                  setDrafts(
                    (current) =>
                      current?.map((item) =>
                        item.service.id === service.id ? { ...item, text: value } : item,
                      ) ?? null,
                  )
                }
              />
            ))}
          </div>
        </QuickModal>
      ) : null}
    </>
  )
}
