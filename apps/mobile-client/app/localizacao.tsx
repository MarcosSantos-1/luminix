import { Redirect, useRouter } from 'expo-router'
import { Alert, Linking, Text } from 'react-native'
import { useStore } from '../src/store'
import { Button, SpaceLogo, type } from '../src/ui'
import { EmptyState, TabPage, usePalette } from '../src/ui/space'
import { SpaceMap } from '../src/ui/space-map'

export default function Location() {
  const { space } = useStore()
  const router = useRouter()
  const palette = usePalette()
  if (!space) return <Redirect href="/" />
  const { summary } = space
  const address = [summary.address, summary.city].filter(Boolean).join(' · ')
  const query = encodeURIComponent(
    summary.mapQuery ?? (address ? `${summary.name} ${address}` : ''),
  )
  function open(url: string) {
    void Linking.openURL(url).catch(() => Alert.alert('Não foi possível abrir o mapa.'))
  }
  return (
    <TabPage title="Localização">
      <Button
        label="Voltar"
        variant="ghost"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
      />
      {query ? (
        <>
          <SpaceLogo space={summary} size={52} />
          <Text style={type.strong}>{summary.name}</Text>
          <Text selectable style={type.body}>
            {address || summary.mapQuery}
          </Text>
          <SpaceMap
            query={summary.mapQuery ?? `${summary.name} ${address}`}
            name={summary.name}
            theme={summary.theme}
            height={300}
          />
          <Button
            label="Google Maps"
            palette={palette}
            onPress={() => open(`https://www.google.com/maps/search/?api=1&query=${query}`)}
          />
          <Button
            label="Waze"
            variant="ghost"
            onPress={() => open(`https://waze.com/ul?q=${query}&navigate=yes`)}
          />
        </>
      ) : (
        <EmptyState
          icon="map-pin"
          title="Este espaço ainda não publicou o endereço"
          body="Fale com a equipe para saber como chegar."
        />
      )}
    </TabPage>
  )
}
