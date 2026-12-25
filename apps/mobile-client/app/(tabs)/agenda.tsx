import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { formatMoney, visitLength, visitPrice } from '../../src/api'
import {
  addDays,
  clockOf,
  dateLabel,
  dayKey,
  monthLong,
  parseDay,
  weekdayShort,
} from '../../src/format'
import {
  cancelLoss,
  cancelMoneyNote,
  deadlineText,
  noticeText,
  type CancelPreview,
} from '../../src/cancel-note'
import {
  awaitsPresence,
  displayStatus,
  fetchCancelPreview,
  useStore,
  type Appointment,
} from '../../src/store'
import { deepFill, colors, fonts, radius, shadow } from '../../src/theme'
import { Button, Enter, Icon, Press, Lines, type } from '../../src/ui'
import { AppDialog, DialogRule, PixReportedDialog } from '../../src/ui/dialog'
import { PixDeposit } from '../../src/ui/pix-deposit'
import { EmptyState, StatusBadge, TabPage, usePalette } from '../../src/ui/space'

/** What is missing or was done about the money, after the time in the list. */
function moneyTag(item: Appointment) {
  if (displayStatus(item) === 'cancelled' && item.onlinePayment?.status !== 'refunded') return ''
  if (item.deposit?.status === 'awaiting')
    return item.deposit.disputed ? ' · sinal não confirmado' : ' · falta o sinal'
  if (item.deposit?.status === 'reported') return ' · sinal em conferência'
  const online = item.onlinePayment
  if (online?.status === 'awaiting' && online.dueAt) return ` · pague até ${clockOf(online.dueAt)}`
  if (online?.status === 'paid')
    return online.kind === 'deposit' ? ' · sinal pago' : ' · pago pelo app'
  if (online?.status === 'refunded') return ' · valor devolvido'
  return ''
}

export default function Agenda() {
  const router = useRouter()
  const palette = usePalette()
  const {
    space,
    appointments,
    policy,
    cancel,
    confirmPresence,
    appointmentAction,
    answerHomeProposal,
  } = useStore()
  const today = useMemo(() => new Date(), [])
  const [selected, setSelected] = useState(() => dayKey(today))
  const [openItem, setOpen] = useState<Appointment | null>(null)
  // The sheet follows the visit: a deposit or a presence confirmed while it is open shows.
  const open = openItem && (appointments?.find((row) => row.id === openItem.id) ?? openItem)
  const [reported, setReported] = useState(false)
  const [calendarView, setCalendarView] = useState<'week' | 'month'>('week')
  const [cursor, setCursor] = useState(today)
  const { horario } = useLocalSearchParams<{ horario?: string }>()
  const openedLink = useRef<string | null>(null)
  useEffect(() => {
    if (!horario) {
      openedLink.current = null
      return
    }
    if (openedLink.current === horario) return
    const item = appointments?.find((row) => row.id === horario)
    if (item) {
      openedLink.current = horario
      setOpen(item)
      setAsking(false)
      setSelected(item.start.slice(0, 10))
      setCursor(parseDay(item.start.slice(0, 10)))
      setError('')
    }
  }, [horario, appointments])
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  // What canceling does with the money, asked when she taps cancel. Undefined: still checking.
  const [money, setMoney] = useState<{ id: string; preview: CancelPreview | null }>()
  const askingId = asking ? open?.id : undefined
  const slug = space?.summary.slug
  useEffect(() => {
    if (!askingId || !slug) return
    let live = true
    setMoney(undefined)
    fetchCancelPreview(slug, askingId)
      .catch(() => null)
      .then((preview) => live && setMoney({ id: askingId, preview }))
    return () => {
      live = false
    }
  }, [askingId, slug])

  const list = useMemo(
    () => [...(appointments ?? [])].sort((a, b) => a.start.localeCompare(b.start)),
    [appointments],
  )
  const busyDays = useMemo(
    () =>
      new Set(
        list
          .filter((item) => displayStatus(item) !== 'cancelled')
          .map((item) => item.start.slice(0, 10)),
      ),
    [list],
  )
  const firstOfMonth = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const first =
    calendarView === 'week'
      ? addDays(cursor, -cursor.getDay())
      : addDays(firstOfMonth, -firstOfMonth.getDay())
  const count =
    calendarView === 'week'
      ? 7
      : Math.ceil(
          (firstOfMonth.getDay() +
            new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()) /
            7,
        ) * 7
  const days = Array.from({ length: count }, (_, index) => addDays(first, index))
  const move = (direction: number) =>
    setCursor(
      calendarView === 'week'
        ? addDays(cursor, direction * 7)
        : new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1),
    )
  if (!space) return null

  const dayItems = list.filter((item) => item.start.startsWith(selected))
  const upcoming = list.filter(
    (item) =>
      ['confirmed', 'requested'].includes(displayStatus(item)) && !item.start.startsWith(selected),
  )
  // Visits the space booked that wait for her "vou, sim" (ADR-043).
  const toConfirm = list.filter((item) => awaitsPresence(item))
  const preview = open && money?.id === open.id ? money.preview : undefined
  const loss = cancelLoss(preview)
  const canChange = open && ['confirmed', 'requested'].includes(displayStatus(open))
  const closeOpen = () => {
    setOpen(null)
    if (horario) router.setParams({ horario: undefined })
  }

  return (
    <TabPage
      title={selected === dayKey(today) ? 'Hoje' : dateLabel(selected).split(',')[1].trim()}
      kicker={`${monthLong(parseDay(selected))[0].toUpperCase()}${monthLong(parseDay(selected)).slice(1)} · ${space.summary.name}`}
      action={
        <Press
          onPress={() => router.push('/servicos')}
          label="Novo agendamento"
          style={{
            width: 46,
            height: 46,
            borderRadius: 16,
            ...deepFill(palette),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="plus" size={20} color="#fff" />
        </Press>
      }
    >
      {toConfirm.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 16,
            borderRadius: 22,
            backgroundColor: '#b45309',
          }}
        >
          <Icon name="bell" size={20} color="#fff" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.strong, { color: '#fff' }]}>
              {toConfirm.length === 1
                ? 'O espaço marcou um horário para você'
                : `O espaço marcou ${toConfirm.length} horários para você`}
            </Text>
            <Text style={[type.small, { color: '#fff' }]}>
              Confirme se você vai, para o espaço se organizar.
            </Text>
          </View>
          <Press
            onPress={() => {
              const day = toConfirm[0].start.slice(0, 10)
              setSelected(day)
              setCursor(parseDay(day))
              setError('')
              setAsking(false)
              setOpen(toConfirm[0])
            }}
            label="Ver horário para confirmar"
            style={{
              paddingHorizontal: 16,
              paddingVertical: 10,
              borderRadius: 12,
              backgroundColor: '#fff',
            }}
          >
            <Text style={{ fontFamily: fonts.bodyBold, color: '#8a3f06' }}>Ver</Text>
          </Press>
        </View>
      )}
      <View
        style={[{ backgroundColor: colors.card, borderRadius: 24, padding: 14, gap: 12 }, shadow]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Press
            onPress={() => move(-1)}
            label="Anterior"
            style={{
              width: 38,
              height: 38,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 13,
              backgroundColor: colors.bg,
            }}
          >
            <Icon name="chevron-left" size={19} color={colors.ink} />
          </Press>
          <Text
            style={[type.strong, { flex: 1, textAlign: 'center', textTransform: 'capitalize' }]}
          >
            {monthLong(cursor)} {cursor.getFullYear()}
          </Text>
          <Press
            onPress={() => move(1)}
            label="Próximo"
            style={{
              width: 38,
              height: 38,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 13,
              backgroundColor: colors.bg,
            }}
          >
            <Icon name="chevron-right" size={19} color={colors.ink} />
          </Press>
          <Press
            onPress={() => setCalendarView(calendarView === 'week' ? 'month' : 'week')}
            label={calendarView === 'week' ? 'Ver mês inteiro' : 'Ver só a semana'}
            style={{
              width: 38,
              height: 38,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 13,
              ...deepFill(palette),
            }}
          >
            <Icon name={calendarView === 'week' ? 'calendar' : 'menu'} size={18} color="#fff" />
          </Press>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((label, i) => (
            <Text
              key={i}
              style={[type.small, { width: '14.2857%', textAlign: 'center', color: palette.muted }]}
            >
              {label}
            </Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {days.map((date) => {
            const key = dayKey(date)
            const active = key === selected
            const outside = calendarView === 'month' && date.getMonth() !== cursor.getMonth()
            return (
              <Press
                key={key}
                onPress={() => {
                  setSelected(key)
                  if (outside) setCursor(date)
                }}
                selected={active}
                label={dateLabel(key)}
                outerStyle={{ width: '14.2857%' }}
                style={{
                  height: 45,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 13,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active
                      ? palette.deep
                      : key === dayKey(today)
                        ? palette.light
                        : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.bodySemi,
                      color: active ? '#fff' : outside ? '#b5adb2' : colors.ink,
                    }}
                  >
                    {date.getDate()}
                  </Text>
                  {busyDays.has(key) && (
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 4,
                        width: 4,
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: active ? '#fff' : palette.accent,
                      }}
                    />
                  )}
                </View>
              </Press>
            )
          })}
        </View>
      </View>

      {appointments === null ? (
        <View
          style={{ height: 120, borderRadius: 24, backgroundColor: palette.light, opacity: 0.6 }}
        />
      ) : dayItems.length ? (
        <View style={{ gap: 12 }}>
          {dayItems.map((item, index) => {
            const dark = index === 0 && displayStatus(item) !== 'cancelled'
            return (
              <Enter key={item.id} delay={index * 70} style={{ flexDirection: 'row', gap: 14 }}>
                <View style={{ alignItems: 'center', width: 18 }}>
                  <View
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 8,
                      borderWidth: 2,
                      borderColor: colors.ink,
                      backgroundColor: dark ? colors.ink : colors.bg,
                      marginTop: 18,
                    }}
                  />
                  {index < dayItems.length - 1 && (
                    <View
                      style={{ flex: 1, width: 2, backgroundColor: colors.ink, opacity: 0.8 }}
                    />
                  )}
                </View>
                <Press
                  outerStyle={{ flex: 1, minWidth: 0 }}
                  onPress={() => {
                    setError('')
                    setOpen(item)
                    setAsking(false)
                  }}
                  style={{
                    flex: 1,
                    padding: dark ? 20 : 16,
                    borderRadius: 24,
                    gap: 6,
                    overflow: 'hidden',
                    backgroundColor: dark ? palette.deep : colors.card,
                  }}
                >
                  {dark && <Lines />}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                    <Text
                      style={[
                        type.h2,
                        { fontSize: 19, flex: 1, color: dark ? '#fff' : colors.ink },
                      ]}
                    >
                      {item.serviceName}
                    </Text>
                    <Text
                      style={{
                        fontFamily: fonts.bodySemi,
                        fontSize: 14,
                        color: dark ? '#fff' : colors.ink,
                      }}
                    >
                      {item.start.slice(11, 16)}
                    </Text>
                  </View>
                  <Text
                    style={[type.small, { color: dark ? 'rgba(255,255,255,0.75)' : palette.muted }]}
                  >
                    {visitLength(item)}
                    {item.professionalName ? ` · com ${item.professionalName}` : ''}
                    {moneyTag(item)}
                  </Text>
                  {visitPrice(item) && (
                    <Text style={[type.small, { color: dark ? '#fff' : colors.ink }]}>
                      {visitPrice(item)}
                    </Text>
                  )}
                  <StatusBadge appointment={item} />
                </Press>
              </Enter>
            )
          })}
        </View>
      ) : (
        <Text style={[type.body, { color: palette.muted }]}>Nada marcado neste dia.</Text>
      )}

      <Text style={[type.h2, { marginTop: 8 }]}>Próximos</Text>
      {upcoming.length ? (
        upcoming.map((item) => (
          <Press
            key={item.id}
            onPress={() => {
              setError('')
              setOpen(item)
              setAsking(false)
            }}
            style={[
              {
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 14,
                borderRadius: 20,
                backgroundColor: colors.card,
              },
              shadow,
            ]}
          >
            <View
              style={{
                width: 50,
                paddingVertical: 7,
                borderRadius: 15,
                backgroundColor: palette.light,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.display, fontSize: 19, color: palette.deep }}>
                {item.start.slice(8, 10)}
              </Text>
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: palette.deep }}>
                {weekdayShort(parseDay(item.start))}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.strong} numberOfLines={1}>
                {item.serviceName}
              </Text>
              <Text style={[type.small, { color: palette.muted }]}>
                {item.start.slice(11, 16)} · {visitLength(item)}
                {moneyTag(item)}
              </Text>
            </View>
            <StatusBadge appointment={item} />
          </Press>
        ))
      ) : (
        <EmptyState
          icon="calendar"
          title="Sem horários pela frente"
          body="Toque no + para marcar o próximo."
        />
      )}

      <Modal visible={Boolean(open)} transparent animationType="slide" onRequestClose={closeOpen}>
        <View style={{ flex: 1 }}>
          <View
            style={{ flex: 1, backgroundColor: 'rgba(15,15,20,0.5)', justifyContent: 'flex-end' }}
          >
            {/* Behind the sheet, not around it: a pressable parent holds the drag and nothing scrolls. */}
            <Pressable
              accessibilityLabel="Fechar"
              style={{ position: 'absolute', inset: 0 }}
              onPress={closeOpen}
            />
            {open && (
              <View
                style={{
                  backgroundColor: colors.bg,
                  borderTopLeftRadius: 30,
                  borderTopRightRadius: 30,
                  maxHeight: '90%',
                  paddingTop: 14,
                }}
              >
                <View
                  style={{
                    alignSelf: 'center',
                    width: 40,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: colors.line,
                  }}
                />
                <ScrollView
                  style={{ flexGrow: 0 }}
                  contentContainerStyle={{
                    padding: 22,
                    paddingTop: 14,
                    paddingBottom: 40,
                    gap: 14,
                  }}
                >
                  <Text style={type.h2}>{open.serviceName}</Text>
                  <StatusBadge appointment={open} />
                  {[
                    ['Quando', `${dateLabel(open.start)} às ${open.start.slice(11, 16)}`],
                    open.endsAt
                      ? ['Termina', `às ${open.endsAt}, com pausa no intervalo`]
                      : ['Duração', visitLength(open)],
                    ...(open.atHome ? [['Onde', `Em casa · ${open.homeAddress}`]] : []),
                    ...(open.professionalName ? [['Com', open.professionalName]] : []),
                    ...(displayStatus(open) === 'cancelled' && open.cancelReason
                      ? [[open.canceledBySpace ? 'Recado do espaço' : 'Motivo', open.cancelReason]]
                      : []),
                    ...(open.packageName
                      ? [['Pacote', open.packageName]]
                      : visitPrice(open)
                        ? [
                            [
                              open.priceType === 'fixed' || open.priceAgreed
                                ? 'Valor combinado'
                                : 'Valor',
                              visitPrice(open)!,
                            ],
                          ]
                        : []),
                  ].map(([label, value]) => (
                    <View
                      key={label}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        paddingTop: 12,
                        borderTopWidth: 1,
                        borderTopColor: colors.line,
                      }}
                    >
                      <Text style={[type.body, { color: palette.muted }]}>{label}</Text>
                      <Text style={[type.strong, { flexShrink: 1, textAlign: 'right' }]}>
                        {value}
                      </Text>
                    </View>
                  ))}
                  {policy?.instructions ? (
                    <Text style={[type.small, { color: palette.muted }]}>
                      {policy.instructions}
                    </Text>
                  ) : null}
                  {error ? (
                    <Text style={[type.small, { color: colors.danger }]}>{error}</Text>
                  ) : null}
                  {open.deposit && displayStatus(open) !== 'done' && (
                    <PixDeposit
                      key={open.id}
                      deposit={open.deposit}
                      onReport={() => appointmentAction(open.id, 'deposit-paid')}
                      onReported={() => setReported(true)}
                    />
                  )}
                  {open.onlinePayment?.status === 'paid' && (
                    <View
                      style={{ gap: 3, padding: 14, borderRadius: 18, backgroundColor: '#1a7a4a' }}
                    >
                      <Text style={[type.strong, { color: '#fff' }]}>
                        {open.onlinePayment.kind === 'deposit'
                          ? `Sinal de ${formatMoney(open.onlinePayment.amountCents ?? 0)} pago pelo app`
                          : 'Pago pelo app'}
                      </Text>
                      {open.onlinePayment.kind === 'deposit' &&
                        open.priceCents > open.paidCents && (
                          <Text style={[type.small, { color: '#fff' }]}>
                            Falta
                            {open.priceType === 'from' && !open.priceAgreed
                              ? ' a partir de'
                              : ''}{' '}
                            {formatMoney(open.priceCents - open.paidCents)}, pago no espaço no dia.
                          </Text>
                        )}
                      {canChange && (
                        <Text style={[type.small, { color: '#fff' }]}>
                          Se cancelar dentro do prazo, o valor pago volta para você.
                        </Text>
                      )}
                    </View>
                  )}
                  {open.onlinePayment?.status === 'refunded' && (
                    <Text style={[type.small, { color: palette.muted }]}>
                      Valor devolvido. No Pix volta na hora; no cartão, em alguns dias.
                    </Text>
                  )}
                  {open.onlinePayment?.status === 'awaiting' && (
                    <Text style={type.body}>
                      Falta pagar para garantir o horário
                      {open.onlinePayment.dueAt
                        ? ` (até ${clockOf(open.onlinePayment.dueAt)})`
                        : ''}
                      .
                    </Text>
                  )}
                  {open.onlinePayment?.status === 'awaiting' && (
                    <Button
                      label="Pagar agora"
                      palette={palette}
                      disabled={busy}
                      onPress={async () => {
                        setBusy(true)
                        const failure = await appointmentAction(open.id, 'payment')
                        setBusy(false)
                        if (failure) setError(failure)
                      }}
                    />
                  )}
                  {open.proposedStart && displayStatus(open) !== 'cancelled' ? (
                    <View
                      style={{ gap: 10, padding: 14, borderRadius: 18, backgroundColor: '#fff4dc' }}
                    >
                      <Text style={[type.body, { color: '#6b4806' }]}>
                        🏠 O espaço sugeriu outro horário:{' '}
                        <Text style={{ fontFamily: fonts.bodyBold }}>
                          {dateLabel(open.proposedStart)} às {open.proposedStart.slice(11, 16)}
                        </Text>
                        . Se aceitar, seu atendimento passa para esse horário, já aprovado.
                      </Text>
                      <Button
                        label="Aceitar novo horário"
                        palette={palette}
                        disabled={busy}
                        onPress={async () => {
                          setBusy(true)
                          const failure = await answerHomeProposal(open.id, true)
                          setBusy(false)
                          if (failure) return setError(failure)
                          closeOpen()
                        }}
                      />
                      <Button
                        label="Recusar"
                        variant="ghost"
                        disabled={busy}
                        onPress={async () => {
                          setBusy(true)
                          const failure = await answerHomeProposal(open.id, false)
                          setBusy(false)
                          if (failure) return setError(failure)
                          closeOpen()
                        }}
                      />
                    </View>
                  ) : null}
                  {open.atHome && displayStatus(open) === 'requested' ? (
                    <Text style={[type.small, { color: palette.muted }]}>
                      Aguardando o espaço aprovar. O pagamento é feito só depois da aprovação, no
                      dia do atendimento.
                    </Text>
                  ) : null}
                  {canChange ? (
                    <>
                      {awaitsPresence(open) && (
                        <View
                          style={{
                            gap: 10,
                            padding: 14,
                            borderRadius: 18,
                            backgroundColor: colors.card,
                          }}
                        >
                          <Text style={type.body}>
                            <Text style={{ fontFamily: fonts.bodyBold }}>
                              O espaço marcou este horário para você.
                            </Text>{' '}
                            Confirme se você vai.
                          </Text>
                          <Button
                            label="Vou, sim"
                            icon="check"
                            palette={palette}
                            disabled={busy}
                            onPress={async () => {
                              setBusy(true)
                              const failure = await confirmPresence(open.id)
                              setBusy(false)
                              if (failure) return setError(failure)
                              closeOpen()
                            }}
                          />
                        </View>
                      )}
                      <Button
                        label="Remarcar"
                        palette={palette}
                        onPress={() => {
                          const id = open.id
                          closeOpen()
                          router.push(`/agendar?remarcar=${id}`)
                        }}
                      />
                      <Press
                        onPress={() => setAsking(true)}
                        label="Cancelar horário"
                        style={{
                          height: 54,
                          borderRadius: 18,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          borderWidth: 1.5,
                          borderColor: 'rgba(196,32,79,0.35)',
                        }}
                      >
                        <Icon name="x-circle" size={18} color="#c4204f" />
                        <Text style={[type.strong, { color: '#c4204f' }]}>Cancelar horário</Text>
                      </Press>
                    </>
                  ) : (
                    <Button
                      label="Agendar de novo"
                      palette={palette}
                      onPress={() => {
                        const id = open.serviceId
                        closeOpen()
                        router.push(`/agendar?servico=${id}`)
                      }}
                    />
                  )}
                </ScrollView>
              </View>
            )}
          </View>
          {/* Drawn inside this window: iOS drops a second Modal over an open one. */}
          {open && (
            <AppDialog
              inline
              open={asking && Boolean(canChange)}
              tone={loss > 0 ? 'danger' : preview?.late ? 'warning' : 'info'}
              title={
                loss > 0
                  ? 'Você vai perder o sinal'
                  : preview?.late
                    ? 'O prazo para cancelar já passou'
                    : 'Cancelar este horário?'
              }
              busy={busy}
              onClose={() => setAsking(false)}
              secondary={{ label: 'Manter horário', onPress: () => setAsking(false) }}
              primary={{
                label: busy
                  ? 'Cancelando…'
                  : loss > 0
                    ? `Cancelar e perder ${formatMoney(loss)}`
                    : 'Sim, cancelar',
                disabled: preview === undefined || preview?.closed === true,
                onPress: async () => {
                  setBusy(true)
                  const failure = await cancel(open.id)
                  setBusy(false)
                  setAsking(false)
                  if (failure) return setError(failure)
                  const refund =
                    preview?.pixState && preview.pixState !== 'awaiting'
                      ? (preview.pixReturnCents ?? 0) > 0
                      : false
                  closeOpen()
                  if (refund)
                    setTimeout(
                      () =>
                        Alert.alert(
                          'Horário cancelado',
                          'O espaço vai estornar o seu valor por Pix. Em caso de dúvidas, entre em contato com o espaço.',
                        ),
                      400,
                    )
                },
              }}
            >
              {preview === undefined ? (
                <Text style={type.body}>Conferindo o valor…</Text>
              ) : (
                <>
                  {preview?.deadlineAt ? (
                    <DialogRule label="Prazo para cancelar sem custo" loss={preview.late}>
                      {preview.late ? 'Venceu em' : 'Até'} {deadlineText(preview.deadlineAt)} (
                      {noticeText(preview.noticeMinutes ?? 0)} do horário).
                    </DialogRule>
                  ) : null}
                  <DialogRule label="O que acontece com o valor pago" loss={loss > 0}>
                    {cancelMoneyNote(preview, formatMoney) ??
                      'O espaço é avisado e o horário volta a ficar livre.'}
                  </DialogRule>
                </>
              )}
            </AppDialog>
          )}
          <PixReportedDialog
            inline
            open={reported}
            kind="deposit"
            onDone={() => {
              setReported(false)
              closeOpen()
              setTimeout(() => router.push('/(tabs)'), 280)
            }}
          />
        </View>
      </Modal>
      <View style={{ height: radius.card }} />
    </TabPage>
  )
}
