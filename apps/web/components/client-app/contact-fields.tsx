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
        <input name="phone" type="tel" required defaultValue={phone} autoComplete="tel" />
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
