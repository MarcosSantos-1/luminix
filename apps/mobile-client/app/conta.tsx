import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatPhone } from '../src/format'
import { signedInWithSocial, useStore } from '../src/store'
import { deepFill, accentFill, colors, fonts, palettes } from '../src/theme'
import { Backdrop, Enter, Icon, Press, Lines, type, type IconName } from '../src/ui'
import { AccountSheet, MenuSection, type MenuRow, type Panel } from '../src/ui/account-sheet'
import { ConfirmSheet, useSignOut } from '../src/ui/confirm'
import { Avatar } from '../src/ui/space'

/**
 * The person's own profile, reached from "Meus espaços": account and app only. What belongs to a
 * space (page, address, record, payments) stays in that space's profile tab.
 */
export default function AccountScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const palette = palettes.luminix
  const { account, notify } = useStore()
  const [panel, setPanel] = useState<Panel>(null)
  const [leaving, setLeaving] = useState(false)
  const leave = useSignOut()
  if (!account) return null

  const row = (icon: IconName, label: string, hint: string, onPress: () => void): MenuRow => ({
    icon,
    label,
    hint,
    onPress,
  })
  const sections = [
    {
      title: 'Conta',
      rows: [
        row('user', 'Meus dados', 'Nome, celular e e-mail', () => setPanel('data')),
        ...(signedInWithSocial()
          ? []
          : [row('lock', 'Acesso e senha', 'Senha de entrada', () => setPanel('password'))]),
      ],
    },
    {
      title: 'Aplicativo',
      rows: [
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
      ],
    },
  ]

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop palette={palette} />
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: insets.top + 14,
          paddingBottom: insets.bottom + 30,
          gap: 18,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Press
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/espacos'))}
            label="Voltar"
            style={{
              width: 44,
              height: 44,
              borderRadius: 15,
              backgroundColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="arrow-left" size={19} color={colors.ink} />
          </Press>
          <Text style={type.h2}>Meu perfil</Text>
        </View>

        <Enter>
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
            <Avatar name={account.name} photo={account.anamnesis?.photo} size={76} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[type.h2, { color: '#fff' }]}>{account.name}</Text>
              <Text style={[type.small, { color: 'rgba(255,255,255,0.74)' }]} numberOfLines={1}>
                {account.email}
              </Text>
              {account.phone ? (
                <Text style={[type.small, { color: 'rgba(255,255,255,0.74)' }]}>
                  {formatPhone(account.phone)}
                </Text>
              ) : null}
            </View>
          </View>
        </Enter>

        {sections.map((section, position) => (
          <MenuSection
            key={section.title}
            {...section}
            palette={palette}
            delay={80 + position * 40}
          />
        ))}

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
        <Press
          onPress={() => router.push('/excluir-conta')}
          label="Excluir minha conta"
          style={{ alignSelf: 'center', padding: 10 }}
        >
          <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: colors.danger }}>
            Excluir minha conta
          </Text>
        </Press>
      </ScrollView>
      <ConfirmSheet
        visible={leaving}
        emoji="👋"
        title="Sair da conta?"
        body="Seus espaços, ficha e agendamentos continuam salvos."
        confirmLabel="Sair"
        tone="brand"
        onConfirm={() => {
          setLeaving(false)
          // Let the sheet close first: otherwise the lifted finger lands on the screen below.
          setTimeout(leave, 280)
        }}
        onCancel={() => setLeaving(false)}
      />
      <AccountSheet panel={panel} onClose={() => setPanel(null)} palette={palette} />
    </View>
  )
}
