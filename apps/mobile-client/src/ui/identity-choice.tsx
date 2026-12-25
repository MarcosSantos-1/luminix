import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Modal, Text, View } from 'react-native'
import { useStore } from '../store'
import { brand, colors, fonts } from '../theme'
import { Button, ErrorText, Icon, Press, type } from './index'

const masked = (email: string) => {
  const [name, domain] = email.split('@')
  return `${name.slice(0, 2)}•••@${domain}`
}

/**
 * Google/Apple opened an account registered under another e-mail (a Luminix login also linked to
 * someone's management access, for example). Nothing of it is shown until she says whose it is.
 */
export function IdentityChoice() {
  const { otherIdentity: other, keepThisAccount, unlinkOtherAccount, signOut } = useStore()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const apple = other?.provider === 'apple.com'
  const method = apple ? 'Apple ID' : 'conta Google'
  const article = apple ? 'Este' : 'Esta'
  const run = async (work: () => Promise<string | null | void>) => {
    setBusy(true)
    setError('')
    const failure = await work()
    setBusy(false)
    if (failure) setError(failure)
  }
  return (
    <Modal visible={Boolean(other)} transparent animationType="fade">
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: 22,
          backgroundColor: 'rgba(36,4,15,0.88)',
        }}
      >
        <View style={{ padding: 22, gap: 14, borderRadius: 28, backgroundColor: colors.card }}>
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: brand.pink,
            }}
          >
            <Icon name="user" size={26} color="#fff" />
          </View>
          <Text style={type.h2}>Essa conta é sua?</Text>
          {other && (
            <Text style={type.body}>
              {article} {method} (
              <Text style={{ fontFamily: fonts.bodyBold }}>{other.providerEmail}</Text>) abre o
              cadastro de{' '}
              <Text style={{ fontFamily: fonts.bodyBold }}>{masked(other.accountEmail)}</Text>.
            </Text>
          )}
          <Button
            label="Sim, continuar com essa conta"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await keepThisAccount()
                router.replace('/')
              })
            }
          />
          {other?.canUnlink && (
            <>
              <Button
                label={busy ? 'Aguarde…' : 'Não, quero criar a minha'}
                variant="ghost"
                disabled={busy}
                onPress={() => void run(unlinkOtherAccount)}
              />
              <Text style={[type.small, { color: '#6d6570' }]}>
                {article} {method} deixa de entrar naquela conta, inclusive no painel de gestão.
                Depois é só tocar em entrar de novo para fazer o seu cadastro.
              </Text>
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <Press
            onPress={signOut}
            disabled={busy}
            label="Entrar de outro jeito"
            style={{ alignItems: 'center', padding: 8 }}
          >
            <Text style={{ fontFamily: fonts.bodyBold, color: brand.berry }}>
              Entrar de outro jeito
            </Text>
          </Press>
        </View>
      </View>
    </Modal>
  )
}
