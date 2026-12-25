import { useRouter } from 'expo-router'
import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from '../store'
import { brand, colors, fonts, radius } from '../theme'
import { Icon, Press, type IconName } from './index'

/** Bottom sheet that asks before something that cannot be undone in one tap. */
export function ConfirmSheet({
  visible,
  icon = 'alert-circle',
  emoji,
  title,
  body,
  confirmLabel,
  tone = 'danger',
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  visible: boolean
  icon?: IconName
  emoji?: string
  title: string
  body?: string
  confirmLabel: string
  tone?: 'danger' | 'brand'
  busy?: boolean
  error?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const insets = useSafeAreaInsets()
  const strong = tone === 'danger' ? '#c4204f' : brand.pink
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: 'rgba(36,4,15,0.55)', justifyContent: 'flex-end' }}>
        <Pressable
          accessibilityLabel="Fechar"
          style={{ position: 'absolute', inset: 0 }}
          onPress={busy ? undefined : onCancel}
        />
        <View
          style={{
            backgroundColor: colors.card,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            padding: 24,
            paddingBottom: insets.bottom + 22,
            gap: 14,
          }}
        >
          <View
            style={{
              alignSelf: 'center',
              width: 42,
              height: 5,
              borderRadius: 3,
              backgroundColor: colors.line,
              marginBottom: 4,
            }}
          />
          <View
            style={{
              width: 58,
              height: 58,
              borderRadius: 29,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: brand.blush,
            }}
          >
            {emoji ? (
              <Text style={{ fontSize: 28, lineHeight: 34, textAlign: 'center' }}>{emoji}</Text>
            ) : (
              <Icon name={icon} size={26} color={strong} />
            )}
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.ink }}>
            {title}
          </Text>
          {body ? (
            <Text
              style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: '#5d5560' }}
            >
              {body}
            </Text>
          ) : null}
          {error ? (
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: strong }}>{error}</Text>
          ) : null}
          <Press
            onPress={onConfirm}
            disabled={busy}
            label={confirmLabel}
            style={{
              height: 54,
              marginTop: 6,
              borderRadius: radius.button,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: strong,
              opacity: busy ? 0.6 : 1,
            }}
          >
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: '#fff' }}>
              {busy ? 'Aguarde…' : confirmLabel}
            </Text>
          </Press>
          <Press
            onPress={onCancel}
            disabled={busy}
            label="Cancelar"
            style={{
              height: 52,
              borderRadius: radius.button,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1.5,
              borderColor: colors.line,
            }}
          >
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink }}>
              Cancelar
            </Text>
          </Press>
        </View>
      </View>
    </Modal>
  )
}

/**
 * Leaves the signed-in screens first, then ends the session: clearing the account while the tabs
 * are mounted made the tabs and the gate redirect into each other (max update depth).
 */
export function useSignOut() {
  const router = useRouter()
  const { signOut } = useStore()
  return () => {
    if (router.canDismiss()) router.dismissAll()
    router.replace('/entrar')
    setTimeout(signOut, 250)
  }
}
