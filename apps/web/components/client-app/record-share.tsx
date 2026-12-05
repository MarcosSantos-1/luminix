'use client'

import { levelNames, missingSteps, type Level } from '@luminix/contracts/anamnesis'
import { ArrowRight, Check, ClipboardList, FilePlus2, Mail, Phone, UserRound } from 'lucide-react'
import { useState } from 'react'
import type { Account, SpaceSummary } from '../../lib/client-app/types'
import { Lines, SpaceLogo } from './ui'

/**
 * Only a record with health history (level II or III) is something to choose about: reuse it or
 * answer a separate one. With just the basics there is nothing saved to withhold (ADR-047).
 */
export const canChooseRecord = (account: Account) => (account.anamnesis?.level ?? 1) >= 2

const steps = (count: number) => `${count} ${count === 1 ? 'etapa' : 'etapas'}`

/** The question asked when adding a space: what it receives and which record it will read. */
export function RecordShare({
  space,
  account,
  busy,
  onJoin,
}: {
  space: SpaceSummary
  account: Account
  busy: boolean
  /** `share`: the space reads the account record; false: it gets one of its own. */
  onJoin: (share: boolean) => void
}) {
  const [share, setShare] = useState(true)
  const needed = (space.anamnesisLevel ?? 1) as Level
  const choosing = canChooseRecord(account)
  const record = account.anamnesis
  const missing = missingSteps(needed, record?.answers ?? {}, record?.photo).length
  const contact = [
    { Icon: UserRound, value: account.name },
    { Icon: Phone, value: account.phone },
    { Icon: Mail, value: account.email },
  ].filter((item) => item.value)
  const options = [
    {
      value: true,
      Icon: ClipboardList,
      title: 'Usar minha ficha salva',
      body: missing
        ? `Aproveita o que você já respondeu. Faltam ${steps(missing)}.`
        : 'Tudo respondido: nada para preencher.',
    },
    {
      value: false,
      Icon: FilePlus2,
      title: 'Preencher uma nova',
      body: 'Só para este espaço. Sua ficha salva não é mostrada a ele.',
    },
  ]

  return (
    <div className="ca-share">
      <header className="ca-share-hero">
        <Lines />
        <SpaceLogo space={space} size={64} />
        <small>{levelNames[needed]}</small>
        <h1>Sua ficha para {space.name}</h1>
        <p>
          {choosing
            ? 'Você já tem uma ficha salva. Escolha o que este espaço vai ver.'
            : 'O espaço precisa conhecer você antes do primeiro atendimento.'}
        </p>
      </header>

      <section className="ca-share-contact">
        <h2>Seu cadastro já vai junto</h2>
        <ul>
          {contact.map(({ Icon, value }) => (
            <li key={value}>
              <Icon size={16} aria-hidden />
              <span>{value}</span>
              <Check size={16} aria-hidden />
            </li>
          ))}
        </ul>
        <p>Nome, celular e e-mail fazem parte do cadastro em qualquer espaço que você adicionar.</p>
      </section>

      <h2 className="ca-share-title">Saúde, alergias e hábitos</h2>
      {choosing ? (
        <div className="ca-share-options" role="radiogroup" aria-label="Qual ficha usar">
          {options.map(({ value, Icon, title, body }) => (
            <button
              key={title}
              type="button"
              role="radio"
              aria-checked={share === value}
              onClick={() => setShare(value)}
            >
              <span className="ca-share-icon">
                <Icon size={20} aria-hidden />
              </span>
              <span className="ca-share-text">
                <strong>{title}</strong>
                <small>{body}</small>
              </span>
              <span className="ca-share-radio">
                {share === value && <Check size={13} aria-hidden />}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="ca-share-single">
          <span className="ca-share-icon">
            <ClipboardList size={20} aria-hidden />
          </span>
          <span className="ca-share-text">
            <strong>Informe seus dados ao espaço</strong>
            <small>
              {!record
                ? 'Uma pergunta por vez, em poucos minutos.'
                : missing
                  ? `O que você já respondeu vai junto. Faltam ${steps(missing)}.`
                  : 'Sua ficha básica já responde tudo o que ele pede.'}
            </small>
          </span>
        </div>
      )}

      <button
        type="button"
        className="ca-button"
        disabled={busy}
        onClick={() => onJoin(choosing ? share : true)}
      >
        {busy
          ? 'Aguarde…'
          : choosing
            ? 'Continuar'
            : missing
              ? 'Informar meus dados'
              : 'Enviar e entrar'}{' '}
        <ArrowRight size={18} aria-hidden />
      </button>
      <p className="ca-note">Só a equipe de {space.name} vê o que você informar aqui.</p>
    </div>
  )
}
