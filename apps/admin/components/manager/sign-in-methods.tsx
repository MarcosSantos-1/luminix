'use client'

import { Button } from '@heroui/react'
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  linkWithCredential,
  linkWithPopup,
  linkWithRedirect,
  unlink,
  updatePassword,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth'
import { Check, Eye, EyeOff, Mail } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { AppleMark, GoogleMark } from '@/components/auth/social-buttons'
import { TextInputField } from '@/components/ui/fields'
import { prefersRedirect } from '@/hooks/use-staff-auth'
import { getFirebaseAuth } from '@/lib/firebase'

type MethodId = 'apple.com' | 'google.com' | 'password'

/** Set before leaving for Google/Apple on phones; the account modal finishes the link on return. */
export const linkReturnKey = 'luminix:link-return'

const methods: { id: MethodId; label: string; icon: ReactNode }[] = [
  { id: 'apple.com', label: 'Apple (iCloud)', icon: <AppleMark /> },
  { id: 'google.com', label: 'Google', icon: <GoogleMark /> },
  { id: 'password', label: 'E-mail e senha', icon: <Mail size={20} aria-hidden /> },
]

export function linkMessage(code: string) {
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/user-cancelled'
  )
    return ''
  if (
    code === 'auth/credential-already-in-use' ||
    code === 'auth/account-exists-with-different-credential'
  )
    return 'Essa conta já é usada por outro acesso no Luminix. Escolha outra ou fale com o suporte para juntar as duas.'
  if (code === 'auth/email-already-in-use')
    return 'Esse e-mail já é usado por outro acesso no Luminix. Use outro endereço.'
  if (code === 'auth/provider-already-linked') return 'Essa forma de entrar já está vinculada.'
  if (code === 'auth/requires-recent-login')
    return 'Por segurança, saia e entre de novo no Luminix antes de mudar as formas de entrar.'
  if (code === 'auth/weak-password') return 'Use uma senha com pelo menos 8 caracteres.'
  if (code === 'auth/invalid-email') return 'Confira o e-mail.'
  if (code === 'auth/popup-blocked')
    return 'O navegador bloqueou a janela. Permita pop-ups e tente de novo.'
  if (code === 'auth/operation-not-allowed')
    return 'Essa forma de entrar ainda não está liberada. Fale com o suporte.'
  if (code === 'auth/network-request-failed') return 'Sem conexão agora. Tente de novo.'
  return `Não foi possível concluir. Tente de novo.${code ? ` (${code})` : ''}`
}

const codeOf = (error: unknown) =>
  typeof error === 'object' && error && 'code' in error ? String(error.code) : ''

function provider(id: 'apple.com' | 'google.com') {
  if (id === 'google.com') {
    const google = new GoogleAuthProvider()
    google.setCustomParameters({ prompt: 'select_account' })
    return google
  }
  const apple = new OAuthProvider('apple.com')
  apple.addScope('email')
  apple.addScope('name')
  apple.setCustomParameters({ locale: 'pt_BR' })
  return apple
}

/**
 * "Formas de entrar" in Minha conta: Apple, Google and e-mail with password on the same account
 * (same Firebase UID, so the same spaces). Each linked one has the green mark and works to sign
 * in; one of them can be lost and the others still get in.
 */
export function SignInMethods({ notice = '' }: { notice?: string }) {
  const [user, setUser] = useState<User | null>(() => {
    try {
      return getFirebaseAuth().currentUser
    } catch {
      return null
    }
  })
  const [current, setCurrent] = useState('')
  const [busy, setBusy] = useState<MethodId | 'email-change' | ''>('')
  const [message, setMessage] = useState('')
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [changing, setChanging] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [, refresh] = useState(0)

  useEffect(() => {
    if (!user) return
    void user.getIdTokenResult().then((token) => setCurrent(token.signInProvider ?? ''))
  }, [user])

  if (!user) return null
  const linked = new Map(user.providerData.map((p) => [p.providerId, p.email ?? '']))

  async function run(which: MethodId | 'email-change', action: () => Promise<string>) {
    setBusy(which)
    setTouched(true)
    setError('')
    setMessage('')
    try {
      const done = await action()
      await getFirebaseAuth().currentUser?.reload()
      setUser(getFirebaseAuth().currentUser)
      refresh((n) => n + 1)
      setMessage(done)
    } catch (caught) {
      setError(linkMessage(codeOf(caught)))
    } finally {
      setBusy('')
    }
  }

  function linkSocial(id: 'apple.com' | 'google.com') {
    const name = id === 'google.com' ? 'Google' : 'Apple'
    return run(id, async () => {
      const signed = getFirebaseAuth().currentUser
      if (!signed) throw new Error('No session')
      if (prefersRedirect()) {
        try {
          window.sessionStorage.setItem(linkReturnKey, id)
        } catch {
          /* private mode: the link still completes, only the notice is lost */
        }
        await linkWithRedirect(signed, provider(id))
        return ''
      }
      try {
        await linkWithPopup(signed, provider(id))
      } catch (caught) {
        if (codeOf(caught) !== 'auth/popup-blocked') throw caught
        window.sessionStorage.setItem(linkReturnKey, id)
        await linkWithRedirect(signed, provider(id))
        return ''
      }
      return `${name} vinculado. Agora você também entra com ${name}.`
    })
  }

  function linkEmail() {
    const address = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError('Informe um e-mail válido.')
      return
    }
    if (password.length < 8) {
      setError('Use uma senha com pelo menos 8 caracteres.')
      return
    }
    return run('password', async () => {
      const signed = getFirebaseAuth().currentUser
      if (!signed) throw new Error('No session')
      const same = address === signed.email?.toLowerCase()
      try {
        await linkWithCredential(signed, EmailAuthProvider.credential(address, password))
      } catch (caught) {
        const code = codeOf(caught)
        // E-mail protection on: Firebase only takes a new address after it is confirmed.
        if (
          code !== 'auth/operation-not-allowed' &&
          code !== 'auth/email-change-needs-verification'
        )
          throw caught
        if (same) await updatePassword(signed, password)
        else {
          await verifyBeforeUpdateEmail(signed, address)
          setAdding(false)
          setEmail('')
          setPassword('')
          return `Enviamos um link para ${address}. Confirme por lá, entre de novo (pela Apple ou pelo Google) e volte em Formas de entrar > E-mail e senha para criar a senha desse e-mail.`
        }
      }
      setAdding(false)
      setEmail('')
      setPassword('')
      return `Pronto: você também entra com ${address} e a senha que criou. Os avisos da conta vão para este e-mail.`
    })
  }

  function changeEmail() {
    const address = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError('Informe um e-mail válido.')
      return
    }
    return run('email-change', async () => {
      const signed = getFirebaseAuth().currentUser
      if (!signed) throw new Error('No session')
      if (address === signed.email?.toLowerCase()) throw { code: 'auth/provider-already-linked' }
      await verifyBeforeUpdateEmail(signed, address)
      setChanging(false)
      setEmail('')
      return `Enviamos um link para ${address}. Depois de confirmar, use o novo e-mail para entrar.`
    })
  }

  function remove(id: MethodId, label: string) {
    if (linked.size < 2) {
      setError('Mantenha pelo menos uma forma de entrar.')
      return
    }
    return run(id, async () => {
      const signed = getFirebaseAuth().currentUser
      if (!signed) throw new Error('No session')
      await unlink(signed, id)
      return `${label} desvinculado.`
    })
  }

  return (
    <section className="signin-methods" aria-labelledby="signin-methods-title">
      <div className="signin-methods-head">
        <h3 id="signin-methods-title">Formas de entrar</h3>
        <p>
          Vincule mais de uma: se perder o acesso a uma, você entra pela outra. Todas abrem a mesma
          conta e os mesmos espaços.
        </p>
      </div>
      <ul>
        {methods.map((method) => {
          const on = linked.has(method.id)
          const address = linked.get(method.id) || (method.id === 'password' ? user.email : '')
          return (
            <li key={method.id} className={on ? 'is-linked' : undefined}>
              <span className="signin-method-icon" aria-hidden>
                {method.icon}
                {on ? (
                  <i className="signin-method-dot">
                    <Check size={10} strokeWidth={3.5} />
                  </i>
                ) : null}
              </span>
              <span className="signin-method-text">
                <strong>{method.label}</strong>
                <small>
                  {on
                    ? [address, current === method.id ? 'você entrou por aqui' : 'vinculado']
                        .filter(Boolean)
                        .join(' · ')
                    : 'Não vinculado'}
                </small>
              </span>
              <span className="signin-method-actions">
                {on ? (
                  <>
                    {method.id === 'password' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={Boolean(busy)}
                        onPress={() => {
                          setChanging((open) => !open)
                          setAdding(false)
                          setEmail('')
                          setError('')
                        }}
                      >
                        Trocar e-mail
                      </Button>
                    ) : null}
                    {linked.size > 1 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={Boolean(busy)}
                        onPress={() => void remove(method.id, method.label)}
                      >
                        {busy === method.id ? 'Removendo…' : 'Remover'}
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={Boolean(busy)}
                    onPress={() => {
                      if (method.id === 'password') {
                        setAdding((open) => !open)
                        setChanging(false)
                        setEmail(user.email ?? '')
                        setError('')
                      } else void linkSocial(method.id)
                    }}
                  >
                    {busy === method.id ? 'Abrindo…' : 'Vincular'}
                  </Button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {adding ? (
        <div className="signin-method-form">
          <p>
            Pode ser o mesmo e-mail ou outro, diferente do da Apple ou do Google. Um e-mail novo
            precisa ser confirmado antes e passa a receber os avisos e a recuperação da conta.
          </p>
          <div className="manager-form-grid">
            <TextInputField
              label="E-mail"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={setEmail}
            />
            <TextInputField
              label="Senha"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              description="Pelo menos 8 caracteres."
              value={password}
              onChange={setPassword}
              onEnter={() => void linkEmail()}
              suffix={
                <button
                  type="button"
                  className="signin-method-eye"
                  aria-label={show ? 'Esconder senha' : 'Mostrar senha'}
                  onClick={() => setShow((value) => !value)}
                >
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              }
            />
          </div>
          <Button size="sm" isDisabled={busy === 'password'} onPress={() => void linkEmail()}>
            {busy === 'password' ? 'Vinculando…' : 'Vincular e-mail'}
          </Button>
        </div>
      ) : null}
      {changing ? (
        <div className="signin-method-form">
          <TextInputField
            label="Novo e-mail"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={setEmail}
            onEnter={() => void changeEmail()}
          />
          <Button
            size="sm"
            variant="secondary"
            isDisabled={!email.trim() || busy === 'email-change'}
            onPress={() => void changeEmail()}
          >
            {busy === 'email-change' ? 'Enviando…' : 'Enviar confirmação'}
          </Button>
        </div>
      ) : null}
      {(touched ? message : message || notice) ? (
        <p className="signin-method-note" role="status">
          {touched ? message : message || notice}
        </p>
      ) : null}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
