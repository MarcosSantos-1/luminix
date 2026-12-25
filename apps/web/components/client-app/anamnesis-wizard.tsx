'use client'

/* eslint-disable @next/next/no-img-element -- local data URL preview */

import Image from 'next/image'
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ClipboardCheck,
  ImagePlus,
  RefreshCw,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import {
  birthDateProblem,
  flowSteps,
  formatCpf,
  isValidCpf,
  levelNames,
  minutesFor,
  missingSteps,
  questionVisible,
  stepComplete,
  stepEmoji,
  type AnamnesisRecord,
  type Answers,
  type AnswerValue,
  type ExtraQuestion,
  type Level,
  type Question,
} from '@luminix/contracts/anamnesis'
import type { SpaceSummary } from '../../lib/client-app/types'
import { BirthDateField } from './birth-date-field'
import { brandIcons } from './brand-icons'
import { ContactFields, contactProblem, type Contact } from './contact-fields'
import { SpaceLogo } from './ui'

export type WizardMode = 'new' | 'upgrade' | 'renew' | 'edit'

/** Already on record: not asked again, and only the space can change it. */
export type LockedIdentity = { sex?: string; birthDate?: string; cpf?: boolean }

/** Square, small JPEG: enough for the record and light enough for the API. */
async function toPortrait(file: File) {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 360
  canvas
    .getContext('2d')!
    .drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      360,
      360,
    )
  return canvas.toDataURL('image/jpeg', 0.82)
}

/** Whole image, readable but small enough for the API. */
async function toDocument(file: File) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.7)
}

/** CPF or, for who has none (foreigners), a photo of a document. */
function IdentityField({
  answers,
  set,
  document: image,
  onDocument,
}: {
  answers: Answers
  set: (key: string, value: AnswerValue | undefined) => void
  document: string
  onDocument: (image: string) => void
}) {
  const sent = answers.identityDocument === 'sent'
  const [byDocument, setByDocument] = useState(sent)
  const [failure, setFailure] = useState('')
  const digits = String(answers.cpf ?? '')
  const invalid = digits.length === 11 && !isValidCpf(digits)

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      onDocument(await toDocument(file))
      set('identityDocument', 'sent')
      setFailure('')
    } catch {
      setFailure('Não foi possível ler essa imagem. Tente outra.')
    }
  }

  return (
    <div className="aw-field">
      {byDocument ? (
        <div className="aw-field aw-photo aw-document">
          <span className="aw-legend">Foto de um documento (passaporte, RNM, RG ou CNH)</span>
          {image ? <img src={image} alt="Documento escolhido" /> : null}
          <label className="aw-photo-button">
            <ImagePlus size={20} aria-hidden />
            {sent ? 'Trocar documento' : 'Enviar documento'}
            <input type="file" accept="image/*" onChange={pick} />
          </label>
          {sent && !image ? <small>Documento já enviado.</small> : null}
          {failure ? <small className="ca-error">{failure}</small> : null}
        </div>
      ) : (
        <label className="aw-field">
          <span className="aw-legend">CPF</span>
          <input
            className="aw-reveal"
            inputMode="numeric"
            autoComplete="off"
            placeholder="000.000.000-00"
            aria-invalid={invalid || undefined}
            value={formatCpf(digits)}
            onChange={(event) => set('cpf', event.target.value.replace(/\D/g, '').slice(0, 11))}
          />
          {invalid ? (
            <small className="ca-error">Esse CPF não é válido. Confira os números.</small>
          ) : null}
        </label>
      )}
      <button
        type="button"
        className="aw-link"
        onClick={() => {
          set(byDocument ? 'identityDocument' : 'cpf', undefined)
          if (byDocument) onDocument('')
          setByDocument(!byDocument)
        }}
      >
        {byDocument ? 'Usar o CPF' : 'Não tenho CPF: enviar um documento'}
      </button>
    </div>
  )
}

/** Answer card: picture, label and a radio (one answer) or checkbox (many). */
function Option({
  label,
  emoji,
  icon,
  active,
  onPick,
  many,
}: {
  label: string
  emoji?: string
  icon?: ReactNode
  active: boolean
  onPick: () => void
  many?: boolean
}) {
  return (
    <button type="button" aria-pressed={active} data-many={many || undefined} onClick={onPick}>
      {icon || emoji ? (
        <span className="aw-emoji" aria-hidden>
          {icon ?? emoji}
        </span>
      ) : null}
      <span className="aw-option-label">{label}</span>
      <span className="aw-mark" aria-hidden>
        {active && <Check size={12} />}
      </span>
    </button>
  )
}

/** Four or more answers sit in a 2×2 grid. */
const gridOf = (count: number) => (count >= 4 ? true : undefined)

function QuestionField({
  question,
  answers,
  set,
}: {
  question: Question
  answers: Answers
  set: (key: string, value: AnswerValue | undefined) => void
}) {
  if (!questionVisible(question, answers)) return null
  switch (question.kind) {
    case 'choice':
      return (
        <fieldset className="aw-field">
          {question.label && <legend>{question.label}</legend>}
          <div className="aw-options" data-grid={gridOf(question.options.length)}>
            {question.options.map((option) => (
              <Option
                key={option.value}
                label={option.label}
                emoji={option.emoji}
                icon={question.key === 'discovery' ? brandIcons[option.value] : undefined}
                active={answers[question.key] === option.value}
                onPick={() => set(question.key, option.value)}
              />
            ))}
          </div>
        </fieldset>
      )
    case 'yesno':
      return (
        <fieldset className="aw-field">
          <legend>{question.label}</legend>
          <div className="aw-options">
            {(['no', 'yes'] as const).map((value) => {
              const text = question.answers?.[value] ?? {
                label: value === 'no' ? 'Não' : 'Sim',
                emoji: value === 'no' ? '✖️' : '✔️',
              }
              return (
                <Option
                  key={value}
                  label={text.label}
                  emoji={text.emoji}
                  active={answers[question.key] === value}
                  onPick={() => set(question.key, value)}
                />
              )
            })}
          </div>
          {question.details && answers[question.key] === 'yes' && (
            <input
              className="aw-reveal"
              autoFocus
              value={String(answers[question.details.key] ?? '')}
              placeholder={question.details.placeholder}
              maxLength={300}
              onChange={(event) => set(question.details!.key, event.target.value)}
            />
          )}
        </fieldset>
      )
    case 'multi': {
      const selected = (answers[question.key] as string[] | undefined) ?? []
      return (
        <fieldset className="aw-field">
          {question.label && <legend>{question.label}</legend>}
          <div className="aw-options" data-grid={gridOf(question.options.length)}>
            {question.options.map((option) => {
              const on = selected.includes(option.value)
              return (
                <Option
                  key={option.value}
                  many
                  label={option.label}
                  emoji={option.emoji}
                  active={on}
                  onPick={() =>
                    set(
                      question.key,
                      on
                        ? selected.filter((value) => value !== option.value)
                        : [...selected, option.value],
                    )
                  }
                />
              )
            })}
          </div>
        </fieldset>
      )
    }
    case 'toggles':
      return (
        <fieldset className="aw-field">
          {question.label && <legend>{question.label}</legend>}
          <div className="aw-toggles">
            {question.items.map((item) => {
              const on = answers[item.key] === true
              return (
                <div key={item.key}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    onClick={() => set(item.key, !on)}
                  >
                    {item.emoji ? (
                      <span className="aw-emoji" aria-hidden>
                        {item.emoji}
                      </span>
                    ) : null}
                    <span className="aw-option-label">{item.label}</span>
                    <i aria-hidden />
                  </button>
                  {item.details && on && (
                    <input
                      className="aw-reveal"
                      value={String(answers[item.details.key] ?? '')}
                      placeholder={item.details.placeholder}
                      maxLength={300}
                      onChange={(event) => set(item.details!.key, event.target.value)}
                    />
                  )}
                </div>
              )
            })}
          </div>
          <small>Nada se aplica? É só continuar.</small>
        </fieldset>
      )
    case 'date':
      return (
        <BirthDateField
          label={question.label}
          value={String(answers[question.key] ?? '')}
          onChange={(value) => set(question.key, value)}
        />
      )
    case 'text':
      return (
        <label className="aw-field">
          <span className="aw-legend">{question.label}</span>
          <textarea
            className="aw-reveal"
            rows={3}
            maxLength={500}
            placeholder={question.placeholder}
            value={String(answers[question.key] ?? '')}
            onChange={(event) => set(question.key, event.target.value || undefined)}
          />
        </label>
      )
    case 'counter': {
      const value = Number(answers[question.key] ?? 3)
      return (
        <div className="aw-field">
          <span className="aw-legend">{question.label}</span>
          <div className="aw-counter">
            <button
              type="button"
              aria-label="Menos"
              onClick={() => set(question.key, Math.max(question.min, value - 1))}
            >
              −
            </button>
            <output>
              {value}
              {question.unit}
            </output>
            <button
              type="button"
              aria-label="Mais"
              onClick={() => set(question.key, Math.min(question.max, value + 1))}
            >
              +
            </button>
          </div>
        </div>
      )
    }
    default:
      return null
  }
}

export type WizardResult = {
  level: Level
  answers: Answers
  photo: string
  /** "Como descobriu o espaço", stored apart from the record. */
  discovery?: string
  /** Nothing in the record changed: only "como descobriu" was asked. */
  discoveryOnly?: boolean
  /** Identity document photo chosen now (no CPF). */
  document?: string
}

export function AnamnesisWizard({
  mode,
  level,
  initial,
  space,
  saving,
  error,
  onSave,
  onCancel,
  extra = [],
  hidden = [],
  discovery = null,
  identity,
  account,
  onContact,
  preview,
  locked = {},
}: {
  locked?: LockedIdentity
  mode: WizardMode
  level: Level
  initial: AnamnesisRecord | null
  /** Space that asked for it; null for the account record. */
  space: SpaceSummary | null
  saving: boolean
  error: string
  onSave: (record: WizardResult) => void
  onCancel?: () => void
  /** The space's own questions (asked last, before consent). */
  extra?: ExtraQuestion[]
  /** Steps the space turned off. */
  hidden?: string[]
  /** Space name when it still wants to know how she found it. */
  discovery?: string | null
  /** The space asks for CPF or a document; by default only complete records do. */
  identity?: boolean
  /** Name, phone and e-mail already known (Google/Apple or typed before). */
  account: Contact
  onContact: (contact: Contact) => Promise<string | null>
  /** Admin preview: shows the asked screen and never saves. */
  preview?: string
}) {
  const [answers, setAnswers] = useState<Answers>(() => ({
    ...(mode === 'new' ? {} : initial?.answers),
    ...(locked.sex ? { sex: locked.sex } : {}),
    ...(locked.birthDate ? { birthDate: locked.birthDate } : {}),
  }))
  const [photo, setPhoto] = useState(mode === 'new' ? '' : (initial?.photo ?? ''))
  const [viewingPhoto, setViewingPhoto] = useState(false)
  const [contact, setContact] = useState<Contact>(account)
  const [busy, setBusy] = useState(false)
  const [documentPhoto, setDocumentPhoto] = useState('')
  // Upgrades ask only what is missing (and the phone, when the account still has none).
  const [plan] = useState(() =>
    mode === 'upgrade'
      ? [
          ...missingSteps(level, initial?.answers ?? {}, initial?.photo, hidden, identity).map(
            (step) => step.id,
          ),
          ...(account.phone ? [] : ['contact']),
        ]
      : null,
  )
  const [at, setIndex] = useState(-1)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [consent, setConsent] = useState(false)
  const [healthConsent, setHealthConsent] = useState(false)
  const [problem, setProblem] = useState('')

  const visible = flowSteps({
    level,
    // The preview lists the conditional steps too, without preselecting anything.
    answers: preview ? { ...answers, sex: 'female' } : answers,
    hidden,
    discovery,
    extra,
    identity,
  })
    .filter(
      (step) =>
        !plan ||
        plan.includes(step.id) ||
        step.id === 'discovery' ||
        (step.id === 'space-extra' && !stepComplete(step, initial?.answers ?? {})),
    )
    .filter(
      (step) =>
        !(step.id === 'cpf' && locked.cpf) &&
        !(step.id === 'about' && locked.sex && locked.birthDate),
    )
  const total = visible.length
  const index = preview
    ? preview === 'intro'
      ? -1
      : preview === 'consent'
        ? total
        : visible.findIndex((item) => item.id === preview)
    : at
  const step = index >= 0 && index < total ? visible[index] : null
  const atConsent = index >= total
  // Nothing to ask is not nothing to save: a CPF the space already knows, or a record of a lower
  // level whose extra steps the space turned off, still has to be saved.
  const discoveryOnly =
    plan?.length === 0 &&
    (initial?.level ?? 0) >= level &&
    visible.every((item) => item.id === 'discovery')

  // "Continuar" sits at the bottom: each step still opens from its top.
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (preview) return
    for (let node = top.current?.parentElement; node; node = node.parentElement) node.scrollTop = 0
    window.scrollTo(0, 0)
  }, [index, preview])

  function set(key: string, value: AnswerValue | undefined) {
    setProblem('')
    setAnswers((current) => {
      const next = { ...current }
      if (value === undefined || value === '') delete next[key]
      else next[key] = value
      return next
    })
  }

  function go(to: number) {
    setDirection(to > index ? 1 : -1)
    setProblem('')
    setIndex(to)
  }

  function finish() {
    if (preview) return
    const { discovery: source, ...record } = answers
    onSave({
      level,
      answers: record,
      photo,
      discovery: typeof source === 'string' && discovery ? source : undefined,
      discoveryOnly,
      document: documentPhoto || undefined,
    })
  }

  /** "Nada mudou" still stops at what was never answered (como descobriu, a new question). */
  function confirmUnchanged() {
    const pending = visible.findIndex((item) => !stepComplete(item, answers, photo))
    go(pending < 0 ? total : pending)
  }

  async function next() {
    if (preview) return
    if (step?.id === 'about' && answers.birthDate) {
      const young = birthDateProblem(String(answers.birthDate))
      if (young) return setProblem(young)
    }
    if (step && !stepComplete(step, answers, photo))
      return setProblem(
        step.id === 'cpf' && answers.cpf
          ? 'Confira o CPF: os números não conferem.'
          : step.id === 'photo'
            ? 'Adicione uma foto para continuar.'
            : step.id === 'cpf'
              ? 'Informe o CPF ou envie um documento.'
              : 'Responda para continuar.',
      )
    if (step?.id === 'contact') {
      const invalid = contactProblem(contact)
      if (invalid) return setProblem(invalid)
      setBusy(true)
      const failure = await onContact(contact)
      setBusy(false)
      if (failure) return setProblem(failure)
    }
    if (discoveryOnly) return finish()
    go(index + 1)
  }

  async function pickPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      setPhoto(await toPortrait(file))
      setProblem('')
    } catch {
      setProblem('Não foi possível ler essa imagem. Tente outra foto.')
    }
  }

  const who = space?.name ?? 'os espaços que você permitir'
  const intro = {
    new: {
      title: space ? `${space.name} pede uma ficha` : 'Sua ficha Luminix',
      body: `${total} etapas rápidas, cerca de ${minutesFor(total)} min. Você responde uma vez e reaproveita nos espaços que quiser.`,
    },
    upgrade: {
      title: total ? 'Faltam só algumas perguntas' : 'Falta só confirmar',
      body: `${space?.name ?? 'Este espaço'} pede a ${levelNames[level].toLowerCase()}. ${
        total
          ? `Seus dados básicos já estão aqui: ${total === 1 ? 'é 1 etapa' : `são ${total} etapas`}, cerca de ${minutesFor(total)} min.`
          : 'Suas respostas já estão aqui.'
      }`,
    },
    renew: {
      title: 'Hora de atualizar sua ficha',
      body: 'De tempos em tempos o espaço pede para confirmar. Suas respostas já estão preenchidas: confira, ajuste o que mudou e confirme.',
    },
    edit: {
      title: 'Revisar sua ficha',
      body: 'Suas respostas estão preenchidas. Mude o que quiser.',
    },
  }[mode]

  return (
    <div className="aw" ref={top}>
      <header className="aw-top">
        {index >= 0 ? (
          <button
            type="button"
            className="ca-icon-button"
            aria-label="Voltar"
            onClick={() => go(index - 1)}
          >
            <ArrowLeft size={18} aria-hidden />
          </button>
        ) : onCancel ? (
          <button type="button" className="ca-icon-button" aria-label="Fechar" onClick={onCancel}>
            <ArrowLeft size={18} aria-hidden />
          </button>
        ) : (
          <Image
            className="aw-logo"
            src="/brand/logo-letter-default.png"
            width={1774}
            height={400}
            alt="Luminix"
            priority
          />
        )}
        {space ? (
          <span className="ca-flow-space">
            <SpaceLogo space={space} size={28} /> {space.name}
          </span>
        ) : (
          <span className="ca-flow-space">{levelNames[level]}</span>
        )}
      </header>

      {index >= 0 && (
        <div
          className="aw-progress"
          aria-label={`Etapa ${Math.min(index + 1, total + 1)} de ${total + 1}`}
        >
          <span style={{ transform: `scaleX(${Math.min(index + 1, total + 1) / (total + 1)})` }} />
        </div>
      )}

      <section key={index} className="aw-stage" data-direction={direction} aria-live="polite">
        {index < 0 && (
          <div className="aw-intro">
            <span className="aw-intro-icon">
              {mode === 'renew' ? (
                <RefreshCw size={30} aria-hidden />
              ) : (
                <ClipboardCheck size={30} aria-hidden />
              )}
            </span>
            <p className="aw-kicker">{levelNames[level]}</p>
            <h1>{intro.title}</h1>
            <p className="ca-lead">{intro.body}</p>
            <ul className="aw-promises">
              <li>Uma pergunta por vez, sem textos longos.</li>
              <li>Só {who} verá as respostas.</li>
              {level > 1 && mode !== 'renew' && (
                <li>De tempos em tempos pedimos para confirmar.</li>
              )}
            </ul>
          </div>
        )}

        {step && (
          <div className="aw-step">
            <span className="aw-step-icon" aria-hidden>
              {stepEmoji[step.id] ?? '📝'}
            </span>
            <h1>{step.title}</h1>
            <p className="ca-lead">{step.subtitle}</p>
            {step.questions
              .filter(
                (question) =>
                  !('key' in question && question.key === 'sex' && locked.sex) &&
                  !('key' in question && question.key === 'birthDate' && locked.birthDate),
              )
              .map((question, position) =>
                question.kind === 'cpf' ? (
                  <IdentityField
                    key="cpf"
                    answers={answers}
                    set={set}
                    document={documentPhoto}
                    onDocument={setDocumentPhoto}
                  />
                ) : question.kind === 'contact' ? (
                  <div
                    key="contact"
                    className="ca-form"
                    onChange={(event) => {
                      const input = event.target as HTMLInputElement
                      setProblem('')
                      setContact((current) => ({ ...current, [input.name]: input.value }))
                    }}
                  >
                    <ContactFields {...contact} />
                  </div>
                ) : question.kind === 'photo' ? (
                  <div key="photo" className="aw-photo" data-filled={photo ? true : undefined}>
                    {photo ? (
                      <button
                        type="button"
                        className="aw-photo-frame aw-photo-zoom"
                        onClick={() => setViewingPhoto(true)}
                        aria-label="Ver foto maior"
                      >
                        <img src={photo} alt="Sua foto" />
                      </button>
                    ) : (
                      <span className="aw-photo-frame">
                        <UserRound size={64} aria-hidden />
                      </span>
                    )}
                    {photo && <small className="aw-photo-tip">Toque na foto para ver maior</small>}
                    {viewingPhoto && photo && (
                      <div
                        className="aw-photo-viewer"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Sua foto"
                        onClick={() => setViewingPhoto(false)}
                      >
                        <div onClick={(event) => event.stopPropagation()}>
                          <img src={photo} alt="Sua foto em tamanho maior" />
                          <div className="aw-photo-viewer-actions">
                            <button
                              type="button"
                              className="aw-photo-button is-danger"
                              onClick={() => {
                                setPhoto('')
                                setViewingPhoto(false)
                              }}
                            >
                              <Trash2 size={18} aria-hidden /> Remover
                            </button>
                            <button
                              type="button"
                              className="aw-photo-button"
                              onClick={() => setViewingPhoto(false)}
                            >
                              <X size={18} aria-hidden /> Fechar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="aw-photo-buttons">
                      <label className="aw-photo-button is-primary">
                        <Camera size={20} aria-hidden />
                        {photo ? 'Tirar outra' : 'Tirar foto'}
                        <input type="file" accept="image/*" capture="user" onChange={pickPhoto} />
                      </label>
                      <label className="aw-photo-button">
                        <ImagePlus size={20} aria-hidden />
                        Escolher da galeria
                        <input type="file" accept="image/*" onChange={pickPhoto} />
                      </label>
                    </div>
                  </div>
                ) : (
                  <QuestionField key={position} question={question} answers={answers} set={set} />
                ),
              )}
          </div>
        )}

        {atConsent && (
          <div className="aw-step">
            <h1>Último passo</h1>
            <p className="ca-lead">Confirme para salvar sua ficha.</p>
            <label className="ca-check ca-permission">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                <strong>As informações são verdadeiras</strong>
                Autorizo {who} a usar estas respostas no meu atendimento e vou atualizá-las se algo
                mudar.
              </span>
            </label>
            <label className="ca-check ca-permission">
              <input
                type="checkbox"
                checked={healthConsent}
                onChange={(event) => setHealthConsent(event.target.checked)}
              />
              <span>
                <strong>Consinto o uso dos meus dados de saúde</strong>
                Somente para {who} avaliar e cuidar do meu atendimento, como explica a{' '}
                <a href="/privacidade#saude" target="_blank" rel="noreferrer">
                  Política de privacidade
                </a>
                . Nunca para publicidade. Posso apagar a ficha quando quiser.
              </span>
            </label>
          </div>
        )}
      </section>

      <footer className="aw-actions">
        <p className="ca-error" role="alert">
          {problem || error}
        </p>
        {index < 0 ? (
          <>
            <button type="button" className="ca-button" onClick={() => go(0)}>
              {mode === 'renew' ? 'Revisar respostas' : 'Começar'}{' '}
              <ArrowRight size={18} aria-hidden />
            </button>
            {mode === 'renew' && (
              <button type="button" className="ca-button ghost" onClick={confirmUnchanged}>
                Nada mudou, confirmar
              </button>
            )}
          </>
        ) : atConsent ? (
          <button
            type="button"
            className="ca-button"
            disabled={!preview && (!consent || !healthConsent || saving)}
            onClick={finish}
          >
            {saving ? 'Salvando…' : 'Salvar ficha'} <Check size={18} aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            className="ca-button"
            disabled={busy || saving}
            onClick={() => void next()}
          >
            {busy || saving ? 'Salvando…' : 'Continuar'} <ArrowRight size={18} aria-hidden />
          </button>
        )}
      </footer>
    </div>
  )
}
