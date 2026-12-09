'use client'

import { Button, Checkbox, Label, toast } from '@heroui/react'
import { FileUp, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useClinic } from '@/components/clinic-workspace'
import { useStaff } from '@/components/staff-provider'
import rawCatalog from '@/lib/service-catalog.json'
import { aiFile, askOnboardingAi, importTypes } from '@/lib/onboarding-ai'
import { applyImport, planImport, type FoundService, type ImportRow } from '@/lib/service-import'
import {
  formatDuration,
  formatMoney,
  serviceFromCatalog,
  type CatalogItem,
  type Payload,
  type Service,
} from './model'
import { BlurDialog } from './ui'

const catalog = rawCatalog as CatalogItem[]

/** "Send your price list": the AI proposes, the manager checks and only then it enters. */
export function ServiceImport({
  payload,
  setPayload,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
}) {
  const { clinic } = useClinic()
  const staff = useStaff()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())

  async function read(file: File | undefined) {
    if (!file || busy) return
    setBusy(true)
    try {
      if (!staff.user) throw new Error('Sua sessão expirou. Entre novamente.')
      const { data, mime } = await aiFile(file)
      const names = catalog.filter((item) => !item.avaliacao).map((item) => item.nome)
      const known = [...new Set([...payload.services.map((service) => service.name), ...names])]
      const result = await askOnboardingAi<{ services: FoundService[] }>(
        clinic.id,
        await staff.user.getIdToken(),
        'service-import',
        { file: data, mime, known },
      )
      const plan = planImport(result.services, payload.services, names)
      if (!plan.length) throw new Error('Não encontramos tratamentos nesse arquivo.')
      setSkipped(new Set())
      setRows(plan)
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : 'Não foi possível ler o arquivo.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const chosen = rows?.filter((row) => !skipped.has(row.key)) ?? []
  const room = Math.max(0, 80 - payload.services.length)
  const adding = chosen.filter((row) => row.kind === 'add').length

  function confirm() {
    const services = applyImport<Service>(chosen, payload.services, (row) => {
      const item = catalog.find((entry) => entry.nome === row.catalogName)
      return serviceFromCatalog(
        item ?? {
          categoria: row.category,
          nome: row.name,
          descricao: '',
          duracao_minutos: 60,
          preco_sugerido_brl: 0,
        },
        payload.clinic.defaultAudience,
      )
    })
    setPayload({
      ...payload,
      services,
      occupations: [...new Set(services.map((service) => service.category))].slice(0, 20),
    })
    setRows(null)
    toast.success('Lista aplicada. Confira os valores na próxima etapa.')
  }

  return (
    <div className="ob2-import">
      <input
        ref={input}
        type="file"
        accept={importTypes}
        hidden
        onChange={(event) => void read(event.target.files?.[0])}
      />
      <Button
        className="ob2-import-button"
        fullWidth
        isDisabled={busy}
        onPress={() => input.current?.click()}
      >
        {busy ? <Loader2 className="ob2-upload-spinner" size={18} /> : <FileUp size={18} />}
        {busy ? 'Lendo sua lista…' : 'Enviar minha lista de tratamentos'}
      </Button>
      <small aria-live="polite">
        {busy
          ? 'Pode levar até um minuto.'
          : 'Foto, PDF ou texto. A IA preenche os valores e você confere antes.'}
      </small>
      <BlurDialog
        isOpen={rows !== null}
        onOpenChange={(open) => !open && setRows(null)}
        size="md"
        title="Confira o que lemos"
        description="A IA pode errar. Desmarque o que não quiser; nada muda antes de você confirmar."
        footer={
          <Button className="ob2-cta" fullWidth isDisabled={!chosen.length} onPress={confirm}>
            Aplicar {chosen.length} {chosen.length === 1 ? 'item' : 'itens'}
          </Button>
        }
      >
        {adding > room ? (
          <p className="ob2-field-error" role="alert">
            A agenda aceita 80 serviços: só {room} novos vão entrar.
          </p>
        ) : null}
        <ul className="ob2-import-list">
          {rows?.map((row) => (
            <li key={row.key}>
              <Checkbox
                className="ob2-import-row"
                isSelected={!skipped.has(row.key)}
                onChange={(selected) =>
                  setSkipped((current) => {
                    const next = new Set(current)
                    if (selected) next.delete(row.key)
                    else next.add(row.key)
                    return next
                  })
                }
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>
                    <strong>{row.name}</strong>
                    <small>
                      {row.kind === 'update' ? 'Atualiza o que já está' : `Novo · ${row.category}`}
                      {' · '}
                      {row.priceCents === null ? 'sem preço na lista' : formatMoney(row.priceCents)}
                      {row.durationMinutes ? ` · ${formatDuration(row.durationMinutes)}` : ''}
                    </small>
                  </Label>
                </Checkbox.Content>
              </Checkbox>
            </li>
          ))}
        </ul>
      </BlurDialog>
    </div>
  )
}
