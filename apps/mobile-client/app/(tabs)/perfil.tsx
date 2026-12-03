import { expiresAt, levelNames, recordState } from '@luminix/contracts/anamnesis'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  Switch,
  Text,
  View,
} from 'react-native'
import { formatPhone } from '../../src/format'
import { signedInWithSocial, useStore } from '../../src/store'
import { brand, colors, fonts, shadow } from '../../src/theme'
import { contactProblem, ContactFields } from '../../src/ui/contact-fields'
import { ConfirmSheet, useSignOut } from '../../src/ui/confirm'
import {
  Button,
  ErrorText,
  Enter,
  Field,
  Icon,
  Press,
  Rings,
  SpaceLogo,
  type,
  type IconName,
} from '../../src/ui'
import { Avatar, TabPage, usePalette } from '../../src/ui/space'

type Panel = 'data' | 'password' | 'help' | 'notify' | 'language' | 'about' | null
type Row = { icon: IconName; label: string; hint: string; onPress: () => void }

const faq = [
  [
    'Como marco um horário?',
    'Toque em Agendar, escolha o serviço, a profissional (quando houver mais de uma), o dia e o horário.',
  ],
  [
    'Posso remarcar ou cancelar?',
    'Sim. Abra a Agenda e toque no horário. O espaço define até quando dá para mudar pelo app.',
  ],
  [
    'Frequento mais de um espaço.',
    'Use Trocar de espaço. A conta é a mesma; horários e histórico ficam separados por espaço.',
  ],
  ['Quem vê minha ficha?', 'Só os espaços que você permitiu ao entrar neles.'],
]

export default function Profile() {
  const router = useRouter()
  const palette = usePalette()
  const { account, space, anamnesis, saveProfile, changePassword, notify, setNotify } = useStore()
  const [panel, setPanel] = useState<Panel>(null)
  const [name, setName] = useState(account?.name ?? '')
  const [phone, setPhone] = useState(account?.phone ?? '')
  const [email, setEmail] = useState(account?.email ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const leave = useSignOut()
  if (!account || !space) return null

  const close = () => {
    setPanel(null)
    setMessage('')
  }
  // Accounts that only use Google/Apple have no password to change.
  const social = signedInWithSocial()
  const state = recordState(anamnesis, space.requiredLevel, space.rules)
  const expiry = anamnesis ? expiresAt(anamnesis, space.rules) : null
  const recordHint = !anamnesis
    ? 'Ainda não preenchida'
    : state !== 'ok'
      ? 'Precisa atualizar'
      : `${levelNames[anamnesis.level]}${expiry ? ` · vale até ${expiry.toLocaleDateString('pt-BR')}` : ''}`
  const web = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://luminix.beauty').replace(/\/$/, '')
  const openWeb = (path: string) =>
    void Linking.openURL(web + path).catch(() => Alert.alert('Não foi possível abrir a página.'))

  const row = (icon: IconName, label: string, hint: string, onPress: () => void): Row => ({
    icon,
    label,
    hint,
    onPress,
  })
  // Same groups as the profile on the site.
  const sections = [
    {
      title: 'Conta',
      rows: [
        row('user', 'Meus dados', 'Nome, celular e e-mail', () => setPanel('data')),
        row('clipboard', 'Ficha de anamnese', recordHint, () => router.push('/ficha')),
        row('credit-card', 'Pagamentos', 'Cartões salvos', () => router.push('/pagamentos')),
        row('clock', 'Histórico', 'Atendimentos e pagamentos', () =>
          router.push('/(tabs)/historico'),
        ),
        ...(social
          ? []
          : [row('lock', 'Acesso e senha', 'Senha de entrada', () => setPanel('password'))]),
      ],
    },
    {
      title: 'Preferências',
      rows: [
        row('bell', 'Notificações', 'Avisos que o espaço mandou', () =>
          router.push('/notificacoes'),
        ),
        row(
          'sliders',
          'Preferências de avisos',
          notify.reminders ? 'Lembretes ativos' : 'Lembretes desativados',
          () => setPanel('notify'),
        ),
        row('shield', 'Permissões do app', 'Notificações, localização e câmera', () =>
          router.push('/permissoes'),
        ),
        row('globe', 'Idioma', 'Português (Brasil)', () => setPanel('language')),
      ],
    },
    {
      title: 'Suporte',
      rows: [
        row('help-circle', 'Ajuda', 'Perguntas frequentes', () => setPanel('help')),
        row('info', 'Sobre o Luminix', 'Versão, termos e privacidade', () => setPanel('about')),
        ...(__DEV__
          ? [
              row('play-circle', 'Debug: rever onboarding', 'Abrir a apresentação', () =>
                router.push('/boas-vindas?debug=1'),
              ),
            ]
          : []),
      ],
    },
  ]

  return (
    <TabPage title="Perfil" kicker="Sua conta Luminix">
      <Enter delay={60}>
        <View
          style={{
            backgroundColor: palette.deep,
            borderRadius: 30,
            padding: 20,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 16,
            overflow: 'hidden',
          }}
        >
          <Rings />
          <Avatar name={account.name} photo={anamnesis?.photo} size={70} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.h2, { color: '#fff' }]}>{account.name}</Text>
            <Text style={[type.small, { color: 'rgba(255,255,255,0.74)' }]}>{account.email}</Text>
            {account.phone ? (
              <Text style={[type.small, { color: 'rgba(255,255,255,0.74)' }]}>
                {formatPhone(account.phone)}
              </Text>
            ) : null}
          </View>
        </View>
      </Enter>

      <Enter delay={120}>
        <View
          style={[{ backgroundColor: colors.card, borderRadius: 22, overflow: 'hidden' }, shadow]}
        >
          <Press
            onPress={() => router.push('/espacos')}
            label="Trocar de espaço"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}
          >
            <SpaceLogo space={space.summary} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={type.strong} numberOfLines={1}>
                {space.summary.name}
              </Text>
              <Text style={[type.small, { color: palette.muted }]}>
                {account.spaces.length > 1
                  ? 'Espaço atual · ' + account.spaces.length + ' vinculados'
                  : 'Seu espaço atual'}
              </Text>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 99,
                backgroundColor: palette.light,
              }}
            >
              <Icon name="repeat" size={14} color={palette.deep} />
              <Text style={{ fontFamily: fonts.bodySemi, color: palette.deep }}>Trocar</Text>
            </View>
          </Press>
          <View style={{ height: 1, backgroundColor: colors.line }} />
          <View style={{ flexDirection: 'row', padding: 10, gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Press
                onPress={() => {
                  void Linking.openURL(
                    (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://luminix.beauty').replace(
                      /\/$/,
                      '',
                    ) +
                      '/c/' +
                      encodeURIComponent(space.summary.slug),
                  ).catch(() => Alert.alert('Não foi possível abrir a página.'))
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  backgroundColor: palette.light,
                  borderRadius: 14,
                  padding: 12,
                }}
              >
                <Icon name="external-link" size={16} color={palette.deep} />
                <Text style={{ fontFamily: fonts.bodySemi, color: palette.deep }}>Ver página</Text>
              </Press>
            </View>
            <View style={{ flex: 1 }}>
              <Press
                onPress={() => {
                  const query =
                    space.summary.mapQuery ??
                    (space.summary.address
                      ? space.summary.name +
                        ' ' +
                        space.summary.address +
                        ' ' +
                        (space.summary.city ?? '')
                      : null)
                  if (!query)
                    return Alert.alert(
                      'Localização indisponível',
                      'O espaço ainda não publicou o endereço.',
                    )
                  void Linking.openURL(
                    'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query),
                  ).catch(() => Alert.alert('Não foi possível abrir o mapa.'))
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  backgroundColor: palette.light,
                  borderRadius: 14,
                  padding: 12,
                }}
              >
                <Icon name="map-pin" size={16} color={palette.deep} />
                <Text style={{ fontFamily: fonts.bodySemi, color: palette.deep }}>Ver local</Text>
              </Press>
            </View>
          </View>
        </View>
      </Enter>

      {sections.map((section, position) => (
        <Enter key={section.title} delay={180 + position * 40} style={{ gap: 8 }}>
          <Text style={[type.kicker, { color: palette.muted, marginLeft: 4 }]}>
            {section.title}
          </Text>
          <View
            style={[{ borderRadius: 22, backgroundColor: colors.card, overflow: 'hidden' }, shadow]}
          >
            {section.rows.map((item, index) => (
              <Press
                key={item.label}
                onPress={item.onPress}
                label={item.label}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderTopWidth: index ? 1 : 0,
                  borderTopColor: colors.line,
                }}
              >
                <View
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    backgroundColor: palette.light,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={item.icon} size={18} color={palette.deep} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={type.strong}>{item.label}</Text>
                  <Text style={[type.small, { color: palette.muted }]} numberOfLines={1}>
                    {item.hint}
                  </Text>
                </View>
                <Icon name="chevron-right" size={18} color={palette.muted} />
              </Press>
            ))}
          </View>
        </Enter>
      ))}

      <Enter delay={240}>
        <Press
          onPress={() => setLeaving(true)}
          label="Sair da conta"
          style={{
            height: 54,
            borderRadius: 18,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            backgroundColor: brand.blush,
            borderWidth: 1,
            borderColor: 'rgba(216,22,95,0.22)',
          }}
        >
          <Icon name="log-out" size={18} color={brand.pink} />
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: brand.pink }}>
            Sair da conta
          </Text>
        </Press>
        <ConfirmSheet
          visible={leaving}
          emoji="👋"
          title="Sair da conta?"
          body="Seus espaços, ficha e agendamentos continuam salvos. É só entrar de novo quando quiser."
          confirmLabel="Sair"
          tone="brand"
          onConfirm={() => {
            setLeaving(false)
            setTimeout(leave, 280)
          }}
          onCancel={() => setLeaving(false)}
        />
      </Enter>

      <Modal visible={panel !== null} transparent animationType="slide" onRequestClose={close}>
        {/* The keyboard does not cover the sheet's fields. */}
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <Pressable
            style={{ flex: 1, backgroundColor: 'rgba(15,15,20,0.5)', justifyContent: 'flex-end' }}
            onPress={close}
          >
            <Pressable
              onPress={() => {}}
              style={{
                backgroundColor: colors.bg,
                borderTopLeftRadius: 30,
                borderTopRightRadius: 30,
                padding: 22,
                paddingBottom: 36,
                gap: 14,
              }}
            >
              <View
                style={{
                  alignSelf: 'center',
                  width: 40,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: colors.line,
                }}
              />
              {panel === 'data' && (
                <>
                  <Text style={type.h2}>Meus dados</Text>
                  <ContactFields
                    value={{ name, phone, email }}
                    onChange={(value) => {
                      setName(value.name)
                      setPhone(value.phone)
                      setEmail(value.email)
                    }}
                    palette={palette}
                  />
                  <ErrorText>{message}</ErrorText>
                  <Button
                    label={busy ? 'Salvando…' : 'Salvar'}
                    palette={palette}
                    disabled={busy}
                    onPress={async () => {
                      const invalid = contactProblem({ name, phone, email })
                      if (invalid) return setMessage(invalid)
                      setBusy(true)
                      const failure = await saveProfile({ name, phone, email })
                      setBusy(false)
                      if (failure) return setMessage(failure)
                      close()
                    }}
                  />
                </>
              )}
              {panel === 'password' && (
                <>
                  <Text style={type.h2}>Acesso e senha</Text>
                  <Field
                    label="Senha atual"
                    value={current}
                    onChangeText={setCurrent}
                    secureTextEntry
                    palette={palette}
                  />
                  <Field
                    label="Nova senha"
                    value={next}
                    onChangeText={setNext}
                    secureTextEntry
                    hint="Pelo menos 8 caracteres."
                    palette={palette}
                  />
                  <ErrorText>{message}</ErrorText>
                  <Button
                    label={busy ? 'Alterando…' : 'Alterar senha'}
                    palette={palette}
                    disabled={busy}
                    onPress={async () => {
                      setBusy(true)
                      const failure = await changePassword(current, next)
                      setBusy(false)
                      if (failure) return setMessage(failure)
                      setCurrent('')
                      setNext('')
                      close()
                    }}
                  />
                </>
              )}
              {panel === 'notify' && (
                <>
                  <Text style={type.h2}>Preferências de avisos</Text>
                  {(
                    [
                      ['reminders', 'Lembretes de horário'],
                      ['promotions', 'Promoções do espaço'],
                    ] as const
                  ).map(([key, label]) => (
                    <View
                      key={key}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={type.body}>{label}</Text>
                      <Switch
                        accessibilityLabel={label}
                        value={notify[key]}
                        onValueChange={(value) => setNotify({ ...notify, [key]: value })}
                      />
                    </View>
                  ))}
                </>
              )}
              {panel === 'language' && (
                <>
                  <Text style={type.h2}>Idioma</Text>
                  <Text style={type.body}>Português (Brasil)</Text>
                  <Text style={type.small}>English e Español em breve</Text>
                </>
              )}
              {panel === 'about' && (
                <>
                  <Text style={type.h2}>Sobre o Luminix</Text>
                  <Text style={type.body}>
                    Seus espaços de beleza e bem-estar, horários, histórico e avisos em uma conta
                    só.
                  </Text>
                  <Text style={[type.small, { color: palette.muted }]}>
                    Versão {Constants.expoConfig?.version ?? '—'}
                  </Text>
                  <Button
                    label="Termos de uso"
                    variant="ghost"
                    onPress={() => openWeb('/termos')}
                  />
                  <Button
                    label="Política de privacidade"
                    variant="ghost"
                    onPress={() => openWeb('/privacidade')}
                  />
                </>
              )}
              {panel === 'help' && (
                <>
                  <Text style={type.h2}>Ajuda</Text>
                  {faq.map(([question, answer]) => (
                    <View
                      key={question}
                      style={{
                        gap: 4,
                        paddingTop: 12,
                        borderTopWidth: 1,
                        borderTopColor: colors.line,
                      }}
                    >
                      <Text style={type.strong}>{question}</Text>
                      <Text style={[type.small, { color: palette.muted }]}>{answer}</Text>
                    </View>
                  ))}
                </>
              )}
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </TabPage>
  )
}
