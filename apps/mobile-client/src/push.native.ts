// Expo push (ADR-041): ask once, send this device's token to the API, open the right tab on tap.
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { Platform } from 'react-native'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

/** Where a push opens: the API sends web paths, the app maps them to its tabs. */
function route(url: unknown) {
  const path = typeof url === 'string' ? url : ''
  if (path.includes('agenda')) return '/(tabs)/agenda'
  if (path.includes('historico')) return '/(tabs)/historico'
  if (path.includes('presentes')) return '/presentes'
  return '/(tabs)'
}

let listening = false
export function listenToPushTaps() {
  if (listening) return
  listening = true
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    if (response) router.push(route(response.notification.request.content.data?.url))
  })
  Notifications.addNotificationResponseReceivedListener((response) => {
    router.push(route(response.notification.request.content.data?.url))
  })
}

/** Returns the Expo token when notifications are allowed, or null (simulator, denied, Expo Go). */
export async function devicePushToken(ask: boolean) {
  if (!Device.isDevice) return null
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Avisos',
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#e0115f',
    })
  let { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status
  if (status !== 'granted') return null
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined
  if (!projectId) return null
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data
}
