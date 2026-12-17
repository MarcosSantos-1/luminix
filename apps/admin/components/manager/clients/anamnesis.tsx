'use client'

import {
  Camera,
  Check,
  ClipboardCheck,
  ImagePlus,
  OctagonAlert,
  ShieldCheck,
  Target,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useRef, useState } from 'react'
import {
  anamnesisAlerts,
  anamnesisGoals,
  expiresAt,
  levelNames,
  questionVisible,
  steps as allSteps,
  stepsFor,
  type Answers,
  type AnswerValue,
  type Level,
  type Question,
  type SpaceRules,
  type Step,
} from '@luminix/contracts/anamnesis'
import { dateBr } from '../business/format'
import './clients.css'

export type StaffAnamnesis = {
  version?: number
  level: Level
  answeredAt: string
  answers: Answers
}
export type AnamnesisSummary = { level: Level; answeredAt: string; by: 'client' | 'staff' } | null
/** What the client detail brings about the record, besides the answers. */
export type AnamnesisDetail = SpaceRules & {
  record: StaffAnamnesis | null
  shared: boolean
  discoverySource?: string | null
  hasAccount?: boolean
}

const answered = (value: AnswerValue | undefined) =>
  value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0)

/** What the registration already has: the record never asks it a second time. */
export type KnownBasics = { sex?: boolean; birthDate?: boolean }

/**
 * The shared script without photo, contact and CPF (the team has them on the client record), and
 * without sex and birth date when the registration already has them.
 */
export function staffSteps(
  level: Level,
  answers: Answers,
  hidden?: string[],
  known: KnownBasics = {},
): Step[] {
  return stepsFor(level, answers, hidden)
    .filter((step) => step.id !== 'photo' && step.id !== 'contact' && step.id !== 'cpf')
    .map((step) => {
      if (step.id !== 'about') return step
      const skip = (key: string) =>
        (key === 'sex' && known.sex) || (key === 'birthDate' && known.birthDate)
      return {
        ...step,
        required: step.required.filter((key) => !skip(key)),
        questions: step.questions.filter((question) => !('key' in question) || !skip(question.key)),
      }
    })
    .filter((step) => step.questions.length > 0)
}

/** The same questions, worded for the person at the counter asking the client. */
const staffCopy: Record<string, { title: string; subtitle: string }> = {
  about: { title: 'Dados da ficha', subtitle: 'O básico para indicar os cuidados certos.' },
  allergies: {
    title: 'Alergias',
    subtitle: 'Pergunte à cliente. Define os produtos e materiais que podem ser usados.',
  },
  health: {
    title: 'Saúde',
    subtitle: 'Doenças diagnosticadas e tratamento atual, para evitar o que não combina.',
  },
  medications: {
    title: 'Medicamentos',
    subtitle: 'Alguns remédios mudam cicatrização, sensibilidade e resultado.',
  },
  moment: {
    title: 'Gestação e amamentação',
    subtitle: 'Muda o que é seguro oferecer agora.',
  },
  attention: {
    title: 'Condições de atenção',
    subtitle: 'Marque só o que a cliente confirmar. O que ficar sem marca conta como "não".',
  },
  body: {
    title: 'Corpo e histórico',
    subtitle: 'Importante para aparelhos, correntes e protocolos específicos.',
  },
  habits: { title: 'Hábitos', subtitle: 'Fumo e álcool influenciam a pele e a recuperação.' },
  activity: {
    title: 'Atividade física e hidratação',
    subtitle: 'Corpo ativo e hidratado responde melhor aos tratamentos.',
  },
  skin: { title: 'Pele', subtitle: 'A percepção da própria cliente já ajuda.' },
  procedures: {
    title: 'Procedimentos anteriores',
    subtitle: 'O que ela já fez guia o próximo passo.',
  },
  goals: { title: 'Objetivos', subtitle: 'O que a cliente busca. Pode marcar mais de um.' },
}

/** Whether the team answered anything on this screen (an unanswered one can be skipped). */
export function staffStepStarted(step: Step, answers: Answers) {
  return step.questions.some((question) => 'key' in question && answered(answers[question.key]))
}

/** Answers that are health data (they need the client's confirmation), not registration data. */
export const hasHealthAnswers = (answers: Answers) =>
  Object.keys(answers).some((key) => !['sex', 'birthDate', 'cpf'].includes(key))

export function staffStepComplete(step: Step, answers: Answers) {
  return step.required.every((key) => key === 'photo' || answered(answers[key]))
}

/** Valid (and not expired) for the level the space asks. */
export function anamnesisState(summary: AnamnesisSummary, required: Level, rules?: SpaceRules) {
  if (!summary) return 'missing' as const
  if (summary.level < required) return 'incomplete' as const
  if (rules?.requestedAt && Date.parse(summary.answeredAt) < Date.parse(rules.requestedAt))
    return 'expired' as const
  const end = expiresAt({ level: summary.level, answeredAt: summary.answeredAt }, rules)
  if (end && end.getTime() < Date.now()) return 'expired' as const
  return 'ok' as const
}

export function AnamnesisBadge({
  summary,
  required,
  rules,
}: {
  summary: AnamnesisSummary
  required: Level
  rules?: SpaceRules
}) {
  const state = anamnesisState(summary, required, rules)
  if (state === 'missing') return null
  return (
    <span
      className={`anm-badge is-${state}`}
      title={
        state === 'ok'
          ? `${levelNames[summary!.level]} preenchida em ${dateBr(summary!.answeredAt)}`
          : state === 'expired'
            ? 'Ficha vencida: confirme as respostas'
            : 'Ficha abaixo do nível que o espaço pede'
      }
    >
      {state === 'ok' ? (
        <ShieldCheck size={13} aria-hidden />
      ) : (
        <ClipboardCheck size={13} aria-hidden />
      )}
      {state === 'ok'
        ? 'Anamnese preenchida'
        : state === 'expired'
          ? 'Anamnese vencida'
          : 'Anamnese incompleta'}
    </span>
  )
}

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
        <fieldset className="anm-field">
          {question.label ? <legend>{question.label}</legend> : null}
          <div className="anm-options">
            {question.options.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={answers[question.key] === option.value}
                onClick={() => set(question.key, option.value)}
              >
                {option.emoji ? <span aria-hidden>{option.emoji}</span> : null}
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      )
    case 'yesno':
      return (
        <fieldset className="anm-field">
          <legend>{question.label}</legend>
          <div className="anm-options">
            {(
              [
                ['no', question.answers?.no ?? { label: 'Não', emoji: '' }],
                ['yes', question.answers?.yes ?? { label: 'Sim', emoji: '' }],
              ] as const
            ).map(([value, text]) => (
              <button
                key={value}
                type="button"
                aria-pressed={answers[question.key] === value}
                onClick={() => set(question.key, value)}
              >
                {text.emoji ? <span aria-hidden>{text.emoji}</span> : null}
                {text.label}
              </button>
            ))}
          </div>
          {question.details && answers[question.key] === 'yes' ? (
            <input
              className="anm-reveal"
              value={String(answers[question.details.key] ?? '')}
              placeholder={question.details.placeholder}
              maxLength={300}
              onChange={(event) => set(question.details!.key, event.target.value)}
            />
          ) : null}
        </fieldset>
      )
    case 'multi': {
      const selected = (answers[question.key] as string[] | undefined) ?? []
      return (
        <fieldset className="anm-field">
          {question.label ? <legend>{question.label}</legend> : null}
          <div className="anm-chips">
            {question.options.map((option) => {
              const on = selected.includes(option.value)
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set(
                      question.key,
                      on
                        ? selected.filter((value) => value !== option.value)
                        : [...selected, option.value],
                    )
                  }
                >
                  {on ? (
                    <Check size={13} aria-hidden />
                  ) : option.emoji ? (
                    <span aria-hidden>{option.emoji}</span>
                  ) : null}{' '}
                  {option.label}
                </button>
              )
            })}
          </div>
        </fieldset>
      )
    }
    case 'toggles':
      return (
        <fieldset className="anm-field">
          {question.label ? <legend>{question.label}</legend> : null}
          <div className="anm-toggles">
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
                    <span>
                      {item.emoji ? <span aria-hidden>{item.emoji} </span> : null}
                      {item.label}
                    </span>
                    <i aria-hidden />
                  </button>
                  {item.details && on ? (
                    <input
                      className="anm-reveal"
                      value={String(answers[item.details.key] ?? '')}
                      placeholder={item.details.placeholder}
                      maxLength={300}
                      onChange={(event) => set(item.details!.key, event.target.value)}
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
          <small>
            Nada se aplica? É só continuar: o que ficar sem marca conta como &ldquo;não&rdquo;.
          </small>
        </fieldset>
      )
    case 'date':
      return (
        <label className="anm-field">
          <span className="anm-legend">{question.label}</span>
          <input
            type="date"
            className="anm-date"
            value={String(answers[question.key] ?? '')}
            max={new Date().toLocaleDateString('en-CA')}
            onChange={(event) => set(question.key, event.target.value)}
          />
        </label>
      )
    case 'counter': {
      const value = Number(answers[question.key] ?? 3)
      return (
        <div className="anm-field">
          <span className="anm-legend">{question.label}</span>
          <div className="anm-counter">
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

/** One step of the script, controlled by the parent (the modal owns the footer buttons). */
export function AnamnesisStep({
  step,
  answers,
  onChange,
  position,
}: {
  step: Step
  answers: Answers
  onChange: (answers: Answers) => void
  /** "Etapa 2 de 9", above the title. */
  position?: { index: number; total: number }
}) {
  function set(key: string, value: AnswerValue | undefined) {
    const next = { ...answers }
    if (value === undefined || value === '') delete next[key]
    else next[key] = value
    onChange(next)
  }
  return (
    <div className="anm-step">
      {position ? (
        <small className="anm-count">
          Etapa {position.index} de {position.total}
        </small>
      ) : null}
      <h3>{staffCopy[step.id]?.title ?? step.title}</h3>
      <p>{staffCopy[step.id]?.subtitle ?? step.subtitle}</p>
      <div className="anm-card">
        {step.questions.map((question, index) => (
          <QuestionField key={index} question={question} answers={answers} set={set} />
        ))}
      </div>
    </div>
  )
}

/** A JPEG data URL of at most ~640px, small enough for the record (the server caps it). */
async function toJpeg(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('image'))
      element.src = url
    })
    const scale = Math.min(1, 640 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.82, 0.7, 0.55]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.length <= 380_000) return data
    }
    throw new Error('size')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** First screen of the complete record: the photo is optional here. */
export function AnamnesisPhotoStep({
  photo,
  onChange,
  name,
}: {
  photo: string | null
  onChange: (photo: string | null) => void
  name: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState('')
  return (
    <div className="anm-step">
      <h3>Foto da cliente</h3>
      <p>
        Opcional. Se tirar agora, a ficha já fica com o rosto de {name || 'a cliente'} e ela não
        precisa enviar depois. Rosto visível, sem filtro.
      </p>
      <div className="anm-card anm-photo">
        <span className="anm-photo-frame">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local data URL, not a file
            <img src={photo} alt={`Foto de ${name || 'a cliente'}`} />
          ) : (
            <Camera size={34} aria-hidden />
          )}
        </span>
        <div className="anm-photo-actions">
          <button type="button" onClick={() => input.current?.click()}>
            <ImagePlus size={17} aria-hidden /> {photo ? 'Trocar a foto' : 'Tirar ou escolher foto'}
          </button>
          {photo ? (
            <button type="button" className="is-quiet" onClick={() => onChange(null)}>
              <Trash2 size={16} aria-hidden /> Remover
            </button>
          ) : null}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            setProblem('')
            toJpeg(file).then(onChange, () =>
              setProblem('Não foi possível usar esta foto. Tente outra.'),
            )
          }}
        />
        {problem ? (
          <p className="apt-error" role="alert">
            {problem}
          </p>
        ) : null}
        <small>Pode pular: a foto também pode ser adicionada depois, na ficha.</small>
      </div>
    </div>
  )
}

/** Label of an answer value for the read-only view. */
function answerText(question: Question, answers: Answers): { label: string; value: string }[] {
  const yes = (value: AnswerValue | undefined) =>
    value === 'yes' ? 'Sim' : value === 'no' ? 'Não' : value === 'unknown' ? 'Não sei' : ''
  switch (question.kind) {
    case 'choice': {
      const value = answers[question.key]
      const option = question.options.find((item) => item.value === value)
      return option ? [{ label: question.label ?? 'Resposta', value: option.label }] : []
    }
    case 'yesno': {
      const value = yes(answers[question.key])
      if (!value) return []
      const detail = question.details ? answers[question.details.key] : undefined
      return [{ label: question.label, value: detail ? `${value} — ${String(detail)}` : value }]
    }
    case 'multi': {
      const selected = (answers[question.key] as string[] | undefined) ?? []
      const labels = question.options
        .filter((option) => selected.includes(option.value))
        .map((option) => option.label)
      return labels.length ? [{ label: question.label ?? 'Itens', value: labels.join(', ') }] : []
    }
    case 'toggles':
      return question.items
        .filter((item) => answers[item.key] === true)
        .map((item) => ({
          label: item.label,
          value:
            item.details && answers[item.details.key] ? String(answers[item.details.key]) : 'Sim',
        }))
    case 'date':
      return answers[question.key]
        ? [{ label: question.label, value: dateBr(String(answers[question.key])) }]
        : []
    case 'counter':
      return answers[question.key] !== undefined
        ? [{ label: question.label, value: `${answers[question.key]}${question.unit}` }]
        : []
    default:
      return []
  }
}

/**
 * Contraindications and points of care, the strongest first, plus what the client wants.
 * `compact` drops the hints (appointment sheet); returns nothing when there is nothing to flag.
 */
export function AnamnesisAlerts({ answers, compact }: { answers: Answers; compact?: boolean }) {
  const alerts = anamnesisAlerts(answers)
  const { goals, regions } = anamnesisGoals(answers)
  if (!alerts.length && !goals.length) return null
  return (
    <div className={`anm-alerts${compact ? ' is-compact' : ''}`}>
      {alerts.length ? (
        <ul aria-label="Alertas da anamnese">
          {alerts.map((alert) => (
            <li key={alert.key} className={`is-${alert.tone}`} title={alert.hint}>
              {alert.tone === 'stop' ? (
                <OctagonAlert size={15} aria-hidden />
              ) : (
                <TriangleAlert size={15} aria-hidden />
              )}
              <span>
                <strong>{alert.label}</strong>
                {compact ? null : <small>{alert.hint}</small>}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {goals.length ? (
        <p className="anm-goals">
          <Target size={15} aria-hidden />
          <span>
            <strong>Objetivos:</strong> {goals.join(', ')}
            {regions.length ? <small> · {regions.join(', ')}</small> : null}
          </span>
        </p>
      ) : null}
      {alerts.length && !compact ? (
        <p className="anm-alerts-note">
          Apoio para a equipe. A avaliação da profissional e, na dúvida, a liberação médica vêm
          primeiro.
        </p>
      ) : null}
    </div>
  )
}

/** The filled record as a short, scannable summary grouped by step. */
export function AnamnesisView({
  record,
  extra = [],
}: {
  record: StaffAnamnesis
  /** Questions the space added; answers live in the same record under their ids. */
  extra?: { id: string; label: string }[]
}) {
  const extraRows = extra
    .filter((item) => record.answers[item.id] !== undefined && record.answers[item.id] !== '')
    .map((item) => {
      const value = record.answers[item.id]
      return {
        label: item.label,
        value:
          value === true || value === 'yes'
            ? 'Sim'
            : value === false || value === 'no'
              ? 'Não'
              : String(value),
      }
    })
  const groups = allSteps
    .filter((step) => step.level <= record.level && step.id !== 'photo')
    .map((step) => ({
      step,
      rows: step.questions.flatMap((question) => answerText(question, record.answers)),
    }))
    .filter((group) => group.rows.length)
  return (
    <div className="anm-view">
      <AnamnesisAlerts answers={record.answers} />
      {groups.map(({ step, rows }) => (
        <section key={step.id}>
          <h4>{step.title}</h4>
          <dl>
            {rows.map((row, index) => (
              <div key={`${row.label}-${index}`}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {extraRows.length ? (
        <section>
          <h4>Perguntas do espaço</h4>
          <dl>
            {extraRows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  )
}

export { levelNames }
