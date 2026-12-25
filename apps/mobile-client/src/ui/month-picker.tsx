import { useState } from 'react'
import { Text, View } from 'react-native'
import { addDays, dateLabel, dayKey, monthLong, parseDay } from '../format'
import { colors, fonts, shadow, type Palette } from '../theme'
import { Icon, Press, type } from './index'

const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const monthOf = (value: string) => value.slice(0, 7)
const CELL = '14.2857%'

/** Month calendar of the booking: only the days the space opens can be picked. */
export function MonthPicker({
  days,
  start,
  lastDate,
  palette,
  onPick,
}: {
  /** Undefined while the open days load. */
  days: string[] | undefined
  /** Month shown first (the day she had picked). */
  start?: string | null
  lastDate?: string
  palette: Palette
  onPick: (day: string) => void
}) {
  const [month, setMonth] = useState<string | null>(start ? monthOf(start) : null)
  const today = dayKey(new Date())
  const shown = month ?? monthOf(days?.[0] ?? today)
  const first = parseDay(`${shown}-01`)
  const lead = first.getDay()
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const cells = Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, index) =>
    index < lead || index >= lead + length ? null : addDays(first, index - lead),
  )
  const open = new Set(days)
  const move = (direction: 1 | -1) =>
    setMonth(monthOf(dayKey(new Date(first.getFullYear(), first.getMonth() + direction, 1))))
  const arrow = (direction: 1 | -1, disabled: boolean) => (
    <Press
      onPress={() => move(direction)}
      disabled={disabled}
      label={direction < 0 ? 'Mês anterior' : 'Próximo mês'}
      style={{
        width: 42,
        height: 42,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.bg,
      }}
    >
      <Icon name={direction < 0 ? 'chevron-left' : 'chevron-right'} size={19} color={colors.ink} />
    </Press>
  )
  return (
    <View
      style={[{ gap: 10, padding: 14, borderRadius: 24, backgroundColor: colors.card }, shadow]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {arrow(-1, shown <= monthOf(days?.[0] ?? today))}
        <Text style={[type.strong, { flex: 1, textAlign: 'center', textTransform: 'capitalize' }]}>
          {monthLong(first)} {first.getFullYear()}
        </Text>
        {arrow(1, shown >= monthOf(days?.[days.length - 1] ?? today))}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {weekdays.map((label) => (
          <Text
            key={label}
            style={[type.small, { width: CELL, textAlign: 'center', color: palette.muted }]}
          >
            {label}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((date, index) => {
          if (!date) return <View key={`blank-${index}`} style={{ width: CELL, height: 46 }} />
          const value = dayKey(date)
          const free = open.has(value)
          return (
            <Press
              key={value}
              onPress={() => onPick(value)}
              disabled={!free}
              label={`${dateLabel(value)}${free ? '' : ', sem atendimento'}`}
              outerStyle={{ width: CELL }}
              style={{ height: 46, alignItems: 'center', justifyContent: 'center' }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: free ? palette.light : 'transparent',
                  borderWidth: value === today ? 1.5 : 0,
                  borderColor: palette.accent,
                }}
              >
                <Text
                  style={{
                    fontFamily: free ? fonts.bodyBold : fonts.body,
                    fontSize: 15,
                    color: free ? palette.deep : '#8d858b',
                  }}
                >
                  {date.getDate()}
                </Text>
              </View>
            </Press>
          )
        })}
      </View>
      <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
        {!days
          ? 'Buscando os dias livres…'
          : !days.length
            ? 'O espaço não tem dias livres para agendar agora.'
            : `Dias com atendimento em destaque${lastDate ? ` · até ${lastDate.slice(8, 10)}/${lastDate.slice(5, 7)}` : ''}`}
      </Text>
    </View>
  )
}
