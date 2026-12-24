'use client'

import { Button } from '@heroui/react'
import { AlertTriangle, CheckCircle2, FileUp, Monitor, Smartphone, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { TextInputField } from '@/components/ui/fields'
import {
  ContactsFileError,
  planContacts,
  readContactsFile,
  type FoundContact,
} from '@/lib/contacts-import'
import { formatBrPhone } from '@/lib/phone'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import './contacts.css'

const MAX_FILE = 60 * 1024 * 1024
/** One import; the requests go in batches, under the panel's size and rate limits. */
const MAX_CONTACTS = 5000
const BATCH = 500

export const contactPhone = (phone: string) =>
  phone.startsWith('+55') ? formatBrPhone(phone) : phone
const people = (count: number) =>
  `${count.toLocaleString('pt-BR')} ${count === 1 ? 'contato' : 'contatos'}`

type Device = 'iphone' | 'android' | 'computer'
const guides: { id: Device; label: string; steps: string[]; note?: string }[] = [
  {
    id: 'iphone',
    label: 'iPhone',
    steps: [
      'Abra o app Contatos e toque em “Listas”, no canto de cima.',
      'Segure o dedo em “Todos os Contatos” e toque em “Exportar”.',
      'Escolha “Salvar em Arquivos”.',
      'Volte aqui, toque na caixa abaixo e escolha esse arquivo.',
    ],
  },
  {
    id: 'android',
    label: 'Android',
    steps: [
      'Abra o app Contatos.',
      'Toque em “Organizar” e depois em “Exportar para arquivo”.',
      'O arquivo fica na pasta Downloads.',
      'Volte aqui, toque na caixa abaixo e escolha esse arquivo.',
    ],
    note: 'No Samsung: menu ☰, “Gerenciar contatos”, “Importar ou exportar contatos” e “Exportar”.',
  },
  {
    id: 'computer',
    label: 'Computador',
    steps: [
      'Tem uma planilha? Deixe uma coluna com o nome e outra com o WhatsApp, e salve em Excel (.xlsx) ou CSV.',
      'Contatos no Google? Entre em contacts.google.com e clique em “Exportar”.',
      'Arraste o arquivo para a caixa abaixo ou clique nela.',
    ],
  },
]

function currentDevice(): Device {
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return 'iphone'
  return /Android/.test(navigator.userAgent) ? 'android' : 'computer'
}

const fileErrors = {
  'old-excel':
    'Este é um Excel antigo (.xls). Abra a planilha, use “Salvar como” e escolha .xlsx ou CSV.',
  unknown: 'Não consegui ler este arquivo. Use o .vcf do celular ou uma planilha .xlsx ou .csv.',
  empty:
    'Não achei contatos neste arquivo. Na planilha, confira se há uma coluna de nome e uma de telefone.',
}

/** "Importar contatos": what it is, how to get the file, and the box to drop it. */
export function ContactsImportModal({
  api,
  isOpen,
  onOpenChange,
  onAddClient,
}: {
  api: ClinicApi
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onAddClient: () => void
}) {
  const [device, setDevice] = useState<Device>('computer')
  const [saved, setSaved] = useState(0)
  const [found, setFound] = useState<FoundContact[] | null>(null)
  const [areaCode, setAreaCode] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [clearing, setClearing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [done, setDone] = useState<{ added: number; total: number } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const plan = useMemo(
    () => (found ? planContacts(found, areaCode.length === 2 ? areaCode : '') : null),
    [found, areaCode],
  )

  useEffect(() => {
    if (!isOpen) return
    /* eslint-disable react-hooks/set-state-in-effect -- a fresh start each time it opens */
    setDevice(currentDevice())
    setFound(null)
    setAreaCode('')
    setDragging(false)
    setBusy(false)
    setClearing(false)
    setError('')
    setNotice('')
    setDone(null)
    /* eslint-enable react-hooks/set-state-in-effect */
    let active = true
    api
      .get<{ total: number }>('contacts')
      .then((body) => active && setSaved(body.total))
      .catch(() => undefined)
    // A file dropped beside the box must not make the browser leave the panel.
    const stay = (event: DragEvent) => event.preventDefault()
    window.addEventListener('dragover', stay)
    window.addEventListener('drop', stay)
    return () => {
      active = false
      window.removeEventListener('dragover', stay)
      window.removeEventListener('drop', stay)
    }
  }, [api, isOpen])

  async function open(file: File | undefined) {
    if (!file || busy) return
    setError('')
    setNotice('')
    if (file.size > MAX_FILE) return setError('Este arquivo é grande demais (máximo de 60 MB).')
    setBusy(true)
    try {
      setFound(await readContactsFile(file))
    } catch (caught) {
      setError(fileErrors[caught instanceof ContactsFileError ? caught.reason : 'unknown'])
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function save() {
    if (!plan || busy) return
    const contacts = plan.contacts.slice(0, MAX_CONTACTS)
    setBusy(true)
    setError('')
    setProgress(0)
    let added = 0
    let total = saved
    try {
      for (let at = 0; at < contacts.length; at += BATCH) {
        const body = await api.post<{ added: number; total: number }>('contacts', {
          contacts: contacts.slice(at, at + BATCH),
        })
        added += body.added
        total = body.total
        setProgress(Math.min(1, (at + BATCH) / contacts.length))
      }
      setSaved(total)
      setDone({ added, total })
    } catch (caught) {
      setError(
        caught instanceof ClinicApiError && caught.body?.error === 'Contact limit reached'
          ? 'Sua lista chegou ao limite de 10.000 contatos. Apague a lista atual para importar outra.'
          : 'A importação parou no meio. Tente de novo: o que já entrou não fica repetido.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    setBusy(true)
    setError('')
    try {
      await api.del('contacts')
      setSaved(0)
      setClearing(false)
      setNotice('Lista apagada. Suas clientes cadastradas continuam aqui.')
    } catch {
      setError('Não foi possível apagar a lista agora.')
    } finally {
      setBusy(false)
    }
  }

  const guide = guides.find((item) => item.id === device)!
  const close = (
    <Button variant="secondary" isDisabled={busy} onPress={() => onOpenChange(false)}>
      Fechar
    </Button>
  )

  return (
    <QuickModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      locked
      title={
        done ? 'Contatos importados' : plan ? 'Confira antes de importar' : 'Importar contatos'
      }
      subtitle={
        done || plan
          ? undefined
          : 'Traga os contatos do celular ou de uma planilha de uma vez só. Na hora de adicionar uma cliente, você escolhe da lista em vez de digitar.'
      }
      footer={
        done ? (
          <>
            {close}
            <Button onPress={onAddClient}>Adicionar uma cliente</Button>
          </>
        ) : plan ? (
          <>
            <Button variant="secondary" isDisabled={busy} onPress={() => setFound(null)}>
              Trocar arquivo
            </Button>
            <Button isDisabled={busy || !plan.contacts.length} onPress={() => void save()}>
              {busy
                ? `Importando… ${Math.round(progress * 100)}%`
                : `Importar ${people(Math.min(plan.contacts.length, MAX_CONTACTS))}`}
            </Button>
          </>
        ) : (
          close
        )
      }
    >
      <div className="cimp">
        {done ? (
          <div className="cimp-done" role="status">
            <CheckCircle2 size={44} aria-hidden />
            <strong>
              {done.added
                ? `${people(done.added)} ${done.added === 1 ? 'novo' : 'novos'} na sua lista`
                : 'Sua lista já estava em dia'}
            </strong>
            <p>
              São {people(done.total)} no total. Ninguém recebeu mensagem: o convite só sai quando
              você adicionar cada uma como cliente.
            </p>
          </div>
        ) : plan ? (
          <>
            <p className="cimp-count">
              <strong>{plan.contacts.length.toLocaleString('pt-BR')}</strong>{' '}
              {plan.contacts.length === 1 ? 'contato pronto' : 'contatos prontos'} para entrar na
              lista
            </p>
            {plan.missingAreaCode || areaCode ? (
              <div className="cimp-area">
                <TextInputField
                  label="Qual é o seu DDD?"
                  inputMode="numeric"
                  maxLength={2}
                  placeholder="Ex.: 21"
                  value={areaCode}
                  description={
                    plan.missingAreaCode
                      ? `${people(plan.missingAreaCode)} sem DDD. Com ele, ${plan.missingAreaCode === 1 ? 'esse também entra' : 'esses também entram'}.`
                      : 'Pronto, o DDD foi colocado em quem não tinha.'
                  }
                  onChange={(value) => setAreaCode(value.replace(/\D/g, '').slice(0, 2))}
                />
              </div>
            ) : null}
            {plan.contacts.length ? (
              <ul className="cimp-sample">
                {plan.contacts.slice(0, 6).map((contact) => (
                  <li key={contact.phone}>
                    <strong>{contact.name}</strong>
                    <small>{contactPhone(contact.phone)}</small>
                  </li>
                ))}
                {plan.contacts.length > 6 ? (
                  <li className="is-more">e mais {people(plan.contacts.length - 6)}</li>
                ) : null}
              </ul>
            ) : null}
            {plan.contacts.length > MAX_CONTACTS ? (
              <p className="cimp-note">
                Entram os primeiros {people(MAX_CONTACTS)} em ordem alfabética.
              </p>
            ) : null}
            {plan.skipped ? (
              <p className="cimp-note">
                {people(plan.skipped)} de fora, sem nome ou sem um telefone válido.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="cimp-devices" role="tablist" aria-label="De onde vêm os contatos">
              {guides.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={device === item.id}
                  onClick={() => setDevice(item.id)}
                >
                  {item.id === 'computer' ? (
                    <Monitor size={18} aria-hidden />
                  ) : (
                    <Smartphone size={18} aria-hidden />
                  )}
                  {item.label}
                </button>
              ))}
            </div>
            <ol className="cimp-steps">
              {guide.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {guide.note ? <p className="cimp-note">{guide.note}</p> : null}
            <input
              ref={input}
              type="file"
              hidden
              accept=".vcf,.vcard,text/vcard,text/x-vcard,text/directory,.csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.xls"
              onChange={(event) => void open(event.target.files?.[0])}
            />
            <button
              type="button"
              className={`cimp-drop${dragging ? ' is-dragging' : ''}`}
              disabled={busy}
              onClick={() => input.current?.click()}
              onDragEnter={(event) => {
                event.preventDefault()
                setDragging(true)
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setDragging(false)
              }}
              onDrop={(event) => {
                event.preventDefault()
                setDragging(false)
                void open(event.dataTransfer.files[0])
              }}
            >
              <span className="cimp-drop-icon" aria-hidden>
                <FileUp size={26} />
              </span>
              <strong>
                {busy
                  ? 'Lendo o arquivo…'
                  : device === 'computer'
                    ? 'Arraste o arquivo aqui ou clique para escolher'
                    : 'Toque para escolher o arquivo'}
              </strong>
              <small>Contatos do celular (.vcf) ou planilha (.xlsx, .csv)</small>
            </button>
            <p className="cimp-note">
              Só o nome e o telefone são guardados, e só o seu espaço vê. Importar não envia
              mensagem para ninguém.
            </p>
            {saved ? (
              <div className="cimp-saved">
                <span>
                  Sua lista já tem {people(saved)}. Importar de novo só acrescenta quem falta.
                </span>
                {clearing ? (
                  <span className="cimp-confirm">
                    <Button size="sm" isDisabled={busy} onPress={() => void clear()}>
                      Apagar mesmo
                    </Button>
                    <Button size="sm" variant="ghost" onPress={() => setClearing(false)}>
                      Manter
                    </Button>
                  </span>
                ) : (
                  <Button size="sm" variant="ghost" onPress={() => setClearing(true)}>
                    <Trash2 size={15} aria-hidden /> Apagar lista
                  </Button>
                )}
              </div>
            ) : null}
            {notice ? (
              <p className="cimp-note" role="status">
                {notice}
              </p>
            ) : null}
          </>
        )}
        {error ? (
          <p className="cimp-error" role="alert">
            <AlertTriangle size={18} aria-hidden /> {error}
          </p>
        ) : null}
      </div>
    </QuickModal>
  )
}
