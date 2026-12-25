import Constants from 'expo-constants'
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
import { changeLoginEmail, connectGoogle, hasGoogle, loginEmail, useStore } from '../store'
import { accentFill, colors, shadow, type Palette } from '../theme'
import { contactProblem, ContactFields } from './contact-fields'
import { Button, Enter, ErrorText, Field, Icon, Press, type, type IconName } from '.'

export type Panel = 'data' | 'signin' | 'password' | 'help' | 'notify' | 'language' | 'about' | null
export type MenuRow = { icon: IconName; label: string; hint: string; onPress: () => void }

const faq = [
  [
    'Como marco um horário?',
    'Toque em Serviços, escolha o serviço, a profissional (quando houver mais de uma), o dia e o horário.',
  ],
  [
    'Posso remarcar ou cancelar?',
    'Sim. Abra a Agenda e toque no horário. O espaço define até quando dá para mudar pelo app.',
  ],
  [
    'Frequento mais de um espaço.',
    'Use Trocar de espaço. A conta é a mesma; horários e histórico ficam separados por espaço.',
  ],
  [
    'Quem vê meus dados?',
    'Os espaços que você adiciona recebem nome, celular e e-mail. A ficha de saúde, só o que você informar a cada um.',
  ],
]

/** A titled card of rows, as in both profiles. */
export function MenuSection({
  title,
  rows,
  palette,
  delay,
}: {
  title: string
  rows: MenuRow[]
  palette: Palette
  delay?: number
}) {
  return (
    <Enter delay={delay} style={{ gap: 8 }}>
      <Text style={[type.kicker, { color: palette.muted, marginLeft: 4 }]}>{title}</Text>
      <View
        style={[{ borderRadius: 22, backgroundColor: colors.card, overflow: 'hidden' }, shadow]}
      >
        {rows.map((item, index) => (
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
                ...accentFill(palette),
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name={item.icon} size={18} color="#fff" />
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
  )
}

/**
 * How she signs in: connect Google, or move to another e-mail (confirmed by a link sent to the new
 * address; until then the old one keeps working).
 */
function SignInOptions({ palette }: { palette: Palette }) {
  const [google, setGoogle] = useState(hasGoogle)
  const [editing, setEditing] = useState(false)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const run = async (work: () => Promise<string | null>, done: () => void) => {
    setBusy(true)
    setMessage('')
    const problem = await work()
    setBusy(false)
    // '' is giving up at Google: nothing to say.
    if (problem === null) done()
    else setMessage(problem)
  }
  return (
    <>
      <Text style={type.h2}>Formas de entrar</Text>
      <Text style={type.body}>Hoje: {loginEmail()}</Text>
      {editing ? (
        <>
          <Field
            label="Novo e-mail"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            maxLength={254}
            palette={palette}
          />
          <Button
            label={busy ? 'Enviando…' : 'Enviar confirmação'}
            palette={palette}
            disabled={busy}
            onPress={() =>
              void run(
                () => changeLoginEmail(email),
                () => {
                  setEditing(false)
                  setMessage(
                    'Enviamos um link para o novo e-mail. A troca vale depois que você tocar nele.',
                  )
                },
              )
            }
          />
          <Button label="Cancelar" variant="ghost" onPress={() => setEditing(false)} />
        </>
      ) : (
        <>
          <Button
            label="Trocar e-mail de acesso"
            icon="mail"
            palette={palette}
            onPress={() => setEditing(true)}
          />
          {google ? (
            <Text style={type.body}>Google conectado</Text>
          ) : (
            <Button
              label={busy ? 'Aguarde…' : 'Conectar conta Google'}
              variant="ghost"
              disabled={busy}
              onPress={() =>
                void run(connectGoogle, () => {
                  setGoogle(true)
                  setMessage('Conta Google conectada. Agora você também pode entrar por ela.')
                })
              }
            />
          )}
        </>
      )}
      {message ? <Text style={type.small}>{message}</Text> : null}
    </>
  )
}

/** Bottom sheet with the account panels: data, password, notices, language, about and help. */
export function AccountSheet({
  panel,
  onClose,
  palette,
}: {
  panel: Panel
  onClose: () => void
  palette: Palette
}) {
  const { account, saveProfile, changePassword, notify, setNotify } = useStore()
  const [name, setName] = useState(account?.name ?? '')
  const [phone, setPhone] = useState(account?.phone ?? '')
  const [email, setEmail] = useState(account?.email ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => {
    setMessage('')
    onClose()
  }
  const web = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://luminix.beauty').replace(/\/$/, '')
  const openWeb = (path: string) =>
    void Linking.openURL(web + path).catch(() => Alert.alert('Não foi possível abrir a página.'))

  return (
    <Modal visible={panel !== null} transparent animationType="slide" onRequestClose={close}>
      {/* The keyboard does not cover the sheet's fields. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View
          style={{ flex: 1, backgroundColor: 'rgba(15,15,20,0.5)', justifyContent: 'flex-end' }}
        >
          <Pressable
            accessibilityLabel="Fechar"
            style={{ position: 'absolute', inset: 0 }}
            onPress={close}
          />
          <View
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
            {panel === 'signin' && <SignInOptions palette={palette} />}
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
                  Seus espaços de beleza e bem-estar, horários, histórico e avisos em uma conta só.
                </Text>
                <Text style={[type.small, { color: palette.muted }]}>
                  Versão {Constants.expoConfig?.version ?? '—'}
                </Text>
                <Button label="Termos de uso" variant="ghost" onPress={() => openWeb('/termos')} />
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
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
