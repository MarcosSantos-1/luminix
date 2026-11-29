import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { durationLabel, priceLabel } from '../../src/api'
import { colors, fonts, radius, shadow } from '../../src/theme'
import { Enter, Field, Icon, Press, type } from '../../src/ui'
import {
  EmptyState,
  PackageCard,
  TabPage,
  usePackages,
  usePalette,
  useServices,
} from '../../src/ui/space'

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export default function Services() {
  const router = useRouter()
  const services = useServices()
  const palette = usePalette()
  const params = useLocalSearchParams<{ q?: string; promocao?: string }>()
  const [query, setQuery] = useState(params.q ?? '')
  const [onlyPromo, setOnlyPromo] = useState(params.promocao === '1')
  const catalog = usePackages()
  useEffect(() => {
    setQuery(params.q ?? '')
    setOnlyPromo(params.promocao === '1')
    setCategory('')
  }, [params.q, params.promocao])
  const [category, setCategory] = useState('')
  const categories = useMemo(
    () => [...new Set((services ?? []).map((item) => item.category))],
    [services],
  )
  const visible = (services ?? []).filter(
    (item) =>
      (!onlyPromo || Boolean(item.promoPercent)) &&
      (!category || item.category === category) &&
      fold(`${item.name} ${item.category}`).includes(fold(query.trim())),
  )

  return (
    <TabPage title="Serviços">
      <Field
        label="Buscar"
        value={query}
        onChangeText={setQuery}
        placeholder="Nome ou categoria"
        palette={palette}
        right={
          <View style={{ paddingRight: 10 }}>
            <Icon name="search" size={19} color={palette.muted} />
          </View>
        }
      />
      {!!services?.some((item) => item.promoPercent) && (
        <Press
          selected={onlyPromo}
          label="Só promoções"
          onPress={() => setOnlyPromo(!onlyPromo)}
          style={{
            alignSelf: 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderRadius: radius.pill,
            backgroundColor: onlyPromo ? palette.accent : colors.card,
            borderWidth: onlyPromo ? 0 : 1,
            borderColor: colors.line,
          }}
        >
          <Icon name="tag" size={15} color={onlyPromo ? '#fff' : palette.accent} />
          <Text style={[type.strong, { color: onlyPromo ? '#fff' : colors.ink }]}>
            {onlyPromo ? 'Mostrando promoções' : 'Só promoções'}
          </Text>
        </Press>
      )}
      {!onlyPromo &&
        !category &&
        catalog?.packages
          .filter((pack) => fold(pack.name).includes(fold(query.trim())))
          .map((pack) => (
            <PackageCard
              key={pack.id}
              name={pack.name}
              sessions={pack.sessions}
              priceCents={pack.priceCents}
              palette={palette}
              onPress={() => router.push(`/agendar?pack=${encodeURIComponent(pack.id)}`)}
            />
          ))}
      {categories.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
        >
          {['', ...categories].map((name) => {
            const active = category === name
            return (
              <Press
                key={name || 'all'}
                onPress={() => setCategory(name)}
                selected={active}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: radius.pill,
                  backgroundColor: active ? palette.deep : colors.card,
                  borderWidth: active ? 0 : 1,
                  borderColor: colors.line,
                }}
              >
                <Text
                  style={{
                    fontFamily: fonts.bodySemi,
                    fontSize: 13.5,
                    color: active ? '#fff' : colors.ink,
                  }}
                >
                  {name || 'Todos'}
                </Text>
              </Press>
            )
          })}
        </ScrollView>
      )}
      {services === null &&
        [0, 1, 2].map((index) => (
          <View
            key={index}
            style={{ height: 90, borderRadius: 24, backgroundColor: palette.light, opacity: 0.6 }}
          />
        ))}
      {services !== null && visible.length === 0 && (
        <EmptyState
          icon="search"
          title="Nenhum serviço encontrado"
          body="Tente outro termo ou outra categoria."
        />
      )}
      {visible.map((service, index) => (
        <Enter key={service.id} delay={Math.min(index, 6) * 60}>
          <Press
            onPress={() => router.push(`/agendar?servico=${service.id}`)}
            label={`Agendar ${service.name}`}
            style={[
              {
                flexDirection: 'row',
                gap: 14,
                alignItems: 'center',
                padding: 14,
                borderRadius: 24,
                backgroundColor: colors.card,
              },
              shadow,
            ]}
          >
            <View
              style={{
                width: 62,
                height: 62,
                borderRadius: 20,
                backgroundColor: palette.light,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.display, fontSize: 26, color: palette.accent }}>
                {service.name.slice(0, 1)}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[type.small, { color: palette.muted }]}>{service.category}</Text>
              <Text
                style={{
                  fontFamily: fonts.display,
                  fontSize: 16.5,
                  lineHeight: 20,
                  color: colors.ink,
                }}
              >
                {service.name}
              </Text>
              <Text style={[type.small, { color: palette.muted }]}>
                {durationLabel(service.durationMinutes)}
                {service.promoPercent ? ` · -${service.promoPercent}%` : ''}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 8 }}>
              <Text
                style={{
                  fontFamily: fonts.bodyBold,
                  fontSize: 13.5,
                  color: palette.deep,
                  maxWidth: 104,
                  textAlign: 'right',
                }}
              >
                {priceLabel(service)}
              </Text>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor: palette.deep,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="plus" size={16} color="#fff" />
              </View>
            </View>
          </Press>
        </Enter>
      ))}
    </TabPage>
  )
}
