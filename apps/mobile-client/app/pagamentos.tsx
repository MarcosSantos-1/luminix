import { LoadingStatus } from '../src/ui/loading'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { addCard, fetchCards, friendly, removeCard, useStore, type Cards } from '../src/store'
import { colors, shadow } from '../src/theme'
import { Button, ErrorText, Icon, Press, type } from '../src/ui'
import { usePalette } from '../src/ui/space'

const card = { backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 8, ...shadow }

/** Cards Stripe keeps for her at the current space. The number is typed only on Stripe's page. */
export default function PaymentsScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const palette = usePalette()
  const { space } = useStore()
  const slug = space?.summary.slug
  const [data, setData] = useState<Cards | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState('')

  const load = useCallback(async () => {
    if (!slug) return
    try {
      setData(await fetchCards(slug))
      setError('')
    } catch (failure) {
      setError(friendly(failure))
    }
  }, [slug])
  useEffect(() => {
    void load()
    // Back from Stripe's page: show the card just saved.
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load()
    })
    return () => listener.remove()
  }, [load])
  if (!space || !slug) return null

  async function add() {
    setBusy(true)
    setError('')
    try {
      await Linking.openURL((await addCard(slug!)).url)
    } catch (failure) {
      setError(friendly(failure))
    }
    setBusy(false)
  }

  async function remove(id: string) {
    if (confirming !== id) return setConfirming(id)
    setBusy(true)
    try {
      await removeCard(slug!, id)
      await load()
    } catch (failure) {
      setError(friendly(failure))
    }
    setConfirming('')
    setBusy(false)
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        padding: 20,
        paddingTop: insets.top + 14,
        paddingBottom: insets.bottom + 30,
        gap: 14,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Press
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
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
        <Text style={type.h2}>Pagamentos</Text>
      </View>

      {!data && !error ? <LoadingStatus label="Carregando formas de pagamento…" /> : null}
      {data && !data.available ? (
        <View style={card}>
          <Text style={type.strong}>Pagamento no próprio espaço</Text>
          <Text style={[type.small, { color: palette.muted }]}>
            {space.summary.name} ainda não recebe pelo app, então não há cartão para salvar.
          </Text>
        </View>
      ) : null}
      {data?.available ? (
        <>
          {data.cards.length ? (
            data.cards.map((item) => (
              <View key={item.id} style={card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Icon name="credit-card" size={22} color={palette.deep} />
                  <View style={{ flex: 1 }}>
                    <Text style={type.strong}>
                      {item.brand.toUpperCase()} •••• {item.last4}
                    </Text>
                    <Text style={[type.small, { color: palette.muted }]}>
                      Vence {String(item.expMonth).padStart(2, '0')}/{item.expYear}
                    </Text>
                  </View>
                </View>
                <Button
                  label={confirming === item.id ? 'Toque de novo para remover' : 'Remover'}
                  variant="ghost"
                  disabled={busy}
                  onPress={() => void remove(item.id)}
                />
              </View>
            ))
          ) : (
            <View style={card}>
              <Text style={type.body}>Nenhum cartão salvo.</Text>
            </View>
          )}
          <Button
            label={busy ? 'Aguarde…' : 'Adicionar cartão'}
            icon="plus"
            palette={palette}
            disabled={busy}
            onPress={() => void add()}
          />
          <Text style={[type.small, { color: palette.muted }]}>
            O cartão é guardado pela Stripe para {space.summary.name}; o Luminix não vê o número.
            Cada espaço tem os seus cartões. Pix não fica salvo.
          </Text>
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  )
}
