import { MIN_AGE } from '@luminix/contracts/anamnesis'
import { useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View, type NativeScrollEvent } from 'react-native'
import { colors, deepFill, fonts, radius, type Palette } from '../theme'
import { Press } from './index'

const ROW = 40
const months = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
const pad = (value: number) => String(value).padStart(2, '0')

/** One spinning column that snaps to a row; a tap also picks it. */
function Column({
  label,
  items,
  index,
  flex,
  onPick,
}: {
  label: string
  items: string[]
  index: number
  flex: number
  onPick: (index: number) => void
}) {
  const list = useRef<ScrollView>(null)
  const placed = useRef(false)
  const pick = ({ contentOffset }: NativeScrollEvent) => {
    const next = Math.max(0, Math.min(items.length - 1, Math.round(contentOffset.y / ROW)))
    if (next !== index) onPick(next)
  }
  return (
    <ScrollView
      ref={list}
      accessibilityLabel={label}
      style={{ flex, height: ROW * 5 }}
      contentContainerStyle={{ paddingVertical: ROW * 2 }}
      showsVerticalScrollIndicator={false}
      nestedScrollEnabled
      snapToInterval={ROW}
      decelerationRate="fast"
      onLayout={() => {
        if (placed.current) return
        placed.current = true
        list.current?.scrollTo({ y: index * ROW, animated: false })
      }}
      onMomentumScrollEnd={(event) => pick(event.nativeEvent)}
      onScrollEndDrag={(event) => {
        // Released without a fling: no momentum event follows.
        if (!event.nativeEvent.velocity?.y) pick(event.nativeEvent)
      }}
    >
      {items.map((item, position) => (
        <Text
          key={item}
          onPress={() => {
            onPick(position)
            list.current?.scrollTo({ y: position * ROW, animated: true })
          }}
          style={[styles.item, position === index && styles.active]}
        >
          {item}
        </Text>
      ))}
    </ScrollView>
  )
}

/** Birth date with an iOS-like wheel (day, month, year), as in the manager panel. */
export function BirthDateField({
  value,
  onChange,
  palette,
}: {
  value: string
  onChange: (value: string) => void
  palette: Palette
}) {
  const [open, setOpen] = useState(false)
  const newest = new Date().getFullYear() - MIN_AGE
  const [year, month, day] = (value || '2000-01-01').split('-').map(Number)
  const days = new Date(year, month, 0).getDate()
  const years = Array.from({ length: 101 - MIN_AGE }, (_, i) => String(newest - i))
  const set = (y: number, m: number, d: number) =>
    onChange(`${y}-${pad(m)}-${pad(Math.min(d, new Date(y, m, 0).getDate()))}`)

  return (
    <View style={{ gap: 8 }}>
      <Press
        onPress={() => {
          setOpen(!open)
          if (!open && !value) onChange('2000-01-01')
        }}
        label="Data de nascimento"
        style={styles.value}
      >
        <Text style={{ fontSize: 18 }}>🎂</Text>
        <Text style={styles.valueText}>
          {value ? `${day} de ${months[month - 1]} de ${year}` : 'Escolher a data'}
        </Text>
      </Press>
      {open ? (
        <View style={styles.wheel}>
          <View style={{ flexDirection: 'row' }}>
            <View pointerEvents="none" style={styles.band} />
            <Column
              label="Dia"
              flex={1}
              items={Array.from({ length: days }, (_, i) => String(i + 1))}
              index={day - 1}
              onPick={(i) => set(year, month, i + 1)}
            />
            <Column
              label="Mês"
              flex={2}
              items={months}
              index={month - 1}
              onPick={(i) => set(year, i + 1, day)}
            />
            <Column
              label="Ano"
              flex={1.3}
              items={years}
              index={Math.max(0, years.indexOf(String(year)))}
              onPick={(i) => set(Number(years[i]), month, day)}
            />
          </View>
          <Press onPress={() => setOpen(false)} style={[styles.done, { ...deepFill(palette) }]}>
            <Text style={styles.doneText}>Pronto</Text>
          </Press>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  value: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 15,
    borderRadius: radius.field,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  valueText: { fontFamily: fonts.body, fontSize: 16, color: colors.ink },
  wheel: { gap: 8, padding: 12, borderRadius: radius.field, backgroundColor: colors.card },
  band: {
    position: 'absolute',
    top: ROW * 2,
    left: 0,
    right: 0,
    height: ROW,
    borderRadius: 10,
    backgroundColor: colors.bg,
  },
  item: {
    height: ROW,
    lineHeight: ROW,
    textAlign: 'center',
    fontFamily: fonts.body,
    fontSize: 16,
    color: '#8b8b96',
  },
  active: { fontFamily: fonts.bodySemi, color: colors.ink },
  done: {
    alignSelf: 'flex-end',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  doneText: { fontFamily: fonts.bodySemi, fontSize: 14.5, color: '#fff' },
})
