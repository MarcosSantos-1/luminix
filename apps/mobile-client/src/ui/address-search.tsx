import { forwardRef, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Text, TextInput, View } from 'react-native'
import { searchAddress, type AddressMatch } from '../store'
import { colors, fonts, type Palette } from '../theme'
import { Icon, Press, type } from '.'
import { SpaceMap } from './space-map'

export type HomePlace = { match: AddressMatch; complement: string }

/** What goes to the space: the address found plus the complement (apto, bloco, referência). */
export function placeText(place: HomePlace) {
  const complement = place.complement.trim()
  return (complement ? `${place.match.label} · ${complement}` : place.match.label).slice(0, 240)
}

const input = {
  minHeight: 52,
  paddingHorizontal: 14,
  borderRadius: 16,
  backgroundColor: colors.card,
  borderWidth: 1,
  borderColor: colors.line,
  color: colors.ink,
  fontFamily: fonts.body,
} as const

/**
 * "Onde vamos te atender?" (0098): the client searches her address on Google, picks one and
 * sees it on a small map. The pick carries the map point, used by the space for distance.
 */
export const AddressSearch = forwardRef<
  TextInput,
  {
    value: HomePlace | null
    onChange: (value: HomePlace | null) => void
    palette: Palette
    /** Shown after "Continuar" without an address. */
    error?: string
  }
>(function AddressSearch({ value, onChange, palette, error }, ref) {
  const [query, setQuery] = useState(value?.match.label ?? '')
  const [results, setResults] = useState<AddressMatch[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const last = useRef('')

  useEffect(() => {
    const text = query.trim()
    if (value && text === value.match.label) return
    if (text.length < 6) {
      setResults(null)
      return
    }
    const timer = setTimeout(async () => {
      last.current = text
      setLoading(true)
      const found = await searchAddress(text)
      if (last.current !== text) return
      setLoading(false)
      setFailed(found === null)
      setResults(found ?? [])
    }, 450)
    return () => clearTimeout(timer)
  }, [query, value])

  return (
    <View
      style={{
        gap: 12,
        marginTop: 8,
        marginBottom: 12,
        padding: 16,
        borderRadius: 22,
        borderWidth: 1.5,
        borderColor: error ? '#d14343' : palette.accent,
        backgroundColor: error ? '#fff4f4' : palette.light,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 14,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.accent,
          }}
        >
          <Icon name="home" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.strong, { fontSize: 16 }]}>Onde vamos te atender?</Text>
          <Text style={[type.small, { color: palette.muted }]}>
            Busque seu endereço e escolha na lista para conferir no mapa.
          </Text>
        </View>
      </View>
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          ref={ref}
          accessibilityLabel="Buscar endereço"
          placeholder="Rua e número, bairro, cidade"
          autoComplete="street-address"
          maxLength={200}
          value={query}
          onChangeText={(text) => {
            setQuery(text)
            if (value) onChange(null)
          }}
          style={[input, { paddingRight: 44 }]}
        />
        {loading ? (
          <ActivityIndicator style={{ position: 'absolute', right: 14 }} color={palette.accent} />
        ) : null}
      </View>
      {!value && results?.length ? (
        <View style={{ gap: 4, padding: 6, borderRadius: 16, backgroundColor: colors.card }}>
          {results.map((item) => (
            <Press
              key={`${item.lat},${item.lng},${item.label}`}
              onPress={() => {
                setQuery(item.label)
                setResults(null)
                onChange({ match: item, complement: '' })
              }}
              style={{ flexDirection: 'row', gap: 10, padding: 10, borderRadius: 12 }}
            >
              <Icon name="map-pin" size={16} color={palette.accent} />
              <Text style={[type.body, { flex: 1 }]}>{item.label}</Text>
            </Press>
          ))}
        </View>
      ) : null}
      {!value && results && !results.length && !loading ? (
        <Text style={[type.small, { color: palette.muted }]}>
          {failed
            ? 'A busca de endereço está fora do ar agora. Tente de novo em instantes.'
            : 'Nenhum endereço encontrado. Confira o número e a cidade.'}
        </Text>
      ) : null}
      {value ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Icon name="check" size={16} color="#1d8a4c" />
            <Text style={[type.strong, { flex: 1, fontSize: 14 }]}>{value.match.label}</Text>
          </View>
          <SpaceMap
            query={`${value.match.lat},${value.match.lng}`}
            name={value.match.label}
            height={180}
          />
          <TextInput
            accessibilityLabel="Complemento"
            placeholder="Complemento: apto, bloco, referência (opcional)"
            maxLength={80}
            value={value.complement}
            onChangeText={(complement) => onChange({ ...value, complement })}
            style={input}
          />
        </>
      ) : null}
      {error ? (
        <Text
          accessibilityRole="alert"
          style={[type.small, { color: '#b42318', fontFamily: fonts.bodyBold }]}
        >
          {error}
        </Text>
      ) : null}
    </View>
  )
})
