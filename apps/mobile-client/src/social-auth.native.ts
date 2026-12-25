import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin'
import * as Apple from 'expo-apple-authentication'
import Constants from 'expo-constants'
import * as Crypto from 'expo-crypto'
import {
  GoogleAuthProvider,
  OAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  signInWithCredential,
} from 'firebase/auth'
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

/** The provider's own sign-in screen; null when the person closes it. */
async function credentialFrom(provider: 'google' | 'apple') {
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
    return new OAuthProvider('apple.com').credential({
      idToken: result.identityToken,
      rawNonce,
    })
  }
  GoogleSignin.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  })
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices()
  const result = await GoogleSignin.signIn()
  if (!isSuccessResponse(result)) return null
  if (!result.data.idToken) throw new Error('O Google não concluiu o login.')
  return GoogleAuthProvider.credential(result.data.idToken)
}

export async function socialSignIn(provider: 'google' | 'apple') {
  const credential = await credentialFrom(provider)
  if (!credential) return false
  await signInWithCredential(clientAuth(), credential)
  return true
}

/** Confirms it is the same person again; another account is refused (user-mismatch). */
export async function socialReauthenticate(provider: 'google' | 'apple') {
  const user = clientAuth().currentUser
  if (!user) return false
  const credential = await credentialFrom(provider)
  if (!credential) return false
  await reauthenticateWithCredential(user, credential)
  return true
}

/** Adds this Google/Apple as another way into the signed-in account. */
export async function socialLink(provider: 'google' | 'apple') {
  const user = clientAuth().currentUser
  if (!user) return false
  const credential = await credentialFrom(provider)
  if (!credential) return false
  await linkWithCredential(user, credential)
  return true
}

/** Forgets the Google account picked on this phone, so the next sign-in asks again. */
export async function socialSignOut() {
  try {
    await GoogleSignin.signOut()
  } catch {
    // Nobody signed in with Google here.
  }
}
