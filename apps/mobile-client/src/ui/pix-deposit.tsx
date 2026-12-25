import { useState } from 'react'
import { Text, View } from 'react-native'
import { copyText } from '../clipboard'
import { type Deposit } from '../store'
import { colors, fonts } from '../theme'
import { Button, ErrorText, Icon, type } from './index'
import { money, usePalette } from './space'

const keyLabels: Record<string, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  phone: 'Celular',
  random: 'Chave aleatória',
}

/**
 * Sinal por Pix do espaço (ADR-037): the code to paste in the bank app, and "Já paguei". The space
 * confirms after checking its statement; Luminix never holds the money. `onReported` runs once the
 * space was told: the screen that owns this one shows what happens next.
 */
export function PixDeposit({
  deposit,
  onReport,
  onReported,
}: {
  deposit: Deposit
  onReport: () => Promise<string | null>
  onReported?: () => void
}) {
  const palette = usePalette()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  const [problem, setProblem] = useState('')
  const [told, setTold] = useState(false)

  async function copy(value: string, what: string) {
    if (await copyText(value)) {
      setProblem('')
      setCopied(what)
    } else setProblem('Não deu para copiar. Toque e segure o código para copiar.')
  }

  if (deposit.status === 'confirmed')
    return (
      <View style={{ gap: 4, borderRadius: 18, padding: 16, backgroundColor: '#1a7a4a' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="check-circle" size={18} color="#fff" />
          <Text style={[type.strong, { flex: 1, color: '#fff' }]}>
            Sinal de {money(deposit.cents)} confirmado
          </Text>
        </View>
        <Text style={[type.small, { color: 'rgba(255,255,255,0.88)' }]}>
          O valor já foi abatido do total do atendimento.
        </Text>
      </View>
    )
  if (deposit.status === 'expired')
    return (
      <View style={{ gap: 4 }}>
        <Text style={[type.strong, { color: colors.danger }]}>
          Este horário foi cancelado sem a confirmação do sinal.
        </Text>
        <Text style={type.small}>Se você pagou, fale com o espaço com o comprovante.</Text>
      </View>
    )

  const reported = told || deposit.status === 'reported'
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 6, borderRadius: 18, padding: 16, backgroundColor: palette.deep }}>
        <Text style={[type.h2, { fontSize: 19, color: '#fff' }]}>
          Sinal de {money(deposit.cents)} por Pix
        </Text>
        <Text style={[type.small, { color: 'rgba(255,255,255,0.88)' }]}>
          {reported
            ? 'Avisamos o espaço. Assim que o Pix for conferido, você recebe a confirmação.'
            : 'Pague o sinal e toque em “Já paguei” para o espaço conferir.'}
        </Text>
      </View>
      {deposit.disputed && !told ? (
        <ErrorText>
          Sinal não confirmado. Entre em contato com a clínica e envie o comprovante.
        </ErrorText>
      ) : null}
      {deposit.pix ? (
        <View
          style={{
            gap: 10,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: colors.line,
            padding: 16,
            backgroundColor: colors.card,
          }}
        >
          <Text selectable numberOfLines={3} style={[type.small, { color: colors.ink }]}>
            {deposit.pix.code}
          </Text>
          <Button
            label={copied === 'code' ? 'Código copiado!' : 'Copiar Pix copia e cola'}
            icon="copy"
            palette={palette}
            onPress={() => void copy(deposit.pix!.code, 'code')}
          />
          <Text selectable style={[type.small, { color: palette.muted }]}>
            {keyLabels[deposit.pix.keyType] ?? 'Chave'}:{' '}
            <Text style={{ fontFamily: fonts.bodyBold }}>{deposit.pix.key}</Text> ·{' '}
            {deposit.pix.holder}
          </Text>
          <Button
            label={copied === 'key' ? 'Chave copiada!' : 'Copiar só a chave'}
            variant="ghost"
            onPress={() => void copy(deposit.pix!.key, 'key')}
          />
        </View>
      ) : null}
      {reported ? null : (
        <Button
          label={busy ? 'Enviando…' : 'Já paguei'}
          variant="ghost"
          disabled={busy}
          onPress={async () => {
            setBusy(true)
            setProblem('')
            const failure = await onReport()
            setBusy(false)
            if (failure) return setProblem(failure)
            setTold(true)
            onReported?.()
          }}
        />
      )}
      <ErrorText>{problem}</ErrorText>
    </View>
  )
}
