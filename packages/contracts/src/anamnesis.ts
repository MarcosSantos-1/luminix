// Anamnesis script shared by the site and the app (ADR-030). One question per screen, grouped in
// short steps. Each space requires a level; a record of a higher level serves lower ones, and the
// steps already answered are never asked again unless the client wants to fill a fresh record.
//
//   Level I   basic: photo, sex, birth date, allergies            (salons, barbershops)
//   Level II  + health, medications, pregnancy, conditions        (nails, brows, waxing, tattoo)
//   Level III + body, habits, activity, skin, procedures, goals   (aesthetics, massage, chiropractic)

export type Level = 1 | 2 | 3
export type AnswerValue = string | boolean | number | string[]
export type Answers = Record<string, AnswerValue>

/** What the API stores for a record (account or space). */
export type AnamnesisRecord = {
  version: 2
  level: Level
  answeredAt: string
  answers: Answers
  photo: string
}

export type Option = { value: string; label: string; emoji?: string }
export type YesNoText = { label: string; emoji: string }

export type Question =
  | { kind: 'choice'; key: string; label?: string; options: Option[] }
  | {
      kind: 'yesno'
      key: string
      label: string
      details?: { key: string; placeholder: string }
      /** Replaces the plain "Não"/"Sim" of this question. */
      answers?: { no: YesNoText; yes: YesNoText }
    }
  | { kind: 'multi'; key: string; label?: string; options: Option[] }
  | {
      kind: 'toggles'
      label?: string
      items: {
        key: string
        label: string
        emoji?: string
        details?: { key: string; placeholder: string }
      }[]
    }
  | { kind: 'date'; key: string; label: string }
  /** Brazilian CPF, stored as 11 digits. */
  | { kind: 'cpf'; key: 'cpf'; label: string }
  | { kind: 'counter'; key: string; label: string; min: number; max: number; unit: string }
  | { kind: 'text'; key: string; label: string; placeholder?: string }
  | { kind: 'photo'; key: 'photo' }
  /** Name, phone (required) and e-mail (optional): saved in the account, not in the record. */
  | { kind: 'contact'; key: 'contact' }

export type Step = {
  id: string
  level: Level
  title: string
  subtitle: string
  /** Keys that must have an answer before moving on. */
  required: string[]
  questions: Question[]
  when?: (answers: Answers) => boolean
}

const habit: Option[] = [
  { value: 'never', label: 'Não', emoji: '🚫' },
  { value: 'socially', label: 'Socialmente', emoji: '🥂' },
  { value: 'yes', label: 'Sim, com frequência', emoji: '🔁' },
]

export const steps: Step[] = [
  {
    id: 'photo',
    level: 1,
    title: 'Uma foto para reconhecerem você',
    subtitle: 'Rosto visível, sem filtro. Aparece na sua ficha e para a equipe na recepção.',
    required: ['photo'],
    questions: [{ kind: 'photo', key: 'photo' }],
  },
  {
    id: 'contact',
    level: 1,
    title: 'Como falamos com você?',
    subtitle: 'Confira o nome e o celular. O e-mail é opcional.',
    required: [],
    questions: [{ kind: 'contact', key: 'contact' }],
  },
  {
    id: 'cpf',
    level: 1,
    title: 'Qual é o seu CPF?',
    subtitle:
      'Este atendimento pede que você se identifique, para a segurança de todos. Só os espaços que você permitir veem.',
    required: ['cpf'],
    questions: [{ kind: 'cpf', key: 'cpf', label: 'CPF' }],
  },
  {
    id: 'about',
    level: 1,
    title: 'Sobre você',
    subtitle: 'O básico para indicar os cuidados certos.',
    required: ['sex', 'birthDate'],
    questions: [
      {
        kind: 'choice',
        key: 'sex',
        label: 'Sexo biológico',
        options: [
          { value: 'female', label: 'Feminino', emoji: '♀️' },
          { value: 'male', label: 'Masculino', emoji: '♂️' },
        ],
      },
      { kind: 'date', key: 'birthDate', label: 'Data de nascimento' },
    ],
  },
  {
    id: 'allergies',
    level: 1,
    title: 'Você tem alguma alergia?',
    subtitle: 'Para deixar produtos e ambiente seguros para você.',
    required: ['allergies', 'cosmeticAllergy'],
    questions: [
      {
        kind: 'yesno',
        key: 'allergies',
        label: 'Alergia a remédios, alimentos ou materiais',
        answers: {
          no: { label: 'Não tenho', emoji: '✅' },
          yes: { label: 'Sim, tenho', emoji: '⚠️' },
        },
        details: { key: 'allergiesDetails', placeholder: 'Ex.: dipirona, látex, níquel' },
      },
      {
        kind: 'choice',
        key: 'cosmeticAllergy',
        label: 'Alergia a cosméticos ou esmaltes',
        options: [
          { value: 'no', label: 'Não tenho', emoji: '✅' },
          { value: 'yes', label: 'Sim, tenho', emoji: '⚠️' },
          { value: 'unknown', label: 'Não sei', emoji: '🤔' },
        ],
      },
    ],
  },
  {
    id: 'health',
    level: 2,
    title: 'Alguma doença diagnosticada?',
    subtitle: 'Ajuda a evitar procedimentos que não combinam com o seu histórico.',
    required: ['diagnosedDisease', 'medicalTreatment'],
    questions: [
      {
        kind: 'yesno',
        key: 'diagnosedDisease',
        label: 'Doença diagnosticada',
        details: { key: 'diagnosedDiseaseDetails', placeholder: 'Qual?' },
      },
      {
        kind: 'yesno',
        key: 'medicalTreatment',
        label: 'Em tratamento médico agora',
        details: { key: 'medicalTreatmentDetails', placeholder: 'Qual tratamento?' },
      },
    ],
  },
  {
    id: 'medications',
    level: 2,
    title: 'Usa algum medicamento contínuo?',
    subtitle: 'Alguns remédios mudam cicatrização, sensibilidade e resultado.',
    required: ['continuousMedications'],
    questions: [
      {
        kind: 'yesno',
        key: 'continuousMedications',
        label: 'Medicamento de uso contínuo',
        details: { key: 'continuousMedicationsDetails', placeholder: 'Quais?' },
      },
      {
        kind: 'toggles',
        label: 'Marque se usa algum destes',
        items: [
          { key: 'anticoagulants', emoji: '🩸', label: 'Anticoagulante' },
          { key: 'roacutan', emoji: '💊', label: 'Isotretinoína (Roacutan)' },
          { key: 'corticosteroids', emoji: '💉', label: 'Corticoide' },
        ],
      },
    ],
  },
  {
    id: 'moment',
    level: 2,
    title: 'Um momento especial?',
    subtitle: 'Gestação e amamentação mudam o que é seguro oferecer agora.',
    required: ['pregnant'],
    when: (answers) => answers.sex === 'female',
    questions: [
      {
        kind: 'choice',
        key: 'pregnant',
        label: 'Está grávida?',
        options: [
          { value: 'no', label: 'Não', emoji: '✅' },
          { value: 'yes', label: 'Sim', emoji: '🤰' },
          { value: 'suspect', label: 'Suspeito', emoji: '🤔' },
        ],
      },
      {
        kind: 'toggles',
        items: [
          { key: 'breastfeeding', emoji: '🤱', label: 'Amamentando' },
          { key: 'birthControl', emoji: '📅', label: 'Uso anticoncepcional' },
        ],
      },
    ],
  },
  {
    id: 'attention',
    level: 2,
    title: 'Alguma condição de atenção?',
    subtitle: 'Checagens rápidas para proteger você durante o atendimento.',
    required: ['aestheticReaction'],
    questions: [
      {
        kind: 'toggles',
        label: 'Marque o que se aplica',
        items: [
          { key: 'diabetes', emoji: '🍬', label: 'Diabetes' },
          { key: 'hypertension', emoji: '📈', label: 'Pressão alta' },
          { key: 'hypotension', emoji: '📉', label: 'Pressão baixa' },
          { key: 'epilepsy', emoji: '⚡', label: 'Epilepsia ou convulsões' },
          { key: 'bleedingDisorder', emoji: '🩸', label: 'Sangra com facilidade ou tem hemofilia' },
          { key: 'keloid', emoji: '🩹', label: 'Cicatriz que cresce (queloide)' },
          { key: 'herpes', emoji: '👄', label: 'Herpes (labial ou outro)' },
        ],
      },
      {
        kind: 'yesno',
        key: 'aestheticReaction',
        label: 'Já teve reação a algum procedimento estético',
        details: { key: 'aestheticReactionDetails', placeholder: 'O que aconteceu?' },
      },
    ],
  },
  {
    id: 'body',
    level: 3,
    title: 'Seu corpo e histórico',
    subtitle: 'Importante para aparelhos, correntes e protocolos específicos.',
    required: ['physicalLimitation'],
    questions: [
      {
        kind: 'toggles',
        label: 'Marque o que se aplica',
        items: [
          { key: 'pacemaker', emoji: '❤️', label: 'Marcapasso' },
          {
            key: 'metalImplants',
            emoji: '🔩',
            label: 'Implante metálico ou prótese',
            details: { key: 'metalImplantsDetails', placeholder: 'Onde?' },
          },
          {
            key: 'cancerHistory',
            emoji: '🎗️',
            label: 'Histórico de câncer',
            details: { key: 'cancerHistoryDetails', placeholder: 'Qual e quando?' },
          },
          { key: 'circulatory', emoji: '🦵', label: 'Trombose ou varizes' },
          {
            key: 'skinDisease',
            emoji: '🧴',
            label: 'Doença de pele (psoríase, vitiligo, dermatite)',
            details: { key: 'skinDiseaseDetails', placeholder: 'Qual?' },
          },
          { key: 'hormonal', emoji: '🦋', label: 'Tireoide, SOP ou outra alteração hormonal' },
        ],
      },
      {
        kind: 'yesno',
        key: 'physicalLimitation',
        label: 'Alguma limitação física',
        details: { key: 'physicalLimitationDetails', placeholder: 'Qual?' },
      },
    ],
  },
  {
    id: 'habits',
    level: 3,
    title: 'Como anda o seu ritmo?',
    subtitle: 'Fumo e álcool influenciam a pele e a recuperação. Sem julgamento.',
    required: ['smoking', 'alcohol'],
    questions: [
      { kind: 'choice', key: 'smoking', label: 'Fuma?', options: habit },
      { kind: 'choice', key: 'alcohol', label: 'Bebe?', options: habit },
    ],
  },
  {
    id: 'activity',
    level: 3,
    title: 'Movimento e hidratação',
    subtitle: 'Corpo ativo e hidratado responde melhor aos tratamentos.',
    required: ['physicalActivity', 'waterIntake'],
    questions: [
      { kind: 'yesno', key: 'physicalActivity', label: 'Pratica atividade física' },
      {
        kind: 'counter',
        key: 'activityPerWeek',
        label: 'Quantas vezes por semana?',
        min: 1,
        max: 7,
        unit: 'x',
      },
      {
        kind: 'choice',
        key: 'waterIntake',
        label: 'Quanta água bebe por dia?',
        options: [
          { value: 'low', label: 'Pouca', emoji: '🥤' },
          { value: 'medium', label: '1 a 2 litros', emoji: '💧' },
          { value: 'high', label: 'Mais de 2 litros', emoji: '🌊' },
        ],
      },
    ],
  },
  {
    id: 'skin',
    level: 3,
    title: 'Como você sente a sua pele?',
    subtitle: 'Não precisa ser técnica: a sua percepção já ajuda.',
    required: ['skinType'],
    questions: [
      {
        kind: 'choice',
        key: 'skinType',
        options: [
          { value: 'oily', label: 'Oleosa', emoji: '💧' },
          { value: 'dry', label: 'Seca', emoji: '🏜️' },
          { value: 'combination', label: 'Mista', emoji: '🌓' },
          { value: 'sensitive', label: 'Sensível', emoji: '🌸' },
          { value: 'unknown', label: 'Não sei', emoji: '🤔' },
        ],
      },
      {
        kind: 'toggles',
        items: [
          { key: 'acne', emoji: '🔴', label: 'Acne' },
          {
            key: 'spots',
            emoji: '🟤',
            label: 'Manchas',
            details: { key: 'spotsDetails', placeholder: 'Onde?' },
          },
          { key: 'sunExposure', emoji: '☀️', label: 'Tomei sol forte nos últimos 15 dias' },
          {
            key: 'skinAcids',
            emoji: '🧪',
            label: 'Uso ácidos ou retinoides na pele',
            details: { key: 'skinAcidsDetails', placeholder: 'Quais?' },
          },
        ],
      },
    ],
  },
  {
    id: 'procedures',
    level: 3,
    title: 'Já fez procedimento estético?',
    subtitle: 'O que você já experimentou guia o próximo passo.',
    required: ['previousAesthetic'],
    questions: [
      { kind: 'yesno', key: 'previousAesthetic', label: 'Já fiz procedimento estético' },
      {
        kind: 'multi',
        key: 'previousProcedures',
        label: 'Quais?',
        options: [
          { value: 'botox', label: 'Botox', emoji: '💉' },
          { value: 'filler', label: 'Preenchimento', emoji: '👄' },
          { value: 'laser', label: 'Laser', emoji: '🔦' },
          { value: 'cleaning', label: 'Limpeza de pele', emoji: '🧼' },
          { value: 'microneedling', label: 'Microagulhamento', emoji: '📍' },
          { value: 'peeling', label: 'Peeling', emoji: '✨' },
          { value: 'other', label: 'Outros', emoji: '➕' },
        ],
      },
    ],
  },
  {
    id: 'goals',
    level: 3,
    title: 'O que você busca?',
    subtitle: 'Pode marcar mais de um.',
    required: [],
    questions: [
      {
        kind: 'multi',
        key: 'goals',
        label: 'Objetivos',
        options: [
          { value: 'rejuvenation', label: 'Rejuvenescimento', emoji: '🌟' },
          { value: 'wrinkles', label: 'Rugas e linhas de expressão', emoji: '〰️' },
          { value: 'dark_circles', label: 'Olheiras', emoji: '👀' },
          { value: 'weight_loss', label: 'Emagrecimento', emoji: '⚖️' },
          { value: 'localized_fat', label: 'Gordura localizada', emoji: '🎯' },
          { value: 'cellulite', label: 'Celulite', emoji: '🍊' },
          { value: 'stretch_marks', label: 'Estrias', emoji: '🦓' },
          { value: 'sagging', label: 'Flacidez', emoji: '🪢' },
          { value: 'acne', label: 'Acne', emoji: '🔴' },
          { value: 'spots', label: 'Manchas', emoji: '🟤' },
          { value: 'hair_removal', label: 'Depilação', emoji: '🪒' },
          { value: 'relaxation', label: 'Relaxamento', emoji: '🧘' },
        ],
      },
      {
        kind: 'multi',
        key: 'regions',
        label: 'Regiões',
        options: [
          { value: 'face', label: 'Rosto', emoji: '🙂' },
          { value: 'abdomen', label: 'Abdômen', emoji: '⭕' },
          { value: 'legs', label: 'Pernas', emoji: '🦵' },
          { value: 'arms', label: 'Braços', emoji: '💪' },
          { value: 'back', label: 'Costas', emoji: '🔙' },
          { value: 'groin', label: 'Virilha', emoji: '🩲' },
          { value: 'full_body', label: 'Corpo todo', emoji: '🧍' },
        ],
      },
    ],
  },
]

export const levelNames: Record<Level, string> = {
  1: 'Ficha básica',
  2: 'Ficha de saúde',
  3: 'Ficha completa',
}

/** Steps a space may turn off. Photo, contact, basics, allergies, pregnancy and conditions stay. */
export const optionalSteps = [
  'health',
  'medications',
  'body',
  'habits',
  'activity',
  'skin',
  'procedures',
  'goals',
]

/** Validity choices a space has, in months (0 = never ask again). */
export const validityChoices = [3, 6, 12, 0]
export const daysForMonths = (months: number) => Math.round(months * 30.42)

/** What a space changes in the standard record. */
export type SpaceRules = {
  hidden?: string[]
  validityMonths?: number | null
  /** The space asks for a CPF or an identity document (complete records and waxing). */
  identityRequired?: boolean
  /** The team asked for a new answer at this moment. */
  requestedAt?: string | null
}

/** Days a record stays valid when no space says otherwise; basic records do not expire. */
export const validityDays: Record<Level, number | null> = { 1: null, 2: 365, 3: 365 }

const answered = (value: AnswerValue | undefined) =>
  value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0)

/** Hidden conditional questions (details, counters) shown only when they make sense. */
export function questionVisible(question: Question, answers: Answers) {
  if (question.kind === 'counter') return answers.physicalActivity === 'yes'
  if (question.kind === 'multi' && question.key === 'previousProcedures')
    return answers.previousAesthetic === 'yes'
  return true
}

/** Basic records (hair, nails, brows, lashes) never ask for identification. */
export const needsIdentity = (level: Level) => level >= 3

export function stepsFor(
  level: Level,
  answers: Answers,
  hidden: string[] = [],
  identity = needsIdentity(level),
) {
  return steps.filter(
    (step) =>
      step.level <= level &&
      (step.id !== 'cpf' || identity) &&
      !(hidden.includes(step.id) && optionalSteps.includes(step.id)) &&
      (!step.when || step.when(answers)),
  )
}

export function stepComplete(step: Step, answers: Answers, photo?: string) {
  return step.required.every((key) =>
    key === 'photo'
      ? Boolean(photo)
      : key === 'cpf'
        ? hasIdentity(answers)
        : answered(answers[key]),
  )
}

/** A valid CPF, or (no CPF, e.g. foreigners) a document photo sent to the account. */
export const hasIdentity = (answers: Answers) =>
  isValidCpf(String(answers.cpf ?? '')) || answers.identityDocument === 'sent'

/** Youngest age that can have a record of their own. */
export const MIN_AGE = 12

/** Latest birth date accepted today, as YYYY-MM-DD. */
export function latestBirthDate(now = new Date()) {
  const date = new Date(Date.UTC(now.getFullYear() - MIN_AGE, now.getMonth(), now.getDate()))
  return date.toISOString().slice(0, 10)
}

export function birthDateProblem(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01')
    return 'Escolha a data de nascimento.'
  if (value > latestBirthDate()) return `É preciso ter pelo menos ${MIN_AGE} anos.`
  return ''
}

/**
 * Brazilian mobile as (11) 99999-9999 while typing. A number starting with "+" is from another
 * country and keeps only its digits.
 */
export function formatPhoneInput(value: string) {
  const international = value.trim().startsWith('+')
  let digits = value.replace(/\D/g, '')
  if (international && !digits.startsWith('55')) return `+${digits.slice(0, 15)}`
  if (international && digits.length <= 2) return `+${digits}`
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2)
  digits = digits.slice(0, 11)
  if (digits.length <= 2) return digits
  const rest = digits.slice(2)
  const area = `(${digits.slice(0, 2)}) `
  return rest.length <= 5 ? area + rest : `${area}${rest.slice(0, 5)}-${rest.slice(5)}`
}

export function phoneProblem(value: string) {
  const text = formatPhoneInput(value)
  const digits = text.replace(/\D/g, '')
  if (text.startsWith('+'))
    return digits.length >= 8 ? '' : 'Confira o celular com o código do país.'
  // DDD from 11 to 99 (no zeros) and a mobile number, which starts with 9.
  if (!/^[1-9][1-9]9\d{8}$/.test(digits) || /^(\d)\1{8}$/.test(digits.slice(2)))
    return 'Informe um celular válido com DDD, como (11) 91234-5678.'
  return ''
}

export const isValidEmail = (value: string) =>
  /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(value) &&
  !value.includes('..')

/** Name and mobile are required; e-mail is optional. */
export function contactProblem(contact: { name: string; phone: string; email: string }) {
  if (contact.name.trim().length < 2) return 'Informe seu nome.'
  const phone = phoneProblem(contact.phone)
  if (phone) return phone
  if (contact.email.trim() && !isValidEmail(contact.email.trim()))
    return 'Confira o e-mail ou deixe em branco.'
  return ''
}

/** Check digits of a Brazilian CPF; punctuation is ignored. */
export function isValidCpf(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) return false
  const check = (size: number) => {
    let sum = 0
    for (let index = 0; index < size; index++) sum += Number(digits[index]) * (size + 1 - index)
    const rest = sum % 11
    return rest < 2 ? 0 : 11 - rest
  }
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10])
}

/** 000.000.000-00 while typing. */
export function formatCpf(value: string) {
  return value
    .replace(/\D/g, '')
    .slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}

/** Steps still unanswered for a level: what to ask when an existing record is reused. */
export function missingSteps(
  level: Level,
  answers: Answers,
  photo?: string,
  hidden?: string[],
  identity?: boolean,
) {
  return stepsFor(level, answers, hidden, identity).filter(
    (step) => !stepComplete(step, answers, photo),
  )
}

export function expiresAt(
  record: Pick<AnamnesisRecord, 'level' | 'answeredAt'>,
  rules?: SpaceRules,
) {
  const months = rules?.validityMonths
  const days =
    months === undefined || months === null
      ? validityDays[record.level]
      : months > 0
        ? daysForMonths(months)
        : null
  return days ? new Date(Date.parse(record.answeredAt) + days * 86_400_000) : null
}

export type RecordState = 'missing' | 'incomplete' | 'expired' | 'ok'

/** Whether a record serves a space that needs `level`. */
export function recordState(
  record: AnamnesisRecord | null,
  level: Level,
  rules?: SpaceRules,
  now = Date.now(),
): RecordState {
  if (!record) return 'missing'
  if (
    record.level < level ||
    // Identification only blocks where the space asks for it.
    missingSteps(
      level,
      record.answers,
      record.photo,
      rules?.hidden,
      rules?.identityRequired === true,
    ).length > 0
  )
    return 'incomplete'
  if (rules?.requestedAt && Date.parse(record.answeredAt) < Date.parse(rules.requestedAt))
    return 'expired'
  const expiry = expiresAt(record, rules)
  return expiry && expiry.getTime() < now ? 'expired' : 'ok'
}

/**
 * Records saved before version 2 (flat sex/birthDate/allergies/healthNotes). A version 2 record may
 * come without a photo (the team filled it): the photo is then the only step left to ask.
 */
export function normalizeRecord(raw: unknown, photo: string | null): AnamnesisRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  if (value.version === 2 && value.answers && typeof value.answers === 'object')
    return {
      version: 2,
      level: ([1, 2, 3].includes(Number(value.level)) ? Number(value.level) : 1) as Level,
      answeredAt: String(value.answeredAt ?? new Date(0).toISOString()),
      answers: value.answers as Answers,
      photo: photo ?? '',
    }
  if (!photo) return null
  const allergies = String(value.allergies ?? '').trim()
  return {
    version: 2,
    level: 1,
    answeredAt: String(value.answeredAt ?? new Date(0).toISOString()),
    answers: {
      ...(value.sex ? { sex: String(value.sex) } : {}),
      ...(value.birthDate ? { birthDate: String(value.birthDate) } : {}),
      allergies: allergies ? 'yes' : 'no',
      ...(allergies ? { allergiesDetails: allergies } : {}),
      cosmeticAllergy: 'unknown',
      ...(value.healthNotes ? { notes: String(value.healthNotes) } : {}),
    },
    photo,
  }
}

/** Minutes to fill the given steps, for the intro screen. */
export const minutesFor = (count: number) => Math.max(1, Math.round(count * 0.4))

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/**
 * Level a space asks for, from its services ("category name" texts). The API holds the
 * authoritative copy (`luminix.clinic_anamnesis_level`); this one previews it before linking.
 */
export function levelFromServices(texts: string[]): Level {
  let level: Level = 1
  for (const text of texts.map(fold)) {
    if (
      /(estetic|facial|corporal|massag|massot|quiropr|harmoniz|biomed|peeling|laser|drenag|limpeza de pele|microagulh)/.test(
        text,
      )
    )
      return 3
    if (
      /(unha|manicure|pedicure|nail|sobrancel|cilio|depil|tatu|tattoo|piercing|micropig|lash|cera)/.test(
        text,
      )
    )
      level = 2
  }
  return level
}

// ---------------------------------------------------------------------------------------------
// Alerts and goals: what the team must see before touching the client. Support copy only; the
// professional's own assessment (and a medical release when in doubt) always prevails.

export type AlertTone = 'stop' | 'care'
export type AnamnesisAlert = { key: string; tone: AlertTone; label: string; hint: string }

type AlertRule = {
  key: string
  tone: AlertTone
  label: string
  hint: string
  /** Answer key with free text that completes the label ("Alergia: dipirona"). */
  details?: string
  on: (answers: Answers) => boolean
}

const isYes = (key: string) => (answers: Answers) => answers[key] === 'yes'
const isOn = (key: string) => (answers: Answers) => answers[key] === true

const alertRules: AlertRule[] = [
  {
    key: 'pregnant',
    tone: 'stop',
    label: 'Gestante',
    hint: 'Sem aparelhos, ácidos, laser ou drenagem sem liberação médica.',
    on: (answers) => answers.pregnant === 'yes',
  },
  {
    key: 'pregnantSuspect',
    tone: 'stop',
    label: 'Suspeita de gestação',
    hint: 'Trate como gestante até confirmar.',
    on: (answers) => answers.pregnant === 'suspect',
  },
  {
    key: 'pacemaker',
    tone: 'stop',
    label: 'Marcapasso',
    hint: 'Nada de correntes, radiofrequência ou eletroestimulação.',
    on: isOn('pacemaker'),
  },
  {
    key: 'roacutan',
    tone: 'stop',
    label: 'Isotretinoína (Roacutan)',
    hint: 'Evite peeling, laser, cera e microagulhamento até 6 meses após o fim.',
    on: isOn('roacutan'),
  },
  {
    key: 'anticoagulants',
    tone: 'stop',
    label: 'Anticoagulante',
    hint: 'Risco de sangramento e hematoma: cuidado com agulhas, cutícula e tatuagem.',
    on: isOn('anticoagulants'),
  },
  {
    key: 'bleedingDisorder',
    tone: 'stop',
    label: 'Sangra com facilidade',
    hint: 'Evite cortes e perfurações sem liberação médica.',
    on: isOn('bleedingDisorder'),
  },
  {
    key: 'cancerHistory',
    tone: 'stop',
    label: 'Histórico de câncer',
    hint: 'Peça liberação médica antes de aparelhos e drenagem.',
    details: 'cancerHistoryDetails',
    on: isOn('cancerHistory'),
  },
  {
    key: 'epilepsy',
    tone: 'stop',
    label: 'Epilepsia',
    hint: 'Evite luz pulsada e estímulos luminosos fortes.',
    on: isOn('epilepsy'),
  },
  {
    key: 'allergies',
    tone: 'care',
    label: 'Alergia',
    hint: 'Confira produtos e materiais antes de começar.',
    details: 'allergiesDetails',
    on: isYes('allergies'),
  },
  {
    key: 'cosmeticAllergy',
    tone: 'care',
    label: 'Alergia a cosméticos',
    hint: 'Faça teste de toque antes de produtos novos.',
    on: isYes('cosmeticAllergy'),
  },
  {
    key: 'aestheticReaction',
    tone: 'care',
    label: 'Já reagiu a procedimento',
    hint: 'Pergunte o que aconteceu antes de repetir algo parecido.',
    details: 'aestheticReactionDetails',
    on: isYes('aestheticReaction'),
  },
  {
    key: 'breastfeeding',
    tone: 'care',
    label: 'Amamentando',
    hint: 'Evite ácidos e ativos que passam para o leite.',
    on: isOn('breastfeeding'),
  },
  {
    key: 'diabetes',
    tone: 'care',
    label: 'Diabetes',
    hint: 'Cicatrização mais lenta: cuidado com cortes e cutícula.',
    on: isOn('diabetes'),
  },
  {
    key: 'hypertension',
    tone: 'care',
    label: 'Pressão alta',
    hint: 'Evite calor intenso e procedimentos longos sem pausa.',
    on: isOn('hypertension'),
  },
  {
    key: 'hypotension',
    tone: 'care',
    label: 'Pressão baixa',
    hint: 'Ao terminar, levante devagar da maca.',
    on: isOn('hypotension'),
  },
  {
    key: 'keloid',
    tone: 'care',
    label: 'Tende a queloide',
    hint: 'Cuidado com perfurações, tatuagem e procedimentos que cortam a pele.',
    on: isOn('keloid'),
  },
  {
    key: 'herpes',
    tone: 'care',
    label: 'Herpes',
    hint: 'Pode reativar com procedimentos nos lábios ou no rosto.',
    on: isOn('herpes'),
  },
  {
    key: 'metalImplants',
    tone: 'care',
    label: 'Implante metálico',
    hint: 'Não use corrente elétrica sobre a região.',
    details: 'metalImplantsDetails',
    on: isOn('metalImplants'),
  },
  {
    key: 'circulatory',
    tone: 'care',
    label: 'Trombose ou varizes',
    hint: 'Pouca pressão nas pernas; drenagem só com liberação.',
    on: isOn('circulatory'),
  },
  {
    key: 'corticosteroids',
    tone: 'care',
    label: 'Corticoide',
    hint: 'Pele mais fina e sensível.',
    on: isOn('corticosteroids'),
  },
  {
    key: 'skinDisease',
    tone: 'care',
    label: 'Doença de pele',
    hint: 'Não trate sobre lesões ativas.',
    details: 'skinDiseaseDetails',
    on: isOn('skinDisease'),
  },
  {
    key: 'hormonal',
    tone: 'care',
    label: 'Alteração hormonal',
    hint: 'Tireoide, SOP e afins: cicatrização e manchas respondem diferente.',
    on: isOn('hormonal'),
  },
  {
    key: 'birthControl',
    tone: 'care',
    label: 'Anticoncepcional',
    hint: 'Mais propensa a manchas: reforce o protetor solar.',
    on: isOn('birthControl'),
  },
  {
    key: 'spots',
    tone: 'care',
    label: 'Manchas',
    hint: 'Evite calor, laser e ácidos sem avaliação; reforce o protetor solar.',
    details: 'spotsDetails',
    on: isOn('spots'),
  },
  {
    key: 'acne',
    tone: 'care',
    label: 'Acne',
    hint: 'Não esfolie nem extraia lesões inflamadas sem avaliar.',
    on: isOn('acne'),
  },
  {
    key: 'sunExposure',
    tone: 'care',
    label: 'Sol recente',
    hint: 'Adie laser, luz pulsada e ácidos.',
    on: isOn('sunExposure'),
  },
  {
    key: 'skinAcids',
    tone: 'care',
    label: 'Usa ácidos na pele',
    hint: 'Pele sensibilizada: evite esfoliação e cera na região.',
    details: 'skinAcidsDetails',
    on: isOn('skinAcids'),
  },
  {
    key: 'medicalTreatment',
    tone: 'care',
    label: 'Em tratamento médico',
    hint: 'Confirme se o tratamento combina com o procedimento.',
    details: 'medicalTreatmentDetails',
    on: isYes('medicalTreatment'),
  },
  {
    key: 'diagnosedDisease',
    tone: 'care',
    label: 'Doença diagnosticada',
    hint: 'Leia a resposta antes de começar.',
    details: 'diagnosedDiseaseDetails',
    on: isYes('diagnosedDisease'),
  },
  {
    key: 'continuousMedications',
    tone: 'care',
    label: 'Remédio contínuo',
    hint: 'Alguns remédios mudam cicatrização e sensibilidade.',
    details: 'continuousMedicationsDetails',
    on: isYes('continuousMedications'),
  },
  {
    key: 'physicalLimitation',
    tone: 'care',
    label: 'Limitação física',
    hint: 'Ajuste a posição e a maca.',
    details: 'physicalLimitationDetails',
    on: isYes('physicalLimitation'),
  },
]

/** Alerts from a record, the strongest first ("stop" = needs release or avoids procedures). */
export function anamnesisAlerts(answers: Answers): AnamnesisAlert[] {
  return alertRules
    .filter((rule) => rule.on(answers))
    .map(({ key, tone, label, hint, details }) => {
      const extra = details ? String(answers[details] ?? '').trim() : ''
      return { key, tone, label: extra ? `${label}: ${extra}` : label, hint }
    })
    .sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'stop' ? -1 : 1))
}

function optionLabels(stepId: string, key: string, values: AnswerValue | undefined) {
  if (!Array.isArray(values) || !values.length) return []
  const question = steps
    .find((step) => step.id === stepId)
    ?.questions.find((item) => item.kind === 'multi' && item.key === key)
  if (!question || question.kind !== 'multi') return []
  return question.options
    .filter((option) => values.includes(option.value))
    .map((option) => option.label)
}

/** What the client wants and where, for the top of the record and the appointment. */
export function anamnesisGoals(answers: Answers) {
  return {
    goals: optionLabels('goals', 'goals', answers.goals),
    regions: optionLabels('goals', 'regions', answers.regions),
  }
}

/** Question a space adds to its ficha (configured in the admin, ADR-030 revisão 2026-11-29). */
export type ExtraQuestion = { id: string; label: string; kind: 'yesno' | 'text'; required: boolean }

/** The space's own questions as one more step, after the level steps. */
export function extraStep(extra: ExtraQuestion[], level: Level): Step | null {
  if (!extra.length) return null
  return {
    id: 'space-extra',
    level,
    title: 'Perguntas do espaço',
    subtitle: 'Algumas informações que este espaço pede a mais.',
    required: extra.filter((item) => item.required).map((item) => item.id),
    questions: extra.map((item) =>
      item.kind === 'yesno'
        ? { kind: 'yesno' as const, key: item.id, label: item.label }
        : { kind: 'text' as const, key: item.id, label: item.label, placeholder: 'Sua resposta' },
    ),
  }
}

/** "Como você descobriu o espaço?": the answer stays with that space, never in the record. */
export const discoverySources = [
  { value: 'instagram', label: 'Instagram', emoji: '📸' },
  { value: 'google', label: 'Google', emoji: '🔎' },
  { value: 'facebook', label: 'Facebook', emoji: '👍' },
  { value: 'tiktok', label: 'TikTok', emoji: '🎵' },
  { value: 'whatsapp', label: 'WhatsApp', emoji: '💬' },
  { value: 'friend', label: 'Indicação', emoji: '🤝' },
  { value: 'street', label: 'Passei em frente', emoji: '🚶' },
  { value: 'other', label: 'Outro', emoji: '➕' },
]

export function discoveryStep(spaceName: string): Step {
  return {
    id: 'discovery',
    level: 1,
    title: `Como você descobriu ${spaceName}?`,
    subtitle: 'Só o espaço vê essa resposta.',
    required: ['discovery'],
    questions: [{ kind: 'choice', key: 'discovery', options: discoverySources }],
  }
}

/**
 * Every screen of a record, in order: standard steps, then "como descobriu", then the space's own
 * questions. App, site and the admin preview build their screens from this.
 */
export function flowSteps(input: {
  level: Level
  answers: Answers
  hidden?: string[]
  discovery?: string | null
  extra?: ExtraQuestion[]
  identity?: boolean
}) {
  const own = extraStep(input.extra ?? [], input.level)
  return [
    ...stepsFor(input.level, input.answers, input.hidden, input.identity),
    ...(input.discovery ? [discoveryStep(input.discovery)] : []),
    ...(own ? [own] : []),
  ]
}

const yesNoText = { no: 'Não', yes: 'Sim' }

/** Readable answers grouped by step, for the "ver ficha" screens. */
export function recordSummary(answers: Answers, level: Level, extra: ExtraQuestion[] = []) {
  const groups: {
    id: string
    title: string
    emoji: string
    items: { label: string; value: string }[]
  }[] = []
  for (const step of flowSteps({ level, answers, extra, identity: true })) {
    const items: { label: string; value: string }[] = []
    const detail = (key?: string) => {
      const text = key ? String(answers[key] ?? '').trim() : ''
      return text ? `: ${text}` : ''
    }
    for (const question of step.questions) {
      if (!questionVisible(question, answers)) continue
      if (question.kind === 'photo' || question.kind === 'contact') continue
      if (question.kind === 'toggles') {
        const on = question.items.filter((item) => answers[item.key] === true)
        for (const item of on)
          items.push({ label: item.label, value: `Sim${detail(item.details?.key)}` })
        continue
      }
      if (question.kind === 'cpf' && !answers.cpf && answers.identityDocument === 'sent') {
        items.push({ label: 'Documento de identidade', value: 'Enviado' })
        continue
      }
      const raw = answers[question.key]
      if (!answered(raw)) continue
      const label = ('label' in question && question.label) || step.title
      let value = String(raw)
      if (question.kind === 'yesno')
        value =
          (question.answers?.[raw as 'no' | 'yes']?.label ??
            yesNoText[raw as 'no' | 'yes'] ??
            value) + detail(question.details?.key)
      else if (question.kind === 'choice')
        value = question.options.find((option) => option.value === raw)?.label ?? value
      else if (question.kind === 'multi')
        value = question.options
          .filter((option) => (raw as string[]).includes(option.value))
          .map((option) => option.label)
          .join(', ')
      else if (question.kind === 'date') value = value.split('-').reverse().join('/')
      else if (question.kind === 'cpf') value = formatCpf(value)
      else if (question.kind === 'counter') value = `${value}${question.unit}`
      items.push({ label, value })
    }
    if (items.length)
      groups.push({ id: step.id, title: step.title, emoji: stepEmoji[step.id] ?? '📝', items })
  }
  return groups
}

/** A friendly emoji per step (site and app show it above the question). */
export const stepEmoji: Record<string, string> = {
  photo: '📸',
  contact: '📱',
  cpf: '🪪',
  discovery: '🔎',
  about: '🙋‍♀️',
  allergies: '🌸',
  health: '🩺',
  medications: '💊',
  moment: '🤰',
  attention: '⚠️',
  body: '🧘‍♀️',
  habits: '☕',
  activity: '🏃‍♀️',
  skin: '✨',
  procedures: '💉',
  goals: '🎯',
  'space-extra': '📝',
}

/** What the admin sends to the preview frames of the app and the site (postMessage). */
export type AnamnesisPreview = {
  type: 'luminix:anamnesis-preview'
  level: Level
  hidden: string[]
  extra: ExtraQuestion[]
  spaceName: string
  theme: string
  askDiscovery: boolean
  /** Step id, "intro" or "consent". */
  step: string
}
export const previewReady = 'luminix:anamnesis-preview-ready'

/** Screens of a preview, in order, for the admin's step list. */
export function previewScreens(input: Omit<AnamnesisPreview, 'type' | 'step' | 'theme'>) {
  const list = flowSteps({
    level: input.level,
    answers: { sex: 'female' },
    hidden: input.hidden,
    discovery: input.askDiscovery ? input.spaceName : null,
    extra: input.extra,
  }).map((step) => ({ id: step.id, title: step.title, emoji: stepEmoji[step.id] ?? '📝' }))
  return [
    { id: 'intro', title: 'Abertura', emoji: '📋' },
    ...list,
    { id: 'consent', title: 'Aceite', emoji: '🤝' },
  ]
}
