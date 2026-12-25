import { Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold } from '@expo-google-fonts/figtree'
import { Outfit_600SemiBold, Outfit_700Bold } from '@expo-google-fonts/outfit'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router/stack'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useState } from 'react'
import { listenToPushTaps } from '../src/push'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { preloadOnboardingImages } from '../src/onboarding-images'
import { StoreProvider } from '../src/store'
import { colors } from '../src/theme'
import { IdentityChoice } from '../src/ui/identity-choice'
import { StartupLoading } from '../src/ui/loading'

void SplashScreen.preventAutoHideAsync().catch(() => {})

export default function RootLayout() {
  useEffect(() => listenToPushTaps(), [])
  const [loaded, fontError] = useFonts({
    Outfit_600SemiBold,
    Outfit_700Bold,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
  })
  const [startupShown, setStartupShown] = useState(false)
  const [imagesReady, setImagesReady] = useState(false)

  useEffect(() => {
    let active = true
    const finish = () => {
      if (active) setImagesReady(true)
    }
    // The local sources remain available to the carousel if decoding falls behind.
    const timeout = setTimeout(finish, 4000)
    void preloadOnboardingImages().then(() => {
      clearTimeout(timeout)
      finish()
    })
    return () => {
      active = false
      clearTimeout(timeout)
    }
  }, [])

  const showStartup = useCallback(() => {
    SplashScreen.hide()
    setStartupShown(true)
  }, [])

  if (!startupShown || (!loaded && !fontError) || !imagesReady)
    return <StartupLoading onLayout={showStartup} />
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <StatusBar style="auto" />
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'slide_from_right',
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="index" options={{ animation: 'fade' }} />
          <Stack.Screen name="boas-vindas" options={{ animation: 'fade' }} />
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen
            name="espaco/[slug]"
            options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
          />
          <Stack.Screen
            name="agendar"
            options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
          />
          <Stack.Screen name="notificacoes" />
          <Stack.Screen name="anamnese" />
          <Stack.Screen name="ficha" />
          <Stack.Screen name="pagamentos" />
          <Stack.Screen name="presentes" />
          <Stack.Screen name="conta" />
          <Stack.Screen name="excluir-conta" />
        </Stack>
        <IdentityChoice />
      </StoreProvider>
    </SafeAreaProvider>
  )
}
