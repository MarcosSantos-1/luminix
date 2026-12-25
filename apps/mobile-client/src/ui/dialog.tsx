import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { brand, colors, fonts, radius } from '../theme'
import { Icon, Press, type } from './index'

export type DialogTone = 'info' | 'warning' | 'danger'

const tones = {
  info: { color: brand.pink, icon: 'info' },
  warning: { color: '#b45309', icon: 'alert-circle' },
  danger: { color: '#c4204f', icon: 'alert-triangle' },
} as const

type Action = { label: string; onPress: () => void; disabled?: boolean }

/**
 * The same confirmation window as the site: over the screen, impossible to miss. `danger` is for
 * what loses money or cannot be undone. The backdrop chooses the safe answer.
 *
 * `inline` draws it inside a `Modal` that is already open: iOS silently drops a second one.
 */
export function AppDialog({
  open,
  tone = 'info',
  title,
  children,
  primary,
  secondary,
  busy = false,
  inline = false,
  onClose,
}: {
  open: boolean
  tone?: DialogTone
  title: string
  children: ReactNode
  /** The answer that goes ahead (cancel, confirm). */
  primary: Action
  /** The safe way out (keep, go back). */
  secondary?: Action
  busy?: boolean
  inline?: boolean
  onClose: () => void
}) {
  if (inline && !open) return null
  const { color, icon } = tones[tone]
  const close = busy ? undefined : onClose
  const window = (
    <View
      style={[
        { justifyContent: 'center', padding: 22, backgroundColor: 'rgba(36,4,15,0.6)' },
        inline ? { position: 'absolute', inset: 0 } : { flex: 1 },
      ]}
    >
      {/* Behind the sheet, not around it: a pressable parent holds the drag and nothing scrolls. */}
      <Pressable
        accessibilityLabel="Fechar"
        style={{ position: 'absolute', inset: 0 }}
        onPress={close}
      />
      <View
        accessibilityViewIsModal
        style={{
          maxHeight: '88%',
          padding: 22,
          gap: 14,
          borderRadius: 28,
          backgroundColor: colors.card,
        }}
      >
        <View
          style={{
            width: 54,
            height: 54,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color,
          }}
        >
          <Icon name={icon} size={26} color="#fff" />
        </View>
        <Text accessibilityRole="header" style={type.h2}>
          {title}
        </Text>
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12 }} bounces={false}>
          {children}
        </ScrollView>
        <View style={{ gap: 10, marginTop: 4 }}>
          <Press
            onPress={primary.onPress}
            disabled={busy || primary.disabled}
            label={primary.label}
            style={{
              minHeight: 54,
              paddingHorizontal: 16,
              borderRadius: radius.button,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: color,
            }}
          >
            <Text
              style={{
                fontFamily: fonts.bodyBold,
                fontSize: 16,
                color: '#fff',
                textAlign: 'center',
              }}
            >
              {primary.label}
            </Text>
          </Press>
          {secondary && (
            <Press
              onPress={secondary.onPress}
              disabled={busy || secondary.disabled}
              label={secondary.label}
              style={{
                minHeight: 52,
                paddingHorizontal: 16,
                borderRadius: radius.button,
                borderWidth: 1.5,
                borderColor: colors.line,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink }}>
                {secondary.label}
              </Text>
            </Press>
          )}
        </View>
      </View>
    </View>
  )
  if (inline) return window
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      {window}
    </Modal>
  )
}

/** One rule of the dialog: what it is about, then what it says. `loss` is money she loses. */
export function DialogRule({
  label,
  loss,
  children,
}: {
  label: string
  loss?: boolean
  children: ReactNode
}) {
  return (
    <View
      style={{
        gap: 2,
        paddingLeft: 12,
        borderLeftWidth: 3,
        borderLeftColor: loss ? '#c4204f' : colors.line,
      }}
    >
      <Text
        style={{ fontFamily: fonts.bodyBold, fontSize: 12.5, color: loss ? '#c4204f' : '#6d6570' }}
      >
        {label}
      </Text>
      <Text style={[type.body, { fontSize: 15 }]}>{children}</Text>
    </View>
  )
}

/**
 * Right after "Já paguei" / "Já fiz o Pix": the space still has to check its statement. One
 * button, and she goes back to the start.
 */
export function PixReportedDialog({
  open,
  kind,
  inline,
  onDone,
}: {
  open: boolean
  kind: 'deposit' | 'gift'
  inline?: boolean
  onDone: () => void
}) {
  return (
    <AppDialog
      open={open}
      inline={inline}
      title="Aguardando a confirmação do espaço"
      onClose={onDone}
      primary={{ label: 'Ok, ir para o início', onPress: onDone }}
    >
      <Text style={type.body}>
        {kind === 'deposit'
          ? 'Avisamos o espaço do seu sinal. Ele vai conferir o Pix no extrato e confirmar o seu horário.'
          : 'Avisamos o espaço do seu pagamento. Ele vai conferir o Pix no extrato e confirmar o presente.'}
      </Text>
      <Text style={type.body}>
        {kind === 'deposit'
          ? 'Você recebe a confirmação assim que isso acontecer.'
          : 'O link para enviar o presente aparece aqui assim que isso acontecer.'}
      </Text>
    </AppDialog>
  )
}
