import { Text } from 'react-native'
import { formatPhone } from '../format'
import type { Palette } from '../theme'
import { Field, type } from '.'

export type Contact = { name: string; phone: string; email: string }

/** Name and phone (with DDD) are required; e-mail is optional. */
export function contactProblem({ name, phone, email }: Contact) {
  if (name.trim().length < 2) return 'Informe seu nome.'
  const digits = phone.replace(/\D/g, '')
  if (!(digits.length === 10 || digits.length === 11 || /^55\d{10,11}$/.test(digits)))
    return 'Informe o celular com DDD.'
  if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    return 'Confira o e-mail ou deixe em branco.'
  return ''
}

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
        label="Celular (obrigatório)"
        value={formatPhone(value.phone)}
        placeholder="(11) 99999-9999"
        maxLength={15}
        onChangeText={(phone) => onChange({ ...value, phone })}
        keyboardType="phone-pad"
        palette={palette}
      />
      <Field
        label="E-mail (opcional)"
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
