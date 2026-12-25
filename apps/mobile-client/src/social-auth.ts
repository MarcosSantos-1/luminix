import {
  GoogleAuthProvider,
  OAuthProvider,
  linkWithPopup,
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

export async function socialLink(provider: 'google' | 'apple') {
  const user = clientAuth().currentUser
  if (!user) return false
  await linkWithPopup(
    user,
    provider === 'google' ? new GoogleAuthProvider() : new OAuthProvider('apple.com'),
  )
  return true
}

/** The browser always asks which account to use. */
export async function socialSignOut() {}
