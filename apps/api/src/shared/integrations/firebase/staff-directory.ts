import { randomBytes } from 'node:crypto'
import type { Auth } from 'firebase-admin/auth'
import { getFirebaseAdminAuth } from './admin.js'

/** Staff accounts live in Firebase Auth; the database only stores the Firebase UID. */
export type StaffAccountInfo = {
  lastSignInAt: string | null
  disabled: boolean
  email?: string
  name?: string
  /** Ways to sign in: password, google.com, apple.com (with the address each one uses). */
  providers?: { id: string; email?: string }[]
}

export type StaffDirectory = {
  /** Finds the account for an e-mail or creates one without a password. */
  ensureAccount(email: string, displayName: string): Promise<{ uid: string; created: boolean }>
  /** Last sign-in and disabled flag; unknown UIDs are omitted. */
  describe(uids: string[]): Promise<Map<string, StaffAccountInfo>>
  /**
   * One-time sign-in link (Firebase e-mail link) that returns to `continueUrl`. With
   * `existingOnly`, returns null for unknown or disabled accounts so the public login form
   * never mails strangers nor reveals who has an account.
   */
  signInLink(
    email: string,
    continueUrl: string,
    options?: { existingOnly?: boolean },
  ): Promise<string | null>
  /**
   * One-time password reset code (Firebase `oobCode`) for an existing, enabled account that has
   * a password. Null otherwise, so the caller answers the same way for everybody.
   */
  passwordReset?(email: string): Promise<{ code: string; name: string } | null>
  /**
   * Kommite support gives a lost access back: the account keeps its UID (and every space), takes
   * the new e-mail, loses its password and Google/Apple links and is signed out everywhere. The
   * person then enters through the link sent to the new address and creates a password.
   */
  resetAccess?(uid: string, email: string): Promise<void>
}

export function createFirebaseStaffDirectory(
  getAuth: () => Auth = getFirebaseAdminAuth,
): StaffDirectory {
  return {
    async ensureAccount(email, displayName) {
      const auth = getAuth()
      try {
        const user = await auth.getUserByEmail(email)
        return { uid: user.uid, created: false }
      } catch (error) {
        if ((error as { code?: string }).code !== 'auth/user-not-found') throw error
      }
      // No password: the person sets one through the e-mail sent by the admin panel.
      const user = await auth.createUser({ email, displayName, emailVerified: false })
      return { uid: user.uid, created: true }
    },
    async describe(uids) {
      const result = new Map<string, StaffAccountInfo>()
      const auth = getAuth()
      for (let index = 0; index < uids.length; index += 100) {
        const { users } = await auth.getUsers(
          uids.slice(index, index + 100).map((uid) => ({ uid })),
        )
        for (const user of users)
          result.set(user.uid, {
            lastSignInAt: user.metadata.lastSignInTime
              ? new Date(user.metadata.lastSignInTime).toISOString()
              : null,
            disabled: user.disabled,
            email: user.email,
            name: user.displayName,
            providers: user.providerData.map((p) => ({ id: p.providerId, email: p.email })),
          })
      }
      return result
    },
    async signInLink(email, continueUrl, options) {
      const auth = getAuth()
      if (options?.existingOnly) {
        try {
          if ((await auth.getUserByEmail(email)).disabled) return null
        } catch (error) {
          if ((error as { code?: string }).code === 'auth/user-not-found') return null
          throw error
        }
      }
      return auth.generateSignInWithEmailLink(email, { url: continueUrl, handleCodeInApp: true })
    },
    async passwordReset(email) {
      const auth = getAuth()
      let user
      try {
        user = await auth.getUserByEmail(email)
      } catch (error) {
        if ((error as { code?: string }).code === 'auth/user-not-found') return null
        throw error
      }
      if (user.disabled) return null
      // Google/Apple-only accounts have no password to reset; Firebase would add one, which
      // also works as a way back in, so it is allowed.
      const link = await auth.generatePasswordResetLink(email)
      const code = new URL(link).searchParams.get('oobCode')
      return code ? { code, name: user.displayName ?? '' } : null
    },
    async resetAccess(uid, email) {
      const auth = getAuth()
      try {
        const owner = await auth.getUserByEmail(email)
        if (owner.uid !== uid)
          throw Object.assign(new Error('Email in use'), { code: 'auth/email-already-exists' })
      } catch (error) {
        if ((error as { code?: string }).code !== 'auth/user-not-found') throw error
      }
      const user = await auth.getUser(uid)
      const social = user.providerData
        .map((p) => p.providerId)
        .filter((id) => id !== 'password' && id !== 'phone')
      await auth.updateUser(uid, {
        email,
        emailVerified: false,
        disabled: false,
        // Nobody knows this one: the old password stops working until a new one is created.
        password: randomBytes(24).toString('base64url'),
        ...(social.length ? { providersToUnlink: social } : {}),
      })
      await auth.revokeRefreshTokens(uid)
    },
  }
}
