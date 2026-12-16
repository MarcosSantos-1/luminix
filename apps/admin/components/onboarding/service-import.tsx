'use client'

import { Button, toast } from '@heroui/react'
import { FileUp, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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

const maxFiles = 6

type Result = {
  added: ImportRow[]
  updated: ImportRow[]
  same: number
  left: number
  failed: number
  /** The agenda as it was, for "Desfazer". */
  before: Pick<Payload, 'services' | 'occupations'>
}

/**
 * "Send your price list": what the AI reads goes straight into the agenda, and a summary says what
 * changed (with undo). Sending again only brings what is new; repeats stay as they are.
 */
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
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  // Reading takes a while: apply on the agenda as it is when the answer arrives.
  const latest = useRef(payload)
  useEffect(() => {
    latest.current = payload
  }, [payload])

  async function read(files: File[]) {
    if (!files.length || busy) return
    const chosen = files.slice(0, maxFiles)
    const names = catalog.filter((item) => !item.avaliacao).map((item) => item.nome)
    const found: FoundService[] = []
    let failed = 0
    let problem = ''
    for (const [position, file] of chosen.entries()) {
      setBusy(chosen.length > 1 ? `Lendo ${position + 1} de ${chosen.length}…` : 'Lendo sua lista…')
      try {
        if (!staff.user) throw new Error('Sua sessão expirou. Entre novamente.')
        const { data, mime } = await aiFile(file)
        const known = [
          ...new Set([
            ...latest.current.services.map((service) => service.name),
            ...found.map((service) => service.name),
            ...names,
          ]),
        ].slice(0, 500)
        const answer = await askOnboardingAi<{ services: FoundService[] }>(
          clinic.id,
          await staff.user.getIdToken(),
          'service-import',
          { file: data, mime, known },
        )
        found.push(...answer.services)
      } catch (error) {
        failed += 1
        problem = error instanceof Error ? error.message : 'Não foi possível ler o arquivo.'
      }
    }
    setBusy('')
    if (input.current) input.current.value = ''

    const current = latest.current
    const rows = planImport(found, current.services, names)
    if (!rows.length) {
      toast.danger(problem || 'Não encontramos tratamentos nesse arquivo.')
      return
    }
    const services = applyImport<Service>(rows, current.services, (row) => {
      const item = catalog.find((entry) => entry.nome === row.catalogName)
      return serviceFromCatalog(
        item ?? {
          categoria: row.category,
          nome: row.name,
          descricao: row.description ?? '',
          duracao_minutos: 60,
          preco_sugerido_brl: 0,
        },
        current.clinic.defaultAudience,
      )
    })
    setPayload({
      ...current,
      services,
      occupations: [...new Set(services.map((service) => service.category))].slice(0, 20),
    })
    const fitted = services.length - current.services.length
    const added = rows.filter((row) => row.kind === 'add')
    setResult({
      added: added.slice(0, fitted),
      updated: rows.filter((row) => row.kind === 'update'),
      same: rows.filter((row) => row.kind === 'same').length,
      left: added.length - fitted,
      failed,
      before: { services: current.services, occupations: current.occupations },
    })
  }

  const line = (row: ImportRow) => (
    <li key={row.key}>
      <strong>{row.name}</strong>
      <small>
        {row.category}
        {row.priceCents === null ? '' : ` · ${formatMoney(row.priceCents)}`}
        {row.durationMinutes ? ` · ${formatDuration(row.durationMinutes)}` : ''}
      </small>
    </li>
  )

  return (
    <div className="ob2-import">
      <input
        ref={input}
        type="file"
        accept={importTypes}
        multiple
        hidden
        onChange={(event) => void read([...(event.target.files ?? [])])}
      />
      <Button
        className="ob2-import-button"
        fullWidth
        isDisabled={busy !== ''}
        onPress={() => input.current?.click()}
      >
        {busy ? <Loader2 className="ob2-upload-spinner" size={18} /> : <FileUp size={18} />}
        {busy || 'Enviar fotos da minha tabela'}
      </Button>
      <small aria-live="polite">
        {busy ? 'Pode levar até um minuto.' : 'Foto, PDF ou texto. Pode enviar várias.'}
      </small>
      <BlurDialog
        isOpen={result !== null}
        onOpenChange={(open) => !open && setResult(null)}
        size="md"
        title={
          result?.added.length || result?.updated.length ? 'Pronto, preenchemos' : 'Nada novo aqui'
        }
        description="Confira os valores: a IA pode errar."
        footer={
          <>
            <Button className="ob2-cta" fullWidth onPress={() => setResult(null)}>
              Ok
            </Button>
            {result?.added.length || result?.updated.length ? (
              <Button
                className="ob2-quiet"
                variant="ghost"
                fullWidth
                onPress={() => {
                  setPayload({ ...latest.current, ...result.before })
                  setResult(null)
                }}
              >
                Desfazer
              </Button>
            ) : null}
          </>
        }
      >
        {result?.added.length ? (
          <p className="ob2-pay-warning" role="note">
            <strong>Falta completar.</strong> Confira a duração e, depois do cadastro, abra Serviços
            para revisar a descrição (a IA ajuda), ligar os produtos usados e escolher quem faz.
          </p>
        ) : null}
        {result?.failed ? (
          <p className="ob2-field-error" role="alert">
            {result.failed === 1
              ? '1 arquivo não pôde ser lido. Envie de novo.'
              : `${result.failed} arquivos não puderam ser lidos. Envie de novo.`}
          </p>
        ) : null}
        {result?.left ? (
          <p className="ob2-field-error" role="alert">
            A agenda aceita 80 serviços: {result.left} ficaram de fora.
          </p>
        ) : null}
        {result?.added.length ? (
          <>
            <p className="ob2-dialog-section">Novos · {result.added.length}</p>
            <ul className="ob2-import-list">{result.added.map(line)}</ul>
          </>
        ) : null}
        {result?.updated.length ? (
          <>
            <p className="ob2-dialog-section">Atualizados · {result.updated.length}</p>
            <ul className="ob2-import-list">{result.updated.map(line)}</ul>
          </>
        ) : null}
        {result?.same ? (
          <p className="ob2-copy">
            {result.same === 1 ? '1 já estava na agenda.' : `${result.same} já estavam na agenda.`}
          </p>
        ) : null}
      </BlurDialog>
    </div>
  )
}
