import {
  GoogleAuthProvider,
  OAuthProvider,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth'
import { clientAuth } from './firebase'

export const availableProviders = async (): Promise<('google' | 'apple')[]> => ['google', 'apple']

export async function socialSignIn(provider: 'google' | 'apple') {
  await signInWithPopup(
    clientAuth(),
    provider === 'google' ? new GoogleAuthProvider() : new OAuthProvider('apple.com'),
  )
  return true
}

export async function socialReauthenticate(provider: 'google' | 'apple') {
  const user = clientAuth().currentUser
  if (!user) return false
  await reauthenticateWithPopup(
    user,
    provider === 'google' ? new GoogleAuthProvider() : new OAuthProvider('apple.com'),
  )
  return true
}
