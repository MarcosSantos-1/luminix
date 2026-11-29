import * as Apple from 'expo-apple-authentication'
import Constants from 'expo-constants'
import * as Crypto from 'expo-crypto'
import { GoogleAuthProvider, OAuthProvider, signInWithCredential } from 'firebase/auth'
import { Platform } from 'react-native'
import { clientAuth } from './firebase'

export async function availableProviders() {
  const providers: ('google' | 'apple')[] = []
  if (
    Constants.executionEnvironment !== 'storeClient' &&
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID &&
    (Platform.OS === 'android' || process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID)
  )
    providers.push('google')
  if (Platform.OS === 'ios' && (await Apple.isAvailableAsync())) providers.push('apple')
  return providers
}

export async function socialSignIn(provider: 'google' | 'apple') {
  if (provider === 'apple') {
    const rawNonce = Crypto.randomUUID()
    const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce)
    const result = await Apple.signInAsync({
      nonce,
      requestedScopes: [
        Apple.AppleAuthenticationScope.FULL_NAME,
        Apple.AppleAuthenticationScope.EMAIL,
      ],
    })
    if (!result.identityToken) throw new Error('A Apple não concluiu o login.')
    await signInWithCredential(
      clientAuth(),
      new OAuthProvider('apple.com').credential({
        idToken: result.identityToken,
        rawNonce,
      }),
    )
    return true
  }
  const { GoogleSignin, isSuccessResponse } =
    await import('@react-native-google-signin/google-signin')
  GoogleSignin.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  })
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices()
  const result = await GoogleSignin.signIn()
  if (!isSuccessResponse(result)) return false
  if (!result.data.idToken) throw new Error('O Google não concluiu o login.')
  await signInWithCredential(clientAuth(), GoogleAuthProvider.credential(result.data.idToken))
  return true
}
