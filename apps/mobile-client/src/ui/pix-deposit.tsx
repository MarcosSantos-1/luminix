import { useEffect, useState } from 'react'
import { Clipboard, Platform, Text, View } from 'react-native'
import { type Deposit } from '../store'
import { colors } from '../theme'
import { Button, Icon, type } from './index'
import { money, usePalette } from './space'

export function PixDeposit({
  deposit,
  onReport,
}: {
  deposit: Deposit
  onReport: () => Promise<string | null>
}) {
  const palette = usePalette()
  const [reported, setReported] = useState(deposit.status === 'reported')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [expired, setExpired] = useState(false)
  const deadline = new Date(deposit.dueAt)
  const deadlineMs = deadline.getTime()

  useEffect(() => {
    const remaining = deadlineMs - Date.now()
    if (remaining <= 0) return
    const timer = setTimeout(() => setExpired(true), remaining)
    return () => clearTimeout(timer)
  }, [deadlineMs])

  async function copy(value: string) {
    try {
      if (Platform.OS === 'web') await navigator.clipboard.writeText(value)
      else Clipboard.setString(value)
      setFeedback('Copiado!')
    } catch {
      setFeedback('Toque e segure o texto para copiar.')
    }
  }

  if (expired || deadlineMs <= Date.now()) {
    return (
      <Text style={[type.strong, { color: colors.danger }]}>
        Prazo do sinal encerrado. Confira o agendamento na agenda.
      </Text>
    )
  }
  if (!deposit.pix) return null
  const { code, key, holder } = deposit.pix
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 6, borderRadius: 18, padding: 16, backgroundColor: palette.light }}>
        <Icon name="zap" size={22} color={palette.deep} />
        <Text style={[type.h2, { color: palette.deep }]}>Sinal de {money(deposit.cents)}</Text>
        <Text style={type.strong}>
          Confirmação até{' '}
          {deadline.toLocaleString('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            dateStyle: 'short',
            timeStyle: 'short',
          })}
        </Text>
        <Text style={type.small}>Sem confirmação do espaço, o horário é liberado.</Text>
      </View>
      {reported ? (
        <Text style={[type.strong, { color: palette.deep }]}>
          Pagamento informado. Aguardando confirmação do espaço.
        </Text>
      ) : (
        <>
          <View
            style={{
              gap: 8,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: colors.line,
              padding: 16,
              backgroundColor: colors.card,
            }}
          >
            <Text style={type.strong}>Chave Pix · {holder}</Text>
            <Text selectable style={type.body}>
              {key}
            </Text>
            <Button
              label="Copiar chave Pix"
              icon="clipboard"
              variant="ghost"
              palette={palette}
              onPress={() => void copy(key)}
            />
            <Button
              label="Copiar Pix com valor"
              variant="ghost"
              palette={palette}
              onPress={() => void copy(code)}
            />
          </View>
          <Button
            label={busy ? 'Enviando…' : 'Já paguei'}
            disabled={busy}
            palette={palette}
            onPress={async () => {
              setBusy(true)
              setFeedback('')
              const error = await onReport()
              setBusy(false)
              if (error) setFeedback(error)
              else setReported(true)
            }}
          />
        </>
      )}
      {feedback ? (
        <Text accessibilityLiveRegion="polite" style={type.small}>
          {feedback}
        </Text>
      ) : null}
    </View>
  )
}
