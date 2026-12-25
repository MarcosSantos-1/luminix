import { Redirect } from 'expo-router'
import { Text, View } from 'react-native'
import { hasAnyRecord, useStore } from '../src/store'
import { Button } from '../src/ui'
import { useSignOut } from '../src/ui/confirm'
import { StartupLoading } from '../src/ui/loading'

/** Single place that decides where a person lands, from what the account already has. */
export default function Gate() {
  const { ready, account, accountError, retryAccount, seenIntro } = useStore()
  const leave = useSignOut()
  if (accountError)
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
        <Text>Não foi possível carregar sua conta.</Text>
        <Text>{accountError}</Text>
        <Button label="Tentar novamente" onPress={retryAccount} />
        <Button label="Sair" variant="ghost" onPress={leave} />
      </View>
    )
  if (!ready) return <StartupLoading />
  if (!account) return <Redirect href={seenIntro ? '/entrar' : '/boas-vindas'} />
  if (!hasAnyRecord(account)) return <Redirect href="/anamnese" />
  return <Redirect href="/espacos" />
}
