'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowLeft, Pencil } from 'lucide-react'
import {
  expiresAt,
  levelNames,
  recordState,
  recordSummary,
  type ExtraQuestion,
} from '@luminix/contracts/anamnesis'
import { loadSpaceAnamnesis, useClient } from '../../../../../lib/client-app/store'
import { Avatar } from '../../../../../components/client-app/ui'

/** Read-only view of the record the current space sees, with a button to answer again. */
export default function RecordPage() {
  const { account, space, anamnesis } = useClient()
  const [extra, setExtra] = useState<ExtraQuestion[]>([])
  const slug = space?.summary.slug
  useEffect(() => {
    if (!slug) return
    let live = true
    void loadSpaceAnamnesis(slug).then((found) => live && setExtra(found?.extra ?? []))
    return () => {
      live = false
    }
  }, [slug])
  if (!account || !space || !anamnesis) return null
  const state = recordState(anamnesis, space.requiredLevel, space.rules)
  const expiry = expiresAt(anamnesis, space.rules)
  const date = (value: Date) => value.toLocaleDateString('pt-BR')

  return (
    <div className="ca-page ca-record">
      <header className="ca-record-head">
        <Link href="/cliente/perfil" className="ca-icon-button" aria-label="Voltar">
          <ArrowLeft size={18} aria-hidden />
        </Link>
        <h1>Minha ficha</h1>
      </header>
      <section className="ca-record-card ca-record-person">
        <Avatar name={account.name} photo={anamnesis.photo} size={72} />
        <div>
          <strong>{account.name}</strong>
          {account.phone && <small>{account.phone}</small>}
          {account.email && <small>{account.email}</small>}
        </div>
      </section>
      <p className="ca-record-status">
        <strong>
          {state === 'ok' ? '✅ Em dia' : '🔄 Precisa atualizar'} · {levelNames[anamnesis.level]}
        </strong>
        Respondida em {date(new Date(anamnesis.answeredAt))}
        {expiry && state === 'ok' ? ` · vale até ${date(expiry)}` : ''} ·{' '}
        {space.shareAnamnesis ? 'ficha da conta' : `só de ${space.summary.name}`}
      </p>
      {recordSummary(anamnesis.answers, anamnesis.level, extra).map((group) => (
        <section key={group.id} className="ca-record-card">
          <h2>
            {group.emoji} {group.title}
          </h2>
          <dl>
            {group.items.map((item) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <Link className="ca-button" href={`/cliente/anamnese?espaco=${space.summary.slug}`}>
        <Pencil size={17} aria-hidden /> Atualizar respostas
      </Link>
    </div>
  )
}
