import { formatPhoneInput } from '@luminix/contracts/anamnesis'

export { contactProblem } from '@luminix/contracts/anamnesis'

/** Name, phone and contact e-mail, as asked after Google/Apple and edited in "Meus dados". */
export function ContactFields({
  name,
  phone,
  email,
}: {
  name: string
  phone: string
  email: string
}) {
  return (
    <>
      <label>
        Nome completo
        <input name="name" defaultValue={name} autoComplete="name" />
      </label>
      <label>
        Celular (obrigatório)
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          required
          placeholder="(11) 91234-5678"
          defaultValue={formatPhoneInput(phone)}
          autoComplete="tel"
          onInput={(event) => {
            const input = event.currentTarget
            input.value = formatPhoneInput(input.value)
          }}
        />
      </label>
      <label>
        E-mail (opcional)
        <input name="email" type="email" defaultValue={email} autoComplete="email" />
        <small>Para os espaços falarem com você. O seu jeito de entrar não muda.</small>
      </label>
    </>
  )
}

export function readContact(form: HTMLFormElement) {
  const data = new FormData(form)
  const value = (key: string) => String(data.get(key) ?? '').trim()
  return { name: value('name'), phone: value('phone'), email: value('email') }
}

export type Contact = ReturnType<typeof readContact>
