import { createElement, useState } from 'react'
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { deepFill, colors, fonts, paletteFor, shadow } from '../theme'
import { Icon } from '.'

export const mapsUrl = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`

// "m": streets. "h": satellite with street names.
const views = [
  { id: 'm', label: 'Mapa' },
  { id: 'h', label: 'Satélite' },
] as const

const embedUrl = (query: string, view: string) =>
  `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=16&t=${view}&hl=pt-BR&output=embed`

/**
 * Google map of the space, the same keyless embed the site uses. Google only serves it inside a
 * frame, so the phone loads a one-frame page. The map does not capture gestures (it sits in a
 * scrolling screen): touching it, including Google's own "Abrir no Maps", opens Google Maps.
 */
export function SpaceMap({
  query,
  name,
  theme,
  height = 220,
}: {
  query: string
  name: string
  theme?: string
  height?: number
}) {
  const palette = paletteFor(theme)
  const [view, setView] = useState<'m' | 'h'>('m')
  const [loaded, setLoaded] = useState('')
  const src = embedUrl(query, view)
  const open = () => void Linking.openURL(mapsUrl(query)).catch(() => undefined)

  return (
    <View style={{ height, borderRadius: 22, overflow: 'hidden', backgroundColor: palette.light }}>
      {Platform.OS === 'web' ? (
        createElement('iframe', {
          key: view,
          title: `Mapa da localização de ${name}`,
          src,
          referrerPolicy: 'no-referrer',
          onLoad: () => setLoaded(view),
          style: { width: '100%', height: '100%', border: 0 },
        })
      ) : (
        <WebView
          key={view}
          originWhitelist={['https://*', 'about:*']}
          source={{
            baseUrl: 'https://luminix.beauty',
            html: `<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><iframe src="${src}" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe></body>`,
          }}
          onLoadEnd={() => setLoaded(view)}
          scrollEnabled={false}
          style={{ flex: 1, backgroundColor: 'transparent' }}
        />
      )}
      {loaded !== view && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.waiting]}>
          <Icon name="map-pin" size={24} color={palette.deep} />
          <Text style={{ fontFamily: fonts.bodySemi, color: palette.deep }}>
            Carregando o mapa…
          </Text>
        </View>
      )}
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel="Abrir a localização no Google Maps"
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.switch}>
        {views.map((item) => (
          <Pressable
            key={item.id}
            onPress={() => setView(item.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: view === item.id }}
            style={[styles.option, view === item.id && { ...deepFill(palette) }]}
          >
            <Text style={[styles.label, view === item.id && { color: '#fff' }]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  switch: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    padding: 3,
    borderRadius: 999,
    backgroundColor: colors.card,
    ...shadow,
  },
  option: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  label: { fontFamily: fonts.bodySemi, fontSize: 12.5, color: colors.ink },
})
