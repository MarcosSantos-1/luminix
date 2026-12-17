'use client'

import { AppDialog } from './dialog'

/**
 * Shown right after "Já paguei" / "Já fiz o Pix": the space still has to check its statement and
 * confirm. One button, and the client goes back to the start screen.
 */
export function PixReportedDialog({
  open,
  kind,
  onDone,
}: {
  open: boolean
  kind: 'deposit' | 'gift'
  onDone: () => void
}) {
  return (
    <AppDialog
      open={open}
      tone="info"
      title="Aguardando a confirmação do espaço"
      onClose={onDone}
      primary={{ label: 'Ok, ir para o início', onPress: onDone }}
    >
      <p>
        {kind === 'deposit'
          ? 'Avisamos o espaço do seu sinal. Ele vai conferir o Pix no extrato e confirmar o seu horário.'
          : 'Avisamos o espaço do seu pagamento. Ele vai conferir o Pix no extrato e confirmar o presente.'}
      </p>
      <p>
        {kind === 'deposit'
          ? 'Você recebe a confirmação assim que isso acontecer.'
          : 'O link para enviar o presente aparece aqui assim que isso acontecer.'}
      </p>
    </AppDialog>
  )
}
