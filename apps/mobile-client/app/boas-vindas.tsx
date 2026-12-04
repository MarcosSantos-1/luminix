import { useLocalSearchParams, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useRef, useState } from 'react'
import { Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import step1 from '../../../assets/brand/ilustrations/client-onboarding/step1.png'
import step2 from '../../../assets/brand/ilustrations/client-onboarding/step2.png'
import step3 from '../../../assets/brand/ilustrations/client-onboarding/step3.png'
import logoPink from '../assets/brand/logo-word-pink.png'
import logoWhite from '../assets/brand/logo-word.png'
import { useStore } from '../src/store'
import { brand, colors, fonts, palettes, radius } from '../src/theme'
import { Icon, Press, Rings, type } from '../src/ui'

const neon = '#f50072'

const slides = [
  {
    image: step1,
    title: 'Marque em segundos, sem trocar mensagens.',
    body: 'Escolha o serviço, o dia e o horário. O espaço confirma e você recebe o aviso.',
    background: '#fbd8e6',
  },
  {
    image: step2,
    title: 'Salão, clínica e estúdio em uma conta só.',
    body: 'Encontre o espaço pelo nome ou pelo código e alterne entre eles com um toque.',
    background: '#310c29',
  },
  {
    image: step3,
    title: 'Lembretes, histórico e promoções do seu espaço.',
    body: 'Acompanhe o que já fez, o que vem pela frente e as condições especiais.',
    background: '#092c26',
  },
]

export default function Welcome() {
  const router = useRouter()
  const { debug } = useLocalSearchParams<{ debug?: string }>()
  const { finishIntro } = useStore()
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const pager = useRef<ScrollView>(null)
  const [index, setIndex] = useState(0)
  const [height, setHeight] = useState(0)
  const preview = __DEV__ && debug === '1'

  function leave(to: '/cadastro' | '/entrar') {
    if (preview) {
      router.back()
      return
    }
    finishIntro()
    router.replace(to)
  }

  return (
    <View style={{ flex: 1, backgroundColor: slides[index].background }}>
      <StatusBar style={index === 0 ? 'dark' : 'light'} />
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        onScroll={(event) =>
          setIndex(
            Math.max(
              0,
              Math.min(slides.length - 1, Math.round(event.nativeEvent.contentOffset.x / width)),
            ),
          )
        }
        scrollEventThrottle={16}
      >
        {slides.map((slide, position) => {
          const first = position === 0
          const last = position === slides.length - 1
          const label = last ? (preview ? 'Concluir prévia' : 'Criar minha conta') : 'Continuar'
          return (
            <ScrollView
              key={slide.title}
              style={{ width, backgroundColor: slide.background }}
              contentContainerStyle={{ flexGrow: 1 }}
              contentInsetAdjustmentBehavior="never"
              showsVerticalScrollIndicator={false}
              aria-hidden={index !== position}
              accessibilityElementsHidden={index !== position}
              importantForAccessibility={index === position ? 'auto' : 'no-hide-descendants'}
            >
              {first && <Rings color={brand.pink} />}
              <Image
                source={slide.image}
                accessible={false}
                resizeMode={first ? 'contain' : 'cover'}
                style={
                  first
                    ? [
                        styles.portrait,
                        { top: insets.top + 28, height: Math.max(260, height * 0.69) },
                      ]
                    : styles.hero
                }
              />
              <View
                style={[
                  styles.header,
                  {
                    paddingTop: insets.top + 8,
                    minHeight: Math.max(insets.top + 155, height * 0.5),
                  },
                ]}
              >
                <Image
                  source={first ? logoPink : logoWhite}
                  style={styles.logo}
                  resizeMode="contain"
                  accessibilityLabel="Luminix"
                />
                <Press
                  onPress={() => leave('/entrar')}
                  label={preview ? 'Fechar prévia' : 'Pular apresentação'}
                  style={styles.skip}
                >
                  <Text style={styles.skipText}>{preview ? 'Fechar' : 'Pular'}</Text>
                  <Icon name="chevron-right" size={16} color={brand.berry} />
                </Press>
              </View>

              <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
                <View style={styles.handle} />
                <View
                  style={styles.indicators}
                  accessible
                  accessibilityLabel={`Página ${position + 1} de ${slides.length}`}
                >
                  {slides.map((page, step) => (
                    <View
                      key={page.title}
                      style={[
                        styles.indicator,
                        step === position && { width: 27, backgroundColor: neon },
                      ]}
                    />
                  ))}
                </View>
                <Text accessibilityRole="header" style={[type.h1, styles.title]}>
                  {slide.title}
                </Text>
                <Text style={[type.body, styles.body]}>{slide.body}</Text>

                <Press
                  label={label}
                  style={styles.continue}
                  onPress={() =>
                    last
                      ? leave('/cadastro')
                      : pager.current?.scrollTo({ x: (position + 1) * width, animated: true })
                  }
                >
                  <Text style={type.strong}>{label}</Text>
                  <View style={styles.arrow}>
                    <Icon name="arrow-right" size={22} color={neon} />
                  </View>
                </Press>
                <Press onPress={() => leave('/entrar')} style={styles.signIn}>
                  <Text style={[type.small, { color: brand.berry, fontFamily: fonts.bodyBold }]}>
                    {preview ? 'Voltar ao perfil' : 'Já tenho conta'}
                  </Text>
                </Press>
              </View>
            </ScrollView>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  hero: { position: 'absolute', top: -32, width: '100%', height: '100%' },
  portrait: { position: 'absolute', width: '100%' },
  header: {
    flexGrow: 1,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  logo: { width: 105, height: 44 },
  skip: {
    backgroundColor: '#fff',
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
  },
  skipText: { color: brand.berry, fontFamily: fonts.bodyBold, fontSize: 14 },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 24,
    paddingTop: 10,
    gap: 12,
  },
  handle: {
    width: 34,
    height: 4,
    borderRadius: radius.pill,
    alignSelf: 'center',
    backgroundColor: colors.line,
  },
  indicators: { flexDirection: 'row', gap: 6, alignSelf: 'center', marginVertical: 5 },
  indicator: { width: 14, height: 4, borderRadius: radius.pill, backgroundColor: '#ffc3de' },
  title: { fontSize: 30, lineHeight: 34 },
  body: { color: palettes.luminix.muted },
  continue: {
    marginTop: 6,
    minHeight: 54,
    paddingVertical: 6,
    paddingLeft: 18,
    paddingRight: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.pill,
    backgroundColor: '#fff1f7',
  },
  arrow: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  signIn: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
})
