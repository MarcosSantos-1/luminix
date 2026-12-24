import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Image, Modal, ScrollView, Text, TextInput, View } from 'react-native'
import type { Service } from '../../src/api'
import type { OwnPackage, SpacePackage } from '../../src/store'
import { fetchOwnPackages, useStore } from '../../src/store'
import { durationLabel, priceLabel } from '../../src/api'
import { serviceArt } from '../../src/service-art'
import { groupServices } from '../../src/service-order'
import { deepFill, colors, fonts, radius, shadow } from '../../src/theme'
import { Enter, Icon, Press, type } from '../../src/ui'
import {
  money,
  EmptyState,
  PackageCard,
  CategoryHeading,
  TabPage,
  usePackages,
  useHomeService,
  usePalette,
  useServices,
} from '../../src/ui/space'

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export default function Services() {
  // Services also done at the client's home (0095/0098).
  const homeService = useHomeService()
  const router = useRouter()
  const services = useServices()
  const palette = usePalette()
  const { policy, space } = useStore()
  const slug = space?.summary.slug
  // Packages she already has, with sessions left: booked here without paying again.
  const [own, setOwn] = useState<{ slug: string; list: OwnPackage[] } | null>(null)
  useEffect(() => {
    if (!slug) return
    let active = true
    void fetchOwnPackages(slug)
      .then((list) => {
        if (active) setOwn({ slug, list })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [slug])
  const ownPackages = own && own.slug === slug ? own.list : []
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
  const [filters, setFilters] = useState(false)
  const [sort, setSort] = useState<'relevance' | 'price' | 'duration' | 'name'>('relevance')
  const [onlyPackages, setOnlyPackages] = useState(false)
  const [detail, setDetail] = useState<{ service?: Service; pack?: SpacePackage } | null>(null)
  const categories = useMemo(
    () => [...new Set((services ?? []).map((item) => item.category))],
    [services],
  )
  const visible = (onlyPackages ? [] : (services ?? []))
    .filter(
      (item) =>
        (!onlyPromo || Boolean(item.promoPercent)) &&
        (!category || item.category === category) &&
        fold(`${item.name} ${item.category}`).includes(fold(query.trim())),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'pt-BR')
        : sort === 'duration'
          ? a.durationMinutes - b.durationMinutes
          : sort === 'price'
            ? (a.promoPriceCents ?? a.priceCents) - (b.promoPriceCents ?? b.priceCents)
            : 0,
    )
  const shownPackages = !onlyPromo
    ? (catalog?.packages ?? []).filter(
        (pack) =>
          (!category ||
            pack.items.some((item) =>
              services?.some(
                (service) => service.id === item.serviceId && service.category === category,
              ),
            )) &&
          fold(pack.name + ' ' + pack.items.map((item) => item.name).join(' ')).includes(
            fold(query.trim()),
          ),
      )
    : []

  return (
    <TabPage title="Serviços">
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View
          style={{
            flex: 1,
            height: 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: 15,
            borderRadius: 16,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          <Icon name="search" size={19} color={palette.muted} />
          <TextInput
            accessibilityLabel="Buscar serviço ou pacote"
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar serviço ou pacote"
            placeholderTextColor={palette.muted}
            style={{ flex: 1, fontFamily: fonts.body, color: colors.ink, fontSize: 15 }}
          />
        </View>
        <Press
          onPress={() => setFilters(true)}
          label="Filtros e ordenação"
          style={{
            width: 52,
            height: 52,
            borderRadius: 16,
            ...deepFill(palette),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="sliders" size={19} color="#fff" />
          {(onlyPromo || onlyPackages || sort !== 'relevance') && (
            <View
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: '#fff',
              }}
            />
          )}
        </Press>
      </View>
      {(categories.length > 1 ||
        !!catalog?.packages.length ||
        !!services?.some((item) => item.promoPercent)) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
        >
          {['', ...categories].map((name) => (
            <Press
              key={name || 'all'}
              onPress={() => {
                setCategory(name)
                setOnlyPackages(false)
              }}
              selected={!onlyPackages && category === name}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: radius.pill,
                backgroundColor: !onlyPackages && category === name ? palette.deep : colors.card,
              }}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  color: !onlyPackages && category === name ? '#fff' : colors.ink,
                }}
              >
                {name || 'Todos'}
              </Text>
            </Press>
          ))}
          {!!catalog?.packages.length && (
            <Press
              onPress={() => {
                setOnlyPackages(!onlyPackages)
                setCategory('')
              }}
              selected={onlyPackages}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: radius.pill,
                backgroundColor: onlyPackages ? palette.deep : colors.card,
              }}
            >
              <Text
                style={{ fontFamily: fonts.bodySemi, color: onlyPackages ? '#fff' : colors.ink }}
              >
                Pacotes
              </Text>
            </Press>
          )}
        </ScrollView>
      )}
      {!query &&
        ownPackages.map((item) => {
          const open = item.items.filter((part) => part.left > 0)
          const choices = item.kind === 'combo' ? open.slice(0, 1) : open
          return (
            <View
              key={item.id}
              style={{
                padding: 18,
                borderRadius: 24,
                gap: 6,
                ...deepFill(palette),
                overflow: 'hidden',
              }}
            >
              {item.giftFrom ? (
                <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 12.5 }}>
                  Presente de {item.giftFrom}
                </Text>
              ) : (
                <Text
                  style={{
                    color: 'rgba(255,255,255,0.8)',
                    fontFamily: fonts.bodyBold,
                    fontSize: 12.5,
                  }}
                >
                  Seu pacote
                </Text>
              )}
              <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 19 }}>
                {item.name}
              </Text>
              <Text style={{ color: 'rgba(255,255,255,0.9)', fontFamily: fonts.bodySemi }}>
                {item.sessionsLeft} de {item.sessionsTotal}{' '}
                {item.sessionsTotal === 1 ? 'sessão' : 'sessões'} para usar
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                {choices.map((part) => (
                  <Press
                    key={part.serviceId}
                    label={`Agendar ${part.name}`}
                    onPress={() =>
                      router.push(
                        `/agendar?meuPacote=${encodeURIComponent(item.id)}&servico=${encodeURIComponent(part.serviceId)}`,
                      )
                    }
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: 12,
                      backgroundColor: '#fff',
                    }}
                  >
                    <Text style={{ color: palette.deep, fontFamily: fonts.bodyBold }}>
                      {item.kind === 'combo' || choices.length === 1
                        ? 'Agendar sessão'
                        : `Agendar ${part.name}`}
                    </Text>
                  </Press>
                ))}
              </View>
            </View>
          )
        })}
      {shownPackages.map((pack) => (
        <PackageCard
          key={pack.id}
          name={pack.name}
          sessions={pack.sessions}
          priceCents={pack.priceCents}
          palette={palette}
          onPress={() => setDetail({ pack })}
        />
      ))}
      <Modal
        visible={filters}
        transparent
        animationType="slide"
        onRequestClose={() => setFilters(false)}
      >
        <View
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,12,18,0.5)' }}
        >
          <View
            style={{
              backgroundColor: colors.bg,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 22,
              paddingBottom: 36,
              gap: 16,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[type.h2, { flex: 1 }]}>Filtros e ordenação</Text>
              <Press label="Fechar" onPress={() => setFilters(false)}>
                <Icon name="x" size={22} color={colors.ink} />
              </Press>
            </View>
            <Text style={type.strong}>Ordenar por</Text>
            {(
              [
                ['relevance', 'Ordem do espaço'],
                ['price', 'Menor preço'],
                ['duration', 'Mais rápidos'],
                ['name', 'A–Z'],
              ] as const
            ).map(([value, label]) => (
              <Press
                key={value}
                onPress={() => setSort(value)}
                selected={sort === value}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 5 }}
              >
                <Icon
                  name={sort === value ? 'check-circle' : 'circle'}
                  size={20}
                  color={sort === value ? palette.deep : palette.muted}
                />
                <Text style={type.body}>{label}</Text>
              </Press>
            ))}
            <Press
              onPress={() => setOnlyPromo(!onlyPromo)}
              selected={onlyPromo}
              style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 5 }}
            >
              <Icon name={onlyPromo ? 'check-square' : 'square'} size={20} color={palette.deep} />
              <Text style={type.body}>Somente com promoção</Text>
            </Press>
            {!!catalog?.packages.length && (
              <Press
                onPress={() => setOnlyPackages(!onlyPackages)}
                selected={onlyPackages}
                style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 5 }}
              >
                <Icon
                  name={onlyPackages ? 'check-square' : 'square'}
                  size={20}
                  color={palette.deep}
                />
                <Text style={type.body}>Somente pacotes</Text>
              </Press>
            )}
            <Press
              onPress={() => setFilters(false)}
              style={{
                ...deepFill(palette),
                borderRadius: 16,
                padding: 16,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#fff', fontFamily: fonts.bodyBold }}>
                Ver {visible.length + shownPackages.length} resultados
              </Text>
            </Press>
          </View>
        </View>
      </Modal>
      {services === null &&
        [0, 1, 2].map((index) => (
          <View
            key={index}
            style={{ height: 90, borderRadius: 24, backgroundColor: palette.light, opacity: 0.6 }}
          />
        ))}
      {services !== null && visible.length === 0 && shownPackages.length === 0 && (
        <EmptyState
          icon="search"
          title="Nenhum serviço encontrado"
          body="Tente outro termo ou outra categoria."
        />
      )}
      {groupServices(visible).flatMap((group, groupIndex) => [
        <CategoryHeading key={`cat-${group.name}`} name={group.name} count={group.items.length} />,
        ...group.items.map((service, index) => (
          <Enter key={service.id} delay={Math.min(groupIndex * 2 + index, 6) * 60}>
            <Press
              onPress={() => setDetail({ service })}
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
                {serviceArt(service) ? (
                  <Image
                    source={serviceArt(service)!}
                    resizeMode="cover"
                    style={{ width: 62, height: 62, borderRadius: 20 }}
                  />
                ) : (
                  <Icon name="star" size={24} color={palette.accent} />
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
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
                {homeService?.serviceIds.includes(service.id) && (
                  <Text style={[type.small, { color: '#1d6b3c', fontFamily: fonts.bodyBold }]}>
                    🏠 Atende em casa
                  </Text>
                )}
                {service.bookingMode === 'manual_release' && (
                  <Text style={[type.small, { color: '#87570b', fontFamily: fonts.bodyBold }]}>
                    Agenda especial
                  </Text>
                )}
                {policy?.deposit?.serviceIds.includes(service.id) && (
                  <Text style={[type.small, { color: palette.accent, fontFamily: fonts.bodyBold }]}>
                    Requer sinal
                  </Text>
                )}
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
                    ...deepFill(palette),
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="plus" size={16} color="#fff" />
                </View>
              </View>
            </Press>
          </Enter>
        )),
      ])}
      <Modal
        visible={!!detail}
        transparent
        animationType="slide"
        onRequestClose={() => setDetail(null)}
      >
        <View
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,12,18,0.5)' }}
        >
          <View
            style={{
              maxHeight: '90%',
              backgroundColor: colors.bg,
              borderTopLeftRadius: 30,
              borderTopRightRadius: 30,
              padding: 20,
            }}
          >
            <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 30 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <Text style={[type.h2, { flex: 1 }]}>
                  {detail?.pack?.name ?? detail?.service?.name}
                </Text>
                <Press onPress={() => setDetail(null)} label="Fechar">
                  <Icon name="x" size={24} color={colors.ink} />
                </Press>
              </View>
              <View style={{ padding: 20, borderRadius: 22, ...deepFill(palette), gap: 5 }}>
                <Text style={{ color: '#fff', fontFamily: fonts.bodySemi }}>
                  {detail?.pack ? 'Pacote de serviços' : detail?.service?.category}
                </Text>
                <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 26 }}>
                  {detail?.pack
                    ? money(detail.pack.priceCents)
                    : detail?.service
                      ? priceLabel(detail.service)
                      : ''}
                </Text>
                {detail?.pack?.singleCents != null &&
                  detail.pack.singleCents > detail.pack.priceCents && (
                    <Text style={{ color: '#b9f5d0', fontFamily: fonts.bodyBold }}>
                      Economia de {money(detail.pack.singleCents - detail.pack.priceCents)} (
                      {Math.round((1 - detail.pack.priceCents / detail.pack.singleCents) * 100)}%)
                    </Text>
                  )}
                {!!detail?.service?.promoPercent && (
                  <Text style={{ color: '#b9f5d0', fontFamily: fonts.bodyBold }}>
                    {detail.service.promoPercent}% de desconto
                  </Text>
                )}
              </View>
              {detail?.service?.description ? (
                <Text style={type.body}>{detail.service.description}</Text>
              ) : null}
              {detail?.service && (
                <Text style={type.body}>
                  Duração: {durationLabel(detail.service.durationMinutes)}
                </Text>
              )}
              {detail?.service?.bookingMode === 'manual_release' && (
                <Text style={[type.body, { color: '#87570b' }]}>
                  Agenda especial: disponível somente nas datas liberadas pelo espaço.
                </Text>
              )}
              {detail?.service && policy?.deposit?.serviceIds.includes(detail.service.id) && (
                <Text style={[type.body, { color: palette.deep }]}>
                  Este serviço requer sinal para reservar o horário. O valor e a forma de pagamento
                  serão informados durante o agendamento, conforme as regras do espaço.
                </Text>
              )}
              {detail?.pack?.items.map((item) => (
                <View
                  key={item.serviceId}
                  style={{ padding: 14, borderRadius: 16, backgroundColor: colors.card }}
                >
                  <Text style={type.body}>
                    {item.sessions}× {item.name}
                  </Text>
                </View>
              ))}
              {detail?.pack && (
                <View
                  style={{ padding: 16, borderRadius: 18, backgroundColor: colors.card, gap: 12 }}
                >
                  <Text style={type.body}>Sessões: {detail.pack.sessions}</Text>
                  <Text style={type.body}>
                    Por sessão: {money(Math.round(detail.pack.priceCents / detail.pack.sessions))}
                  </Text>
                  {detail.pack.validityDays != null && (
                    <Text style={type.body}>
                      Validade: {detail.pack.validityDays} dias após a compra
                    </Text>
                  )}
                </View>
              )}
              {detail?.pack && (
                <Text style={type.small}>
                  Agende a primeira sessão. As condições de pagamento serão apresentadas no
                  agendamento.
                </Text>
              )}
              <Press
                onPress={() => {
                  const target = detail?.pack
                    ? `/agendar?pack=${encodeURIComponent(detail.pack.id)}`
                    : `/agendar?servico=${encodeURIComponent(detail!.service!.id)}`
                  setDetail(null)
                  router.push(target)
                }}
                style={{
                  padding: 17,
                  borderRadius: 18,
                  ...deepFill(palette),
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#fff', fontFamily: fonts.bodyBold }}>
                  Continuar para agendamento →
                </Text>
              </Press>
              {catalog?.payment.app &&
                (detail?.pack ||
                  (detail?.service?.priceType === 'fixed' && detail.service.priceCents > 0)) && (
                  <Press
                    onPress={() => {
                      const target = detail?.pack
                        ? `/presentes?pacote=${encodeURIComponent(detail.pack.id)}`
                        : `/presentes?servico=${encodeURIComponent(detail!.service!.id)}`
                      setDetail(null)
                      router.push(target)
                    }}
                    style={{
                      flexDirection: 'row',
                      gap: 8,
                      padding: 16,
                      borderRadius: 18,
                      borderWidth: 1.5,
                      borderColor: palette.deep,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="gift" size={18} color={palette.deep} />
                    <Text style={{ color: palette.deep, fontFamily: fonts.bodyBold }}>
                      Dar de presente
                    </Text>
                  </Press>
                )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </TabPage>
  )
}
