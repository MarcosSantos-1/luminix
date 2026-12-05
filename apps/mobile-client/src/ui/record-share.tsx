import { levelNames, missingSteps, type Level } from '@luminix/contracts/anamnesis'
import { useState } from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { SpaceSummary } from '../api'
import { formatPhone } from '../format'
import type { Account } from '../store'
import { accentFill, colors, deepFill, fonts, paletteFor, shadow, type Palette } from '../theme'
import {
  Backdrop,
  Button,
  Enter,
  ErrorText,
  Icon,
  Press,
  Lines,
  SpaceLogo,
  type,
  type IconName,
} from '.'

/**
 * Only a record with health history (level II or III) is something to choose about: reuse it or
 * answer a separate one. With just the basics there is nothing saved to withhold.
 */
export const canChooseRecord = (account: Account) => (account.anamnesis?.level ?? 1) >= 2

const steps = (count: number) => `${count} ${count === 1 ? 'etapa' : 'etapas'}`

function Choice({
  selected,
  icon,
  title,
  body,
  palette,
  onPress,
}: {
  selected: boolean
  icon: IconName
  title: string
  body: string
  palette: Palette
  onPress: () => void
}) {
  return (
    <Press
      onPress={onPress}
      label={title}
      selected={selected}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        padding: 16,
        borderRadius: 24,
        borderWidth: 2,
        borderColor: selected ? palette.accent : colors.line,
        backgroundColor: colors.card,
      }}
    >
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 17,
          ...(selected ? accentFill(palette) : deepFill(palette)),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={21} color="#fff" />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.ink }}>{title}</Text>
        <Text style={[type.small, { color: palette.muted }]}>{body}</Text>
      </View>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: selected ? palette.accent : colors.line,
          backgroundColor: selected ? palette.accent : colors.card,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected && <Icon name="check" size={13} color="#fff" />}
      </View>
    </Press>
  )
}

/** The question asked when adding a space: what it receives and which record it will read. */
export function RecordShare({
  space,
  account,
  busy,
  error,
  onBack,
  onJoin,
}: {
  space: SpaceSummary
  account: Account
  busy: boolean
  error: string
  onBack: () => void
  /** `share`: the space reads the account record; false: it gets one of its own. */
  onJoin: (share: boolean) => void
}) {
  const insets = useSafeAreaInsets()
  const palette = paletteFor(space.theme)
  const needed = (space.anamnesisLevel ?? 1) as Level
  const choosing = canChooseRecord(account)
  const [share, setShare] = useState(true)
  const record = account.anamnesis
  const missing = missingSteps(needed, record?.answers ?? {}, record?.photo).length
  const contact = [
    { icon: 'user' as const, value: account.name },
    { icon: 'phone' as const, value: account.phone ? formatPhone(account.phone) : '' },
    { icon: 'mail' as const, value: account.email },
  ]

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop palette={palette} />
      <ScrollView bounces={false} contentContainerStyle={{ paddingBottom: 20 }}>
        <View
          style={{
            ...deepFill(palette),
            borderBottomLeftRadius: 44,
            borderBottomRightRadius: 12,
            paddingHorizontal: 22,
            paddingTop: Platform.OS === 'ios' ? 20 : insets.top + 16,
            paddingBottom: 54,
            gap: 18,
            overflow: 'hidden',
          }}
        >
          <Lines />
          <Press
            onPress={onBack}
            label="Voltar"
            style={{
              width: 42,
              height: 42,
              borderRadius: 15,
              backgroundColor: 'rgba(255,255,255,0.16)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="arrow-left" size={19} color="#fff" />
          </Press>
          <SpaceLogo space={space} size={68} inverted />
          <View style={{ gap: 8 }}>
            <Text style={[type.kicker, { color: 'rgba(255,255,255,0.7)' }]}>
              {levelNames[needed]}
            </Text>
            <Text style={[type.h1, { color: '#fff' }]}>Sua ficha para {space.name}</Text>
            <Text style={[type.body, { color: 'rgba(255,255,255,0.82)' }]}>
              {choosing
                ? 'Você já tem uma ficha salva. Escolha o que este espaço vai ver.'
                : 'O espaço precisa conhecer você antes do primeiro atendimento.'}
            </Text>
          </View>
        </View>

        <View style={{ paddingHorizontal: 18, marginTop: -30, gap: 18 }}>
          <Enter
            style={[
              { backgroundColor: colors.card, borderRadius: 24, padding: 18, gap: 12 },
              shadow,
            ]}
          >
            <Text style={[type.kicker, { color: palette.accent }]}>Seu cadastro já vai junto</Text>
            {contact
              .filter((item) => item.value)
              .map((item) => (
                <View
                  key={item.icon}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                >
                  <Icon name={item.icon} size={16} color={palette.deep} />
                  <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>
                    {item.value}
                  </Text>
                  <Icon name="check" size={16} color={palette.accent} />
                </View>
              ))}
            <Text style={[type.small, { color: palette.muted }]}>
              Nome, celular e e-mail fazem parte do cadastro em qualquer espaço que você adicionar.
            </Text>
          </Enter>

          <Enter delay={90} style={{ gap: 10 }}>
            <Text style={[type.kicker, { color: palette.muted, marginLeft: 4 }]}>
              Saúde, alergias e hábitos
            </Text>
            {choosing ? (
              <>
                <Choice
                  selected={share}
                  icon="clipboard"
                  title="Usar minha ficha salva"
                  body={
                    missing
                      ? `Aproveita o que você já respondeu. Faltam ${steps(missing)}.`
                      : 'Tudo respondido: nada para preencher.'
                  }
                  palette={palette}
                  onPress={() => setShare(true)}
                />
                <Choice
                  selected={!share}
                  icon="file-plus"
                  title="Preencher uma nova"
                  body="Só para este espaço. Sua ficha salva não é mostrada a ele."
                  palette={palette}
                  onPress={() => setShare(false)}
                />
              </>
            ) : (
              <View
                style={{
                  flexDirection: 'row',
                  gap: 14,
                  padding: 16,
                  borderRadius: 24,
                  ...accentFill(palette),
                }}
              >
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 17,
                    backgroundColor: 'rgba(255,255,255,0.2)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="clipboard" size={21} color="#fff" />
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={{ fontFamily: fonts.display, fontSize: 17, color: '#fff' }}>
                    Informe seus dados ao espaço
                  </Text>
                  <Text style={[type.small, { color: '#fff' }]}>
                    {!record
                      ? 'Uma pergunta por vez, em poucos minutos.'
                      : missing
                        ? `O que você já respondeu vai junto. Faltam ${steps(missing)}.`
                        : 'Sua ficha básica já responde tudo o que ele pede.'}
                  </Text>
                </View>
              </View>
            )}
          </Enter>
        </View>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: 10,
          paddingBottom: insets.bottom + 16,
          gap: 10,
        }}
      >
        <ErrorText>{error}</ErrorText>
        <Button
          label={
            busy
              ? 'Aguarde…'
              : choosing
                ? 'Continuar'
                : missing
                  ? 'Informar meus dados'
                  : 'Enviar e entrar'
          }
          icon="arrow-right"
          palette={palette}
          disabled={busy}
          onPress={() => onJoin(choosing ? share : true)}
        />
        <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
          Só a equipe de {space.name} vê o que você informar aqui.
        </Text>
      </View>
    </View>
  )
}
