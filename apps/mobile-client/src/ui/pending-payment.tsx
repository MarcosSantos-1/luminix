import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { useStore } from '../store'
import { paletteFor } from '../theme'
import { Button, Press, type } from './index'

export function PendingPayment() {
  const router = useRouter()
  const { appointments, space, appointmentAction, refreshNotices } = useStore()
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const held = appointments
    ?.filter((item) => item.onlinePayment?.status === 'awaiting' && item.onlinePayment.dueAt)
    .sort((a, b) => a.onlinePayment!.dueAt!.localeCompare(b.onlinePayment!.dueAt!))[0]
  const deadline = held?.onlinePayment?.dueAt
  useEffect(() => {
    if (!deadline) return
    const due = Date.parse(deadline)
    if (due <= Date.now()) return
    const timer = setInterval(() => {
      const clock = Date.now()
      setNow(clock)
      if (clock >= due) {
        clearInterval(timer)
        refreshNotices()
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [deadline, refreshNotices])
  if (!held || !deadline) return null
  const left = Math.ceil((Date.parse(deadline) - now) / 1000)
  if (left <= 0) return null
  const palette = paletteFor(space?.summary.theme)
  return (
    <View style={{ backgroundColor: palette.light, padding: 16, borderRadius: 20, gap: 8 }}>
      <Text style={type.strong}>Horário guardado para você</Text>
      <Text style={type.body}>
        {held.serviceName} · {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
      </Text>
      <Button
        label="Voltar ao pagamento"
        palette={palette}
        disabled={busy}
        onPress={async () => {
          setBusy(true)
          const failure = await appointmentAction(held.id, 'payment')
          setBusy(false)
          if (failure) Alert.alert('Pagamento', failure)
        }}
      />
      <Press
        label="Ver horário"
        onPress={() => router.push(`/agenda?horario=${encodeURIComponent(held.id)}`)}
      >
        <Text style={type.strong}>Ver horário</Text>
      </Press>
    </View>
  )
}
