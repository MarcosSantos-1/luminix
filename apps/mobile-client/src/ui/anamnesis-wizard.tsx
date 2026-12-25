import FontAwesome5 from '@expo/vector-icons/FontAwesome5'
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
import { useEffect, useRef, useState } from 'react'
import {
  Animated,
  BackHandler,
  Easing,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import logoWord from '../../assets/brand/logo-word-pink.png'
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
import type { SpaceSummary } from '../api'
import { deepFill, colors, fonts, paletteFor, radius, type Palette } from '../theme'
import { BirthDateField } from './birth-date-field'
import { ContactFields, contactProblem, type Contact } from './contact-fields'
import { Button, ErrorText, Icon, Press, SpaceLogo, type } from './index'

export type WizardMode = 'new' | 'upgrade' | 'renew' | 'edit'

/** Square 360px JPEG: enough for the record, small enough for the API (≤ 400 kB). */
async function portrait(uri: string, width: number, height: number) {
  const side = Math.min(width, height)
  const result = await manipulateAsync(
    uri,
    [
      {
        crop: {
          originX: (width - side) / 2,
          originY: (height - side) / 2,
          width: side,
          height: side,
        },
      },
      { resize: { width: 360, height: 360 } },
    ],
    { compress: 0.8, format: SaveFormat.JPEG, base64: true },
  )
  return `data:image/jpeg;base64,${result.base64}`
}

/** Whole image of an identity document, readable but small enough for the API. */
async function documentImage(uri: string, width: number, height: number) {
  const scale = Math.min(1, 1200 / Math.max(width, height))
  const result = await manipulateAsync(
    uri,
    [{ resize: { width: Math.round(width * scale), height: Math.round(height * scale) } }],
    { compress: 0.7, format: SaveFormat.JPEG, base64: true },
  )
  return `data:image/jpeg;base64,${result.base64}`
}

/** CPF or, for who has none (foreigners), a photo of a document. */
function IdentityField({
  answers,
  set,
  image,
  onImage,
  palette,
}: {
  answers: Answers
  set: (key: string, value: AnswerValue | undefined) => void
  image: string
  onImage: (image: string) => void
  palette: Palette
}) {
  const sent = answers.identityDocument === 'sent'
  const [byDocument, setByDocument] = useState(sent)
  const [failure, setFailure] = useState('')
  const digits = String(answers.cpf ?? '')

  async function pick() {
    setFailure('')
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      })
      const asset = result.canceled ? null : result.assets[0]
      if (!asset) return
      onImage(await documentImage(asset.uri, asset.width, asset.height))
      set('identityDocument', 'sent')
    } catch {
      setFailure('Não foi possível usar essa imagem. Tente outra.')
    }
  }

  return (
    <View style={styles.field}>
      {byDocument ? (
        <>
          <Text style={styles.label}>Foto de um documento (passaporte, RNM, RG ou CNH)</Text>
          {image ? (
            <Image
              source={{ uri: image }}
              resizeMode="contain"
              style={{ width: '100%', height: 200 }}
            />
          ) : null}
          <Press onPress={() => void pick()} style={[styles.chip, { ...deepFill(palette) }]}>
            <Icon name="image" size={17} color="#fff" />
            <Text style={[styles.chipText, { color: '#fff' }]}>
              {sent ? 'Trocar documento' : 'Enviar documento'}
            </Text>
          </Press>
          {sent && !image ? <Text style={type.small}>Documento já enviado.</Text> : null}
          {failure ? <Text style={[type.small, { color: '#c0392b' }]}>{failure}</Text> : null}
        </>
      ) : (
        <>
          <Text style={styles.label}>CPF</Text>
          <TextInput
            value={formatCpf(digits)}
            onChangeText={(text) => set('cpf', text.replace(/\D/g, '').slice(0, 11) || undefined)}
            placeholder="000.000.000-00"
            placeholderTextColor="#a2a2ae"
            keyboardType="number-pad"
            maxLength={14}
            style={styles.input}
          />
          {digits.length === 11 && !isValidCpf(digits) ? (
            <Text style={[type.small, { color: '#c0392b' }]}>
              Esse CPF não é válido. Confira os números.
            </Text>
          ) : null}
        </>
      )}
      <Press
        onPress={() => {
          set(byDocument ? 'identityDocument' : 'cpf', undefined)
          if (byDocument) onImage('')
          setByDocument(!byDocument)
        }}
      >
        <Text style={[type.strong, { textDecorationLine: 'underline' }]}>
          {byDocument ? 'Usar o CPF' : 'Não tenho CPF: enviar um documento'}
        </Text>
      </Press>
    </View>
  )
}

const brands: Record<string, { name: string; color: string }> = {
  instagram: { name: 'instagram', color: '#e1306c' },
  google: { name: 'google', color: '#4285f4' },
  facebook: { name: 'facebook', color: '#1877f2' },
  tiktok: { name: 'tiktok', color: '#111111' },
  whatsapp: { name: 'whatsapp', color: '#1faf54' },
}

/** Answer card: picture, label and a radio (one answer) or checkbox (many). */
function Option({
  label,
  emoji,
  brand,
  active,
  onPress,
  palette,
  many = false,
}: {
  label: string
  emoji?: string
  brand?: string
  active: boolean
  onPress: () => void
  palette: Palette
  many?: boolean
}) {
  const logo = brand ? brands[brand] : undefined
  return (
    <Press
      onPress={onPress}
      selected={active}
      label={label}
      style={[
        styles.option,
        active && { borderColor: palette.deep, borderWidth: 2, backgroundColor: palette.light },
      ]}
    >
      {logo ? (
        <FontAwesome5 name={logo.name} brand size={19} color={logo.color} />
      ) : emoji ? (
        <Text
          style={[styles.emoji, (emoji === '♀️' || emoji === '♂️') && { color: palette.accent }]}
        >
          {emoji}
        </Text>
      ) : null}
      <Text style={styles.optionText}>{label}</Text>
      <View
        style={[
          styles.mark,
          many && { borderRadius: 6 },
          active && { backgroundColor: palette.accent, borderColor: palette.accent },
        ]}
      >
        {active && <Icon name="check" size={12} color="#fff" />}
      </View>
    </Press>
  )
}

/** Four or more answers sit in a 2×2 grid (an odd last one takes the whole row). */
function Options({ count, children }: { count: number; children: React.ReactNode[] }) {
  const grid = count >= 4
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {children.map((child, index) => (
        <View
          key={index}
          style={
            grid && !(count % 2 === 1 && index === count - 1)
              ? // Basis below half leaves room for the gap on any screen width.
                { flexBasis: '45%', flexGrow: 1 }
              : { width: '100%' }
          }
        >
          {child}
        </View>
      ))}
    </View>
  )
}

function Reveal({
  value,
  placeholder,
  onChange,
  palette,
}: {
  value: string
  placeholder: string
  onChange: (text: string) => void
  palette: Palette
}) {
  const appear = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 220, useNativeDriver: true }).start()
  }, [appear])
  return (
    <Animated.View
      style={{
        opacity: appear,
        transform: [
          { translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
        ],
      }}
    >
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#a2a2ae"
        maxLength={300}
        style={[styles.input, { borderColor: palette.accent }]}
      />
    </Animated.View>
  )
}

function QuestionField({
  question,
  answers,
  set,
  palette,
}: {
  question: Question
  answers: Answers
  set: (key: string, value: AnswerValue | undefined) => void
  palette: Palette
}) {
  if (!questionVisible(question, answers)) return null
  const label =
    'label' in question && question.label ? (
      <Text style={styles.label}>{question.label}</Text>
    ) : null
  switch (question.kind) {
    case 'choice':
      return (
        <View style={styles.field}>
          {label}
          <Options count={question.options.length}>
            {question.options.map((option) => (
              <Option
                key={option.value}
                label={option.label}
                emoji={option.emoji}
                brand={question.key === 'discovery' ? option.value : undefined}
                active={answers[question.key] === option.value}
                onPress={() => set(question.key, option.value)}
                palette={palette}
              />
            ))}
          </Options>
        </View>
      )
    case 'yesno':
      return (
        <View style={styles.field}>
          {label}
          <Options count={2}>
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
                  onPress={() => set(question.key, value)}
                  palette={palette}
                />
              )
            })}
          </Options>
          {question.details && answers[question.key] === 'yes' && (
            <Reveal
              value={String(answers[question.details.key] ?? '')}
              placeholder={question.details.placeholder}
              onChange={(text) => set(question.details!.key, text)}
              palette={palette}
            />
          )}
        </View>
      )
    case 'multi': {
      const selected = (answers[question.key] as string[] | undefined) ?? []
      return (
        <View style={styles.field}>
          {label}
          <Options count={question.options.length}>
            {question.options.map((option) => {
              const on = selected.includes(option.value)
              return (
                <Option
                  key={option.value}
                  many
                  label={option.label}
                  emoji={option.emoji}
                  active={on}
                  onPress={() =>
                    set(
                      question.key,
                      on
                        ? selected.filter((item) => item !== option.value)
                        : [...selected, option.value],
                    )
                  }
                  palette={palette}
                />
              )
            })}
          </Options>
        </View>
      )
    }
    case 'toggles':
      return (
        <View style={styles.field}>
          {label}
          {question.items.map((item) => {
            const on = answers[item.key] === true
            return (
              <View key={item.key} style={{ gap: 8 }}>
                <Press
                  onPress={() => set(item.key, !on)}
                  selected={on}
                  label={item.label}
                  style={[styles.toggle, on && { borderColor: palette.deep, borderWidth: 2 }]}
                >
                  {item.emoji ? <Text style={styles.emoji}>{item.emoji}</Text> : null}
                  <Text style={[type.strong, { flex: 1 }]}>{item.label}</Text>
                  <View style={[styles.switch, on && { ...deepFill(palette) }]}>
                    <View style={[styles.knob, on && { transform: [{ translateX: 18 }] }]} />
                  </View>
                </Press>
                {item.details && on && (
                  <Reveal
                    value={String(answers[item.details.key] ?? '')}
                    placeholder={item.details.placeholder}
                    onChange={(text) => set(item.details!.key, text)}
                    palette={palette}
                  />
                )}
              </View>
            )
          })}
          <Text style={[type.small, { color: palette.muted }]}>
            Nada se aplica? É só continuar.
          </Text>
        </View>
      )
    case 'date':
      return (
        <View style={styles.field}>
          {label}
          <BirthDateField
            value={String(answers[question.key] ?? '')}
            onChange={(value) => set(question.key, value)}
            palette={palette}
          />
        </View>
      )
    case 'text':
      return (
        <View style={styles.field}>
          {label}
          <TextInput
            value={String(answers[question.key] ?? '')}
            onChangeText={(text) => set(question.key, text.slice(0, 500) || undefined)}
            placeholder={question.placeholder}
            placeholderTextColor="#a2a2ae"
            multiline
            maxLength={500}
            style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
          />
        </View>
      )
    case 'counter': {
      const value = Number(answers[question.key] ?? 3)
      return (
        <View style={styles.field}>
          {label}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            <Press
              onPress={() => set(question.key, Math.max(question.min, value - 1))}
              label="Menos"
              style={styles.round}
            >
              <Icon name="minus" size={20} color={colors.ink} />
            </Press>
            <Text
              style={{ fontFamily: fonts.display, fontSize: 30, minWidth: 56, textAlign: 'center' }}
            >
              {value}
              {question.unit}
            </Text>
            <Press
              onPress={() => set(question.key, Math.min(question.max, value + 1))}
              label="Mais"
              style={styles.round}
            >
              <Icon name="plus" size={20} color={colors.ink} />
            </Press>
          </View>
        </View>
      )
    }
    default:
      return null
  }
}

/** Slides the step in from the side it was reached from. */
function Stage({ direction, children }: { direction: 1 | -1; children: React.ReactNode }) {
  const enter = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [enter])
  return (
    <Animated.View
      style={{
        gap: 18,
        opacity: enter,
        transform: [
          {
            translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [28 * direction, 0] }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  )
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
  onClose,
  extra = [],
  hidden = [],
  discovery = null,
  identity,
  account,
  onContact,
  preview,
  locked = {},
}: {
  /** Already on record: not asked again, and only the space can change it. */
  locked?: { sex?: string; birthDate?: string; cpf?: boolean }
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
  mode: WizardMode
  level: Level
  initial: AnamnesisRecord | null
  space: SpaceSummary | null
  saving: boolean
  error: string
  onSave: (record: WizardResult) => void
  onClose?: () => void
}) {
  const insets = useSafeAreaInsets()
  const palette = paletteFor(space?.theme)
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
  // Long steps: tell the person there is more below the fold (it used to look hidden).
  const [box, setBox] = useState({ view: 0, content: 0, offset: 0 })
  const more = box.content - box.view - box.offset > 24
  const progress = useRef(new Animated.Value(0)).current
  const page = useRef<ScrollView>(null)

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

  useEffect(() => {
    Animated.timing(progress, {
      toValue: index < 0 ? 0 : Math.min(index + 1, total + 1) / (total + 1),
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start()
  }, [index, total, progress])

  // Each step starts at the top, not where the previous one was left.
  useEffect(() => {
    page.current?.scrollTo({ y: 0, animated: false })
  }, [index])
  // Android's back button goes one step back instead of leaving the record.
  useEffect(() => {
    if (Platform.OS !== 'android' || index < 0) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setDirection(-1)
      setProblem('')
      setIndex(index - 1)
      return true
    })
    return () => listener.remove()
  }, [index])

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
  async function pick(source: 'camera' | 'library') {
    setProblem('')
    try {
      const permission =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!permission.granted && Platform.OS !== 'web')
        return setProblem('Permita o acesso nas configurações do celular para enviar a foto.')
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
        cameraType: ImagePicker.CameraType.front,
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options)
      const asset = result.canceled ? null : result.assets[0]
      if (asset) setPhoto(await portrait(asset.uri, asset.width, asset.height))
    } catch {
      setProblem('Não foi possível usar essa imagem. Tente outra.')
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
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <View
        style={{
          paddingTop: insets.top + 12,
          paddingHorizontal: 22,
          paddingBottom: 10,
          gap: 14,
          backgroundColor: colors.bg,
          zIndex: 2,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 44,
          }}
        >
          {index >= 0 ? (
            <Press onPress={() => go(index - 1)} label="Voltar" style={styles.round}>
              <Icon name="arrow-left" size={19} color={colors.ink} />
            </Press>
          ) : onClose ? (
            <Press onPress={onClose} label="Fechar" style={styles.round}>
              <Icon name="x" size={19} color={colors.ink} />
            </Press>
          ) : (
            <Image
              source={logoWord}
              accessibilityLabel="Luminix"
              resizeMode="contain"
              style={{ width: 128, height: 29, marginLeft: -8 }}
            />
          )}
          {space ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SpaceLogo space={space} size={28} />
              <Text style={type.strong} numberOfLines={1}>
                {space.name}
              </Text>
            </View>
          ) : (
            <Text style={[type.small, { color: palette.muted, fontFamily: fonts.bodySemi }]}>
              {levelNames[level]}
            </Text>
          )}
        </View>
        {index >= 0 && (
          <View
            style={{
              height: 5,
              borderRadius: radius.pill,
              backgroundColor: colors.line,
              overflow: 'hidden',
            }}
          >
            <Animated.View
              style={{
                height: 5,
                ...deepFill(palette),
                width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
              }}
            />
          </View>
        )}
      </View>

      <ScrollView
        ref={page}
        bounces={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={64}
        onLayout={(event) => {
          const view = event.nativeEvent.layout.height
          setBox((current) => ({ ...current, view }))
        }}
        onContentSizeChange={(_, content) => setBox((current) => ({ ...current, content }))}
        onScroll={(event) => {
          const offset = event.nativeEvent.contentOffset.y
          setBox((current) => ({ ...current, offset }))
        }}
        contentContainerStyle={{
          padding: 22,
          paddingTop: 8,
          paddingBottom: 30,
          gap: 18,
          flexGrow: 1,
        }}
      >
        <Stage key={index} direction={direction}>
          {index < 0 && (
            <>
              <View
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: 24,
                  ...deepFill(palette),
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 20,
                }}
              >
                <Text style={{ fontSize: 34 }}>{mode === 'renew' ? '🔄' : '📋'}</Text>
              </View>
              <Text style={[type.kicker, { color: palette.accent }]}>{levelNames[level]}</Text>
              <Text style={type.h1}>{intro.title}</Text>
              <Text style={[type.body, { color: palette.muted }]}>{intro.body}</Text>
              {[
                'Uma pergunta por vez, sem textos longos.',
                space
                  ? `Só ${space.name} verá as respostas.`
                  : 'Só os espaços que você permitir verão as respostas.',
                ...(level > 1 && mode !== 'renew'
                  ? ['De tempos em tempos pedimos para confirmar.']
                  : []),
              ].map((line) => (
                <View key={line} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: palette.accent,
                    }}
                  />
                  <Text style={[type.body, { color: palette.muted, flex: 1 }]}>{line}</Text>
                </View>
              ))}
            </>
          )}
          {step && (
            <>
              <View
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 22,
                  backgroundColor: palette.light,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 32 }}>{stepEmoji[step.id] ?? '📝'}</Text>
              </View>
              <Text style={type.h1}>{step.title}</Text>
              <Text style={[type.body, { color: palette.muted }]}>{step.subtitle}</Text>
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
                      image={documentPhoto}
                      onImage={setDocumentPhoto}
                      palette={palette}
                    />
                  ) : question.kind === 'contact' ? (
                    <ContactFields
                      key="contact"
                      value={contact}
                      onChange={(value) => {
                        setProblem('')
                        setContact(value)
                      }}
                      palette={palette}
                    />
                  ) : question.kind === 'photo' ? (
                    <View
                      key="photo"
                      style={{ alignItems: 'center', gap: 16, paddingVertical: 10 }}
                    >
                      <Press
                        label={photo ? 'Ver foto maior' : 'Sua foto'}
                        disabled={!photo}
                        onPress={() => setViewingPhoto(true)}
                        style={{
                          width: 168,
                          height: 168,
                          borderRadius: 84,
                          overflow: 'hidden',
                          backgroundColor: palette.light,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {photo ? (
                          <Image source={{ uri: photo }} style={{ width: 168, height: 168 }} />
                        ) : (
                          <Icon name="user" size={54} color={palette.accent} />
                        )}
                      </Press>
                      {photo ? (
                        <Text style={{ color: palette.muted, fontSize: 13 }}>
                          Toque na foto para ver maior
                        </Text>
                      ) : null}
                      <Modal
                        visible={viewingPhoto && Boolean(photo)}
                        transparent
                        animationType="fade"
                        onRequestClose={() => setViewingPhoto(false)}
                      >
                        <View
                          style={{
                            flex: 1,
                            backgroundColor: 'rgba(10,4,8,0.92)',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: 24,
                            gap: 22,
                          }}
                        >
                          {photo ? (
                            <Image
                              source={{ uri: photo }}
                              style={{ width: '100%', aspectRatio: 1, borderRadius: 28 }}
                              resizeMode="cover"
                            />
                          ) : null}
                          <View style={{ flexDirection: 'row', gap: 10 }}>
                            <Press
                              label="Remover foto"
                              onPress={() => {
                                setPhoto('')
                                setViewingPhoto(false)
                              }}
                              style={[styles.chip, { backgroundColor: colors.danger }]}
                            >
                              <Icon name="trash-2" size={17} color="#fff" />
                              <Text style={[styles.chipText, { color: '#fff' }]}>Remover</Text>
                            </Press>
                            <Press
                              label="Fechar"
                              onPress={() => setViewingPhoto(false)}
                              style={[styles.chip, { backgroundColor: '#ffffff' }]}
                            >
                              <Icon name="x" size={17} color={colors.ink} />
                              <Text style={styles.chipText}>Fechar</Text>
                            </Press>
                          </View>
                        </View>
                      </Modal>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Press
                          onPress={() => void pick('camera')}
                          style={[styles.chip, { ...deepFill(palette) }]}
                        >
                          <Icon name="camera" size={17} color="#fff" />
                          <Text style={[styles.chipText, { color: '#fff' }]}>Tirar foto</Text>
                        </Press>
                        <Press
                          onPress={() => void pick('library')}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: colors.card,
                              borderWidth: 1.5,
                              borderColor: colors.line,
                            },
                          ]}
                        >
                          <Icon name="image" size={17} color={colors.ink} />
                          <Text style={styles.chipText}>Galeria</Text>
                        </Press>
                      </View>
                    </View>
                  ) : (
                    <QuestionField
                      key={position}
                      question={question}
                      answers={answers}
                      set={set}
                      palette={palette}
                    />
                  ),
                )}
            </>
          )}
          {atConsent && (
            <>
              <Text style={{ fontSize: 40 }}>🤝</Text>
              <Text style={type.h1}>Último passo</Text>
              <Text style={[type.body, { color: palette.muted }]}>
                Confirme para salvar sua ficha.
              </Text>
              <Press
                onPress={() => setConsent(!consent)}
                selected={consent}
                style={[
                  styles.toggle,
                  { alignItems: 'flex-start', paddingVertical: 16 },
                  consent && { borderColor: palette.deep, borderWidth: 2 },
                ]}
              >
                <View style={[styles.check, consent && { ...deepFill(palette), borderWidth: 0 }]}>
                  {consent && <Icon name="check" size={15} color="#fff" />}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={type.strong}>As informações são verdadeiras</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    Autorizo {who} a usar estas respostas no meu atendimento e vou atualizá-las se
                    algo mudar.
                  </Text>
                </View>
              </Press>
              <Press
                onPress={() => setHealthConsent(!healthConsent)}
                selected={healthConsent}
                style={[
                  styles.toggle,
                  { alignItems: 'flex-start', paddingVertical: 16 },
                  healthConsent && { borderColor: palette.deep, borderWidth: 2 },
                ]}
              >
                <View
                  style={[styles.check, healthConsent && { ...deepFill(palette), borderWidth: 0 }]}
                >
                  {healthConsent && <Icon name="check" size={15} color="#fff" />}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={type.strong}>Consinto o uso dos meus dados de saúde</Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    Somente para {who} avaliar e cuidar do meu atendimento, como explica a{' '}
                    <Text
                      style={{ textDecorationLine: 'underline' }}
                      onPress={() =>
                        void Linking.openURL('https://luminix.beauty/privacidade#saude')
                      }
                    >
                      Política de privacidade
                    </Text>
                    . Nunca para publicidade. Posso apagar a ficha quando quiser.
                  </Text>
                </View>
              </Press>
            </>
          )}
        </Stage>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: 22,
          paddingTop: 12,
          paddingBottom: insets.bottom + 16,
          gap: 10,
          backgroundColor: colors.bg,
          borderTopWidth: more ? 1 : 0,
          borderTopColor: colors.line,
        }}
      >
        {more ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: -40,
              alignSelf: 'center',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: radius.pill,
              ...deepFill(palette),
            }}
          >
            <Icon name="chevrons-down" size={15} color="#fff" />
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: '#fff' }}>
              Role para ver mais
            </Text>
          </View>
        ) : null}
        <ErrorText>{problem || error}</ErrorText>
        {index < 0 ? (
          <>
            <Button
              label={mode === 'renew' ? 'Revisar respostas' : 'Começar'}
              icon="arrow-right"
              palette={palette}
              onPress={() => go(0)}
            />
            {mode === 'renew' && (
              <Button label="Nada mudou, confirmar" variant="ghost" onPress={confirmUnchanged} />
            )}
          </>
        ) : atConsent ? (
          <Button
            label={saving ? 'Salvando…' : 'Salvar ficha'}
            icon="check"
            palette={palette}
            disabled={!preview && (!consent || !healthConsent || saving)}
            onPress={finish}
          />
        ) : (
          <Button
            label={busy || saving ? 'Salvando…' : 'Continuar'}
            icon="arrow-right"
            palette={palette}
            disabled={busy || saving}
            onPress={() => void next()}
          />
        )}
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  field: { gap: 10 },
  label: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.ink },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 58,
    borderRadius: radius.field,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  optionText: {
    flex: 1,
    fontFamily: fonts.bodySemi,
    fontSize: 14.5,
    color: colors.ink,
  },
  emoji: { fontSize: 18, width: 25, textAlign: 'center' },
  mark: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cfcfd8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontFamily: fonts.bodySemi, fontSize: 14.5, color: colors.ink },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  switch: { width: 44, height: 26, borderRadius: 13, backgroundColor: '#cfcfd8', padding: 3 },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  input: {
    minHeight: 54,
    borderRadius: radius.field,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingHorizontal: 15,
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.ink,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radius.pill,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
