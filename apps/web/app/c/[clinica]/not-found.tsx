import { StatusPage } from '../../../components/status/status-page'

export default function ClinicNotFound() {
  return (
    <StatusPage
      kind="not-found"
      code="Espaço não encontrado"
      title="Não encontramos este espaço."
      text="O link pode estar incompleto ou a página do espaço ainda não foi publicada. Confira o endereço com o estabelecimento."
      actions={[
        { label: 'Buscar meu espaço', href: '/cliente/espacos' },
        { label: 'Orientações para clientes', href: '/acesso' },
      ]}
    />
  )
}
