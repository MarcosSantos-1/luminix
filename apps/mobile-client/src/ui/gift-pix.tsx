import { useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { copyText } from '../clipboard'
import { reportGiftPix, type Gift } from '../store'
import { colors, fonts } from '../theme'
import { PixReportedDialog } from './dialog'
import { Button, ErrorText, Icon, Press, type } from './index'
import { money, usePalette } from './space'

/** What a gift is waiting for, in words. */
export const giftStatus: Record<Gift['status'], string> = {
  awaiting: 'Aguardando pagamento',
  ready: 'Pronto para enviar',
  claimed: 'Resgatado',
  kept: 'Ficou com você',
  unclaimed: 'Ninguém resgatou',
  expired: 'Pagamento não concluído',
}
export const giftStatusText = (gift: Gift) =>
  gift.directPix?.disputed
    ? 'Presente não confirmado'
    : gift.directPix?.reported
      ? 'Aguardando o espaço'
      : giftStatus[gift.status]

export function giftShareText(gift: Gift, spaceName: string) {
  const name = gift.recipientName.split(' ')[0]
  return `${name}, tenho um presente para você: ${gift.packageName} no ${spaceName}. Abra o link para ver e resgatar: ${gift.url}`
}

export function sendGiftByWhatsapp(gift: Gift, spaceName: string) {
  const text = encodeURIComponent(giftShareText(gift, spaceName))
  return Linking.openURL(`whatsapp://send?text=${text}`).catch(() =>
    Linking.openURL(`https://wa.me/?text=${text}`),
  )
}

/**
 * A gift paid by Pix straight to the space (ADR-049): the code to copy, and "Já fiz o Pix", which
 * warns the space to check its bank.
 */
export function GiftPix({
  slug,
  gift,
  onReported,
}: {
  slug: string
  gift: Gift
  /** Runs when she closes the notice: the space was told. */
  onReported: () => void
}) {
  const palette = usePalette()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [informed, setInformed] = useState(false)
  const [problem, setProblem] = useState('')
  const direct = gift.directPix
  if (!direct) return null
  const waiting = direct.reported && !direct.disputed
  const pix = direct.pix
  const phone = direct.contactPhone?.replace(/\D/g, '')

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Icon
          name={direct.disputed ? 'alert-circle' : 'clock'}
          size={16}
          color={direct.disputed ? colors.danger : palette.deep}
        />
        <Text
          style={[type.small, { flex: 1, color: direct.disputed ? colors.danger : colors.ink }]}
        >
          {direct.disputed
            ? 'Presente não confirmado. Entre em contato com a clínica e envie o comprovante.'
            : waiting
              ? 'O espaço vai conferir o pagamento. Depois disso, o link para enviar aparece.'
              : `Pague ${money(gift.amountCents)} por Pix${pix ? ` para ${pix.holder}` : ''} e toque em “Já fiz o Pix”.`}
        </Text>
      </View>
      {!waiting && pix && (
        <>
          <Text
            selectable
            numberOfLines={3}
            style={[
              type.small,
              { padding: 12, borderRadius: 14, backgroundColor: colors.bg, color: colors.ink },
            ]}
          >
            {pix.code}
          </Text>
          <Button
            label={copied ? 'Código copiado!' : 'Copiar código Pix'}
            icon="copy"
            palette={palette}
            onPress={() =>
              void copyText(pix.code).then((done) => {
                setCopied(done)
                setProblem(done ? '' : 'Não deu para copiar. Toque e segure o código para copiar.')
              })
            }
          />
          <Text selectable style={[type.small, { color: palette.muted }]}>
            Chave Pix: {pix.key}
          </Text>
          <Button
            label={busy ? 'Enviando…' : 'Já fiz o Pix'}
            variant="ghost"
            disabled={busy}
            onPress={async () => {
              setBusy(true)
              setProblem('')
              const result = await reportGiftPix(slug, gift.id)
              setBusy(false)
              if (result.error) return setProblem(result.error)
              setInformed(true)
            }}
          />
        </>
      )}
      <ErrorText>{problem}</ErrorText>
      {phone ? (
        <Press
          onPress={() => {
            const text = `Oi! Paguei um presente de ${money(gift.amountCents)} por Pix (${gift.packageName}, para ${gift.recipientName}). Pode confirmar?`
            void Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`).catch(
              () => setProblem('Não foi possível abrir o WhatsApp.'),
            )
          }}
          label="Falar com o espaço"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }}
        >
          <Icon name="message-circle" size={16} color={palette.deep} />
          <Text style={{ fontFamily: fonts.bodyBold, color: palette.deep }}>
            Falar com o espaço
          </Text>
        </Press>
      ) : null}
      <PixReportedDialog
        open={informed}
        kind="gift"
        onDone={() => {
          setInformed(false)
          // The window closes first: iOS drops a screen change under a closing one.
          setTimeout(onReported, 280)
        }}
      />
    </View>
  )
}
