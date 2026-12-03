import { Text } from 'react-native'
import type { Palette } from '../theme'
import { Field, type } from '.'

export type Contact = { name: string; phone: string; email: string }

/** Name, phone and contact e-mail, as asked after Google/Apple and edited in "Meus dados". */
export function ContactFields({
  value,
  onChange,
  palette,
}: {
  value: Contact
  onChange: (value: Contact) => void
  palette: Palette
}) {
  return (
    <>
      <Field
        label="Nome completo"
        value={value.name}
        onChangeText={(name) => onChange({ ...value, name })}
        palette={palette}
      />
      <Field
        label="Celular"
        value={value.phone}
        onChangeText={(phone) => onChange({ ...value, phone })}
        keyboardType="phone-pad"
        palette={palette}
      />
      <Field
        label="E-mail de contato"
        value={value.email}
        onChangeText={(email) => onChange({ ...value, email })}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        palette={palette}
      />
      <Text style={[type.small, { color: palette.muted }]}>
        Para os espaços falarem com você. O seu jeito de entrar não muda.
      </Text>
    </>
  )
}
