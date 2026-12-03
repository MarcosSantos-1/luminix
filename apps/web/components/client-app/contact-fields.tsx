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
        Celular
        <input name="phone" type="tel" defaultValue={phone} autoComplete="tel" />
      </label>
      <label>
        E-mail de contato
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
