import { expiresAt, levelNames, recordState } from '@luminix/contracts/anamnesis'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Text, View } from 'react-native'
import { formatPhone } from '../../src/format'
import { signedInWithSocial, useStore } from '../../src/store'
import { deepFill, accentFill, colors, fonts, palettes, shadow } from '../../src/theme'
import { AccountSheet, MenuSection, type MenuRow, type Panel } from '../../src/ui/account-sheet'
import { ConfirmSheet, useSignOut } from '../../src/ui/confirm'
import { Enter, Icon, Press, Lines, SpaceLogo, type, type IconName } from '../../src/ui'
import { Avatar, TabPage, usePalette } from '../../src/ui/space'

export default function Profile() {
  const router = useRouter()
  const palette = usePalette()
  const { account, space, anamnesis, notify } = useStore()
  const [panel, setPanel] = useState<Panel>(null)
  const [leaving, setLeaving] = useState(false)
  const leave = useSignOut()
  if (!account || !space) return null

  // Accounts that only use Google/Apple have no password to change.
  const social = signedInWithSocial()
  const state = recordState(anamnesis, space.requiredLevel, space.rules)
  const expiry = anamnesis ? expiresAt(anamnesis, space.rules) : null
  const recordHint = !anamnesis
    ? 'Ainda não preenchida'
    : state !== 'ok'
      ? 'Precisa atualizar'
      : `${levelNames[anamnesis.level]}${expiry ? ` · vale até ${expiry.toLocaleDateString('pt-BR')}` : ''}`
  const row = (icon: IconName, label: string, hint: string, onPress: () => void): MenuRow => ({
    icon,
    label,
    hint,
    onPress,
  })
  // Same groups as the profile on the site.
  const sections = [
    {
      title: 'Conta',
      rows: [
        row('user', 'Meus dados', 'Nome, celular e e-mail', () => setPanel('data')),
        row('clipboard', 'Ficha de anamnese', recordHint, () => router.push('/ficha')),
        row('credit-card', 'Pagamentos', 'Cartões salvos', () => router.push('/pagamentos')),
        row('gift', 'Presentes', 'Dar e acompanhar presentes', () => router.push('/presentes')),
        row('clock', 'Histórico', 'Atendimentos e pagamentos', () =>
          router.push('/(tabs)/historico'),
        ),
        row('log-in', 'Formas de entrar', 'E-mail de acesso e Google', () => setPanel('signin')),
        ...(social
          ? []
          : [row('lock', 'Acesso e senha', 'Senha de entrada', () => setPanel('password'))]),
      ],
    },
    {
      title: 'Preferências',
      rows: [
        row('bell', 'Notificações', 'Avisos que o espaço mandou', () =>
          router.push('/notificacoes'),
        ),
        row(
          'sliders',
          'Preferências de avisos',
          notify.reminders ? 'Lembretes ativos' : 'Lembretes desativados',
          () => setPanel('notify'),
        ),
        row('shield', 'Permissões do app', 'Notificações, localização e câmera', () =>
          router.push('/permissoes'),
        ),
        row('globe', 'Idioma', 'Português (Brasil)', () => setPanel('language')),
      ],
    },
    {
      title: 'Suporte',
      rows: [
        row('help-circle', 'Ajuda', 'Perguntas frequentes', () => setPanel('help')),
        row('info', 'Sobre o Luminix', 'Versão, termos e privacidade', () => setPanel('about')),
        row('user-x', 'Excluir conta', 'Apagar sua conta e seus dados', () =>
          router.push('/excluir-conta'),
        ),
        ...(__DEV__
          ? [
              row('play-circle', 'Debug: rever onboarding', 'Abrir a apresentação', () =>
                router.push('/boas-vindas?debug=1'),
              ),
            ]
          : []),
      ],
    },
  ]

  return (
    <TabPage title="Perfil" kicker="Sua conta Luminix">
      <Enter delay={60}>
        <View
          style={{
            ...deepFill(palette),
            borderRadius: 30,
            padding: 20,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 16,
            overflow: 'hidden',
          }}
        >
          <Lines />
          <Avatar name={account.name} photo={anamnesis?.photo} size={70} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.h2, { color: '#fff' }]}>{account.name}</Text>
            <Text style={[type.small, { color: 'rgba(255,255,255,0.74)' }]}>{account.email}</Text>
            {account.phone ? (
              <Text style={[type.small, { color: 'rgba(255,255,255,0.74)' }]}>
                {formatPhone(account.phone)}
              </Text>
            ) : null}
          </View>
        </View>
      </Enter>

      <Enter delay={120}>
        <View
          style={[{ backgroundColor: colors.card, borderRadius: 22, overflow: 'hidden' }, shadow]}
        >
          <Press
            onPress={() => router.push('/espacos')}
            label="Trocar de espaço"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}
          >
            <SpaceLogo space={space.summary} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={type.strong} numberOfLines={1}>
                {space.summary.name}
              </Text>
              <Text style={[type.small, { color: palette.muted }]}>
                {account.spaces.length > 1
                  ? 'Espaço atual · ' + account.spaces.length + ' vinculados'
                  : 'Seu espaço atual'}
              </Text>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 99,
                ...accentFill(palette),
              }}
            >
              <Icon name="repeat" size={14} color="#fff" />
              <Text style={{ fontFamily: fonts.bodySemi, color: '#fff' }}>Trocar</Text>
            </View>
          </Press>
          <View style={{ height: 1, backgroundColor: colors.line }} />
          <View style={{ flexDirection: 'row', padding: 10, gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Press
                onPress={() => {
                  void Linking.openURL(
                    (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://luminix.beauty').replace(
                      /\/$/,
                      '',
                    ) +
                      '/c/' +
                      encodeURIComponent(space.summary.slug),
                  ).catch(() => Alert.alert('Não foi possível abrir a página.'))
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  ...accentFill(palette),
                  borderRadius: 14,
                  padding: 12,
                }}
              >
                <Icon name="external-link" size={16} color="#fff" />
                <Text style={{ fontFamily: fonts.bodySemi, color: '#fff' }}>Ver página</Text>
              </Press>
            </View>
            <View style={{ flex: 1 }}>
              <Press
                onPress={() => {
                  const query =
                    space.summary.mapQuery ??
                    (space.summary.address
                      ? space.summary.name +
                        ' ' +
                        space.summary.address +
                        ' ' +
                        (space.summary.city ?? '')
                      : null)
                  if (!query)
                    return Alert.alert(
                      'Localização indisponível',
                      'O espaço ainda não publicou o endereço.',
                    )
                  void Linking.openURL(
                    'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query),
                  ).catch(() => Alert.alert('Não foi possível abrir o mapa.'))
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  ...accentFill(palette),
                  borderRadius: 14,
                  padding: 12,
                }}
              >
                <Icon name="map-pin" size={16} color="#fff" />
                <Text style={{ fontFamily: fonts.bodySemi, color: '#fff' }}>Ver local</Text>
              </Press>
            </View>
          </View>
        </View>
      </Enter>

      {sections.map((section, position) => (
        <MenuSection
          key={section.title}
          {...section}
          palette={palette}
          delay={180 + position * 40}
        />
      ))}

      <Enter delay={240}>
        <Press
          onPress={() => setLeaving(true)}
          label="Sair da conta"
          style={{
            height: 54,
            borderRadius: 18,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            ...accentFill(palettes.luminix),
          }}
        >
          <Icon name="log-out" size={18} color="#fff" />
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: '#fff' }}>
            Sair da conta
          </Text>
        </Press>
        <ConfirmSheet
          visible={leaving}
          emoji="👋"
          title="Sair da conta?"
          body="Seus espaços, ficha e agendamentos continuam salvos. É só entrar de novo quando quiser."
          confirmLabel="Sair"
          tone="brand"
          onConfirm={() => {
            setLeaving(false)
            setTimeout(leave, 280)
          }}
          onCancel={() => setLeaving(false)}
        />
      </Enter>

      <AccountSheet panel={panel} onClose={() => setPanel(null)} palette={palette} />
    </TabPage>
  )
}
