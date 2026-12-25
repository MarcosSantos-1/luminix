import { Link, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import FontAwesome from '@expo/vector-icons/FontAwesome'
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import logoWord from '../../assets/brand/logo-word.png'
import { availableProviders, socialSignIn } from '../social-auth'
import { firebaseMessage, useStore } from '../store'
import { brand, colors, fonts, palettes, radius } from '../theme'
import { Button, Enter, Field, Icon, Press, Lines, type } from './index'
import { LoadingStatus } from './loading'

const openPage = (path: string) =>
  void Linking.openURL(
    (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://luminix.beauty').replace(/\/$/, '') + path,
  ).catch(() => {})

/** "Termos" and "Política de Privacidade", opened on the site. */
function LegalLinks() {
  const look = { fontFamily: fonts.bodySemi, color: brand.berry }
  return (
    <>
      <Text accessibilityRole="link" style={look} onPress={() => openPage('/termos')}>
        Termos
      </Text>{' '}
      e a{' '}
      <Text accessibilityRole="link" style={look} onPress={() => openPage('/privacidade')}>
        Política de Privacidade
      </Text>{' '}
      do Luminix.
    </>
  )
}

export function AuthScreen({ mode }: { mode: 'entrar' | 'cadastro' }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { signIn, signUp, resetPassword } = useStore()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [notice, setNotice] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const signingUp = mode === 'cadastro'
  const palette = palettes.luminix

  const [providers, setProviders] = useState<('google' | 'apple')[]>([])
  const [emailForm, setEmailForm] = useState(false)
  useEffect(() => {
    let active = true
    void availableProviders()
      .then((list) => {
        if (active) setProviders(list)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  async function social(provider: 'google' | 'apple') {
    setBusy(true)
    setError('')
    try {
      if (await socialSignIn(provider)) router.replace('/')
    } catch (cause) {
      const code = (cause as { code?: string }).code
      console.warn('[social-auth]', provider, code, (cause as Error)?.message)
      if (
        ![
          'ERR_REQUEST_CANCELED',
          'auth/popup-closed-by-user',
          'auth/cancelled-popup-request',
        ].includes(code ?? '')
      )
        setError(
          code?.startsWith('auth/')
            ? firebaseMessage(cause)
            : 'Não foi possível entrar. Tente novamente ou use seu e-mail.',
        )
    } finally {
      setBusy(false)
    }
  }
  async function submit() {
    setBusy(true)
    const problem = signingUp
      ? !accepted
        ? 'Aceite os termos para criar a conta.'
        : await signUp({ name, email, phone, password })
      : await signIn(email, password)
    setBusy(false)
    if (problem) return setError(problem)
    // The gate decides the next step: permissions, space or home.
    router.replace('/')
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: brand.wineDeep }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar style="light" />
      <ScrollView
        overScrollMode="never"
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View
          style={{
            paddingTop: insets.top + 14,
            paddingHorizontal: 24,
            paddingBottom: 64,
            gap: 26,
            overflow: 'hidden',
            backgroundColor: brand.wine,
          }}
        >
          <Glow />
          <Lines color={brand.pinkSoft} />
          <Image
            source={logoWord}
            style={{ width: 118, height: 40 }}
            resizeMode="contain"
            accessibilityLabel="Luminix"
          />
          <Enter>
            <Text style={[type.h1, { color: '#fff', fontSize: 34, lineHeight: 39 }]}>
              {signingUp ? 'Crie sua conta em ' : 'Que bom ver você '}
              <Text style={{ color: brand.pinkSoft }}>{signingUp ? 'um minuto.' : 'de novo.'}</Text>
            </Text>
            <Text style={[type.body, { color: 'rgba(255,232,240,0.78)', marginTop: 10 }]}>
              Uma conta vale para todos os espaços de beleza e bem-estar que você frequenta.
            </Text>
          </Enter>
          <Enter delay={80} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(
              [
                ['calendar', 'Agende em segundos'],
                ['clipboard', 'Ficha única'],
                ['bell', 'Lembretes'],
              ] as const
            ).map(([icon, text]) => (
              <View
                key={text}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 11,
                  paddingVertical: 7,
                  borderRadius: radius.pill,
                  backgroundColor: 'rgba(255,255,255,0.09)',
                  borderWidth: 1,
                  borderColor: 'rgba(255,111,163,0.28)',
                }}
              >
                <Icon name={icon} size={13} color={brand.pinkSoft} />
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12.5, color: '#fff' }}>
                  {text}
                </Text>
              </View>
            ))}
          </Enter>
        </View>

        <Enter
          delay={120}
          from={40}
          style={{
            flex: 1,
            marginTop: -30,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            backgroundColor: colors.bg,
            padding: 24,
            paddingBottom: insets.bottom + 28,
            gap: 16,
          }}
        >
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Text style={type.h2}>{signingUp ? 'Criar conta' : 'Entrar'}</Text>
            {emailForm && providers.length ? (
              <Press onPress={() => setEmailForm(false)} label="Outras formas de entrar">
                <Text style={{ fontFamily: fonts.bodySemi, color: brand.pink, fontSize: 14 }}>
                  ← Outras formas
                </Text>
              </Press>
            ) : null}
          </View>
          {busy && <LoadingStatus label={signingUp ? 'Criando sua conta…' : 'Entrando…'} />}
          {providers.length > 0 && !emailForm ? (
            <>
              {providers.map((provider) => (
                <SocialButton
                  key={provider}
                  provider={provider}
                  disabled={busy}
                  onPress={() => void social(provider)}
                />
              ))}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
                <Text style={[type.small, { color: palette.muted }]}>ou</Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
              </View>
              <SocialButton provider="email" onPress={() => setEmailForm(true)} />
              <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
                Ao continuar, você aceita os <LegalLinks />
              </Text>
              <AuthError text={error} />
            </>
          ) : (
            <>
              {signingUp && (
                <Field
                  label="Nome completo"
                  value={name}
                  onChangeText={setName}
                  autoComplete="name"
                  textContentType="name"
                />
              )}
              <Field
                label="E-mail"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
              />
              {signingUp && (
                <Field
                  label="Celular (opcional)"
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  placeholder="(11) 99999-9999"
                />
              )}
              <Field
                label="Senha"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!visible}
                autoCapitalize="none"
                textContentType={signingUp ? 'newPassword' : 'password'}
                hint={signingUp ? 'Pelo menos 8 caracteres.' : undefined}
                onSubmitEditing={submit}
                right={
                  <Press
                    onPress={() => setVisible(!visible)}
                    label={visible ? 'Ocultar senha' : 'Mostrar senha'}
                    style={{ padding: 10 }}
                  >
                    <Icon name={visible ? 'eye-off' : 'eye'} size={19} color={palette.muted} />
                  </Press>
                }
              />
              {signingUp && (
                <Press
                  onPress={() => setAccepted(!accepted)}
                  selected={accepted}
                  style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 8,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: accepted ? 0 : 1.5,
                      borderColor: colors.line,
                      backgroundColor: accepted ? palette.deep : colors.card,
                    }}
                  >
                    {accepted && <Icon name="check" size={15} color="#fff" />}
                  </View>
                  <Text style={[type.small, { flex: 1, color: palette.muted }]}>
                    Li e aceito os <LegalLinks />
                  </Text>
                </Press>
              )}
              <AuthError text={error} />
              <Button
                label={signingUp ? 'Criar conta' : 'Entrar'}
                icon="arrow-right"
                palette={palette}
                disabled={busy}
                onPress={submit}
              />
            </>
          )}
          <Link
            href={signingUp ? '/entrar' : '/cadastro'}
            replace
            style={{ textAlign: 'center', paddingVertical: 6 }}
          >
            <Text style={[type.body, { color: palette.muted }]}>
              {signingUp ? 'Já tem conta? ' : 'Primeira vez aqui? '}
              <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>
                {signingUp ? 'Entrar' : 'Criar conta'}
              </Text>
            </Text>
          </Link>
          {!signingUp && (emailForm || !providers.length) && (
            <Press
              onPress={async () => {
                const problem = await resetPassword(email)
                setError(problem ?? '')
                setNotice(
                  problem
                    ? ''
                    : 'Se houver conta com este e-mail, enviamos o link para criar uma nova senha.',
                )
              }}
            >
              <Text
                style={{
                  textAlign: 'center',
                  fontFamily: fonts.bodySemi,
                  fontSize: 14,
                  color: palette.accent,
                  paddingVertical: 4,
                }}
              >
                Esqueci minha senha
              </Text>
            </Press>
          )}
          {notice ? (
            <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
              {notice}
            </Text>
          ) : null}
          <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
            A mesma conta do site luminix.beauty: entre com ela aqui ou lá.
          </Text>
        </Enter>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

/** Soft pink light behind the header (no gradient dependency: layered translucent discs). */
function Glow() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
      <View
        style={{
          position: 'absolute',
          width: 420,
          height: 420,
          borderRadius: 210,
          right: -170,
          top: -150,
          backgroundColor: brand.pink,
          opacity: 0.32,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: 300,
          height: 300,
          borderRadius: 150,
          right: -90,
          top: -60,
          backgroundColor: brand.pinkSoft,
          opacity: 0.18,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: 360,
          height: 360,
          borderRadius: 180,
          left: -200,
          bottom: -220,
          backgroundColor: brand.berry,
          opacity: 0.55,
        }}
      />
    </View>
  )
}

function SocialButton({
  provider,
  onPress,
  disabled,
}: {
  provider: 'google' | 'apple' | 'email'
  onPress: () => void
  disabled?: boolean
}) {
  const look = {
    google: {
      bg: '#ffffff',
      fg: colors.ink,
      border: 'rgba(23,23,28,0.12)',
      label: 'Continuar com Google',
    },
    apple: { bg: '#000000', fg: '#ffffff', border: '#000000', label: 'Continuar com Apple' },
    email: { bg: brand.pink, fg: '#ffffff', border: brand.pink, label: 'Continuar com e-mail' },
  }[provider]
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      label={look.label}
      style={{
        height: 56,
        borderRadius: radius.button,
        borderWidth: 1.5,
        borderColor: look.border,
        backgroundColor: look.bg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        opacity: disabled ? 0.6 : 1,
        shadowColor: provider === 'email' ? brand.pink : '#17171c',
        shadowOpacity: provider === 'email' ? 0.3 : 0.06,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 8 },
      }}
    >
      {provider === 'google' ? (
        <GoogleMark />
      ) : (
        <FontAwesome name={provider === 'apple' ? 'apple' : 'envelope'} size={19} color={look.fg} />
      )}
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: look.fg }}>{look.label}</Text>
    </Press>
  )
}

/** Google "G" in the four brand colours, drawn with quarter-coloured text layers. */
function GoogleMark() {
  const quarter = (color: string, clip: object) => (
    <View style={[{ position: 'absolute', overflow: 'hidden', width: 22, height: 22 }, clip]}>
      <View style={{ position: 'absolute', left: 0, top: 0 }}>
        <FontAwesome name="google" size={22} color={color} />
      </View>
    </View>
  )
  return (
    <View style={{ width: 22, height: 22 }}>
      <FontAwesome name="google" size={22} color="#4285F4" />
      {quarter('#EA4335', { left: 0, top: 0, width: 22, height: 9 })}
      {quarter('#FBBC05', { left: 0, top: 6, width: 9, height: 10 })}
      {quarter('#34A853', { left: 0, top: 13, width: 18, height: 9 })}
    </View>
  )
}

function AuthError({ text }: { text: string }) {
  if (!text) return null
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: 'row',
        gap: 10,
        alignItems: 'flex-start',
        padding: 12,
        borderRadius: 14,
        backgroundColor: brand.blush,
        borderWidth: 1,
        borderColor: 'rgba(216,22,95,0.25)',
      }}
    >
      <Icon name="alert-circle" size={18} color={brand.pink} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14, color: brand.berry }}>
        {text}
      </Text>
    </View>
  )
}
