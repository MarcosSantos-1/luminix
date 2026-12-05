import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Alert, KeyboardAvoidingView, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatMoney } from '../src/api'
import {
  confirmationMethod,
  fetchDeletionPreview,
  useStore,
  type DeletionPreview,
} from '../src/store'
import { colors, fonts, palettes, shadow } from '../src/theme'
import { Backdrop, Button, ErrorText, Field, Icon, Press, type, type IconName } from '../src/ui'
import { ConfirmSheet, useSignOut } from '../src/ui/confirm'
import { LoadingStatus } from '../src/ui/loading'

const card = { backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 12, ...shadow }
const providers = { google: 'Google', apple: 'Apple' }

function Line({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ paddingTop: 3 }}>
        <Icon name={icon} size={15} color={colors.ink} />
      </View>
      <Text style={[type.body, { flex: 1 }]}>{children}</Text>
    </View>
  )
}

/** What happens to the money of one booked visit if the account goes away now. */
function moneyNote(item: DeletionPreview['appointments'][number]) {
  if (item.paidCents !== null) {
    const back = item.refundCents ?? item.paidCents
    if (back >= item.paidCents) return `${formatMoney(item.paidCents)} voltam para você.`
    return back > 0
      ? `Voltam ${formatMoney(back)} de ${formatMoney(item.paidCents)}: o prazo de cancelamento passou.`
      : `Sem estorno de ${formatMoney(item.paidCents)}: o prazo de cancelamento passou.`
  }
  if (item.manualDepositCents)
    return `Sinal de ${formatMoney(item.manualDepositCents)} pago direto ao espaço: combine a devolução antes de excluir.`
  return null
}

/** Account deletion (ADR-047): says what happens, asks for proof of identity, then erases. */
export default function DeleteAccountScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { account, deleteAccount } = useStore()
  const leave = useSignOut()
  const [preview, setPreview] = useState<DeletionPreview | null>(null)
  const [failed, setFailed] = useState(false)
  const [password, setPassword] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setFailed(false)
    fetchDeletionPreview()
      .then(setPreview)
      .catch(() => setFailed(true))
  }, [])
  useEffect(load, [load])
  if (!account) return null
  const method = confirmationMethod()

  async function remove() {
    setConfirming(false)
    setBusy(true)
    setError('')
    // The sheet has to be gone before the provider opens its own window.
    await new Promise((resolve) => setTimeout(resolve, 350))
    const failure = await deleteAccount(password)
    setBusy(false)
    if (failure !== null) return setError(failure)
    leave()
    Alert.alert(
      'Conta excluída',
      preview?.staffSpaces.length
        ? 'Seus dados de cliente foram apagados. Seu acesso de gestão continua.'
        : 'Seus dados foram apagados.',
    )
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop palette={palettes.luminix} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 20,
          paddingTop: insets.top + 14,
          paddingBottom: insets.bottom + 30,
          gap: 16,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Press
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/espacos'))}
            label="Voltar"
            style={{
              width: 44,
              height: 44,
              borderRadius: 15,
              backgroundColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="arrow-left" size={19} color={colors.ink} />
          </Press>
          <Text style={type.h2}>Excluir conta</Text>
        </View>

        {failed ? (
          <>
            <Text style={type.body}>Não foi possível carregar. Verifique sua internet.</Text>
            <Button label="Tentar de novo" variant="ghost" onPress={load} />
          </>
        ) : !preview ? (
          <LoadingStatus label="Conferindo sua conta…" />
        ) : (
          <>
            <View style={card}>
              <Text style={type.strong}>O que é apagado, para sempre</Text>
              <Line icon="x">Seu cadastro: nome, celular, e-mail e foto.</Line>
              <Line icon="x">Fichas de saúde, na conta e nos espaços.</Line>
              <Line icon="x">Seus espaços, avisos e cartões salvos.</Line>
              <Text style={[type.small, { color: palettes.luminix.muted }]}>
                Os espaços guardam só o registro de atendimentos e valores, sem seu nome, para as
                obrigações fiscais deles.
              </Text>
            </View>

            {preview.appointments.length > 0 && (
              <View style={card}>
                <Text style={type.strong}>Horários que serão cancelados</Text>
                {preview.appointments.map((item) => {
                  const note = moneyNote(item)
                  const when = new Date(item.startsAt)
                  return (
                    <View
                      key={`${item.space}-${item.startsAt}-${item.service}`}
                      style={{
                        gap: 3,
                        borderTopWidth: 1,
                        borderTopColor: colors.line,
                        paddingTop: 10,
                      }}
                    >
                      <Text style={type.body}>{item.service}</Text>
                      <Text style={[type.small, { color: palettes.luminix.muted }]}>
                        {item.space} · {when.toLocaleDateString('pt-BR')} às{' '}
                        {when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                      {note ? (
                        <Text style={[type.small, { color: colors.danger }]}>{note}</Text>
                      ) : null}
                    </View>
                  )
                })}
              </View>
            )}

            {preview.packages.length > 0 && (
              <View style={card}>
                <Text style={type.strong}>Pacotes com sessões a usar</Text>
                {preview.packages.map((item) => (
                  <Line key={`${item.space}-${item.name}`} icon="alert-circle">
                    {`${item.name} · ${item.space}`}
                  </Line>
                ))}
                <Text style={[type.small, { color: colors.danger }]}>
                  O app não estorna pacotes. Fale com o espaço antes de excluir.
                </Text>
              </View>
            )}

            {preview.staffSpaces.length > 0 && (
              <View style={card}>
                <Text style={type.body}>
                  Você também administra {preview.staffSpaces.join(', ')}. Esse acesso e o seu login
                  continuam: só a parte de cliente é apagada.
                </Text>
              </View>
            )}

            {method === 'password' ? (
              <Field
                label="Sua senha"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
              />
            ) : (
              <Text style={[type.small, { color: palettes.luminix.muted }]}>
                Para confirmar que é você, o {providers[method]} vai pedir seu acesso de novo.
              </Text>
            )}

            <Press
              onPress={() => setUnderstood((value) => !value)}
              label="Entendo que não dá para desfazer"
              selected={understood}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}
            >
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 8,
                  borderWidth: 2,
                  borderColor: understood ? colors.danger : colors.line,
                  backgroundColor: understood ? colors.danger : colors.card,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {understood && <Icon name="check" size={15} color="#fff" />}
              </View>
              <Text style={[type.body, { flex: 1 }]}>Entendo que não dá para desfazer.</Text>
            </Press>

            <ErrorText>{error}</ErrorText>
            <Press
              onPress={() => setConfirming(true)}
              disabled={busy || !understood || (method === 'password' && !password)}
              label="Excluir minha conta"
              style={{
                height: 54,
                borderRadius: 18,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.danger,
              }}
            >
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: '#fff' }}>
                {busy ? 'Excluindo…' : 'Excluir minha conta'}
              </Text>
            </Press>
          </>
        )}
      </ScrollView>
      <ConfirmSheet
        visible={confirming}
        icon="user-x"
        title="Excluir de vez?"
        body="Sua conta e seus dados serão apagados agora."
        confirmLabel="Excluir minha conta"
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </KeyboardAvoidingView>
  )
}
