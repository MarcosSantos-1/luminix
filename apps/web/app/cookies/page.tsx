import type { Metadata } from 'next'
import Link from 'next/link'
import { marketingMetadata } from '../../lib/site'
import { LegalPage, type LegalSection } from '../../components/marketing/legal-page'

export const metadata: Metadata = marketingMetadata({
  title: 'Política de cookies',
  description: 'Quais cookies e armazenamentos o Luminix usa no navegador e por quê.',
  path: '/cookies',
})

const rows: [string, string, string, string][] = [
  ['Login (Firebase)', 'Mantém você conectada com segurança', 'Essencial', 'Até sair da conta'],
  [
    'Preferências da conta',
    'Espaço ativo, tema, avisos já vistos',
    'Essencial',
    'Até limpar o navegador',
  ],
  [
    'Etapas em andamento',
    'Ficha, presente e reserva não se perdem ao recarregar',
    'Essencial',
    'Até concluir',
  ],
  ['Aceite de avisos', 'Lembra que você já viu este aviso de cookies', 'Essencial', '12 meses'],
  [
    'Métricas do painel (Vercel)',
    'Páginas mais usadas no painel, sem cookies e sem identificar você',
    'Desempenho',
    'Agregado',
  ],
]

const sections: LegalSection[] = [
  {
    id: 'o-que-sao',
    title: '1. O que são',
    content: (
      <p>
        Cookies e armazenamento local são pequenos dados que o site guarda no seu navegador para
        lembrar quem você é e o que você estava fazendo.
      </p>
    ),
  },
  {
    id: 'quais',
    title: '2. Quais usamos',
    content: (
      <>
        <div className="legal-table" role="table" aria-label="Cookies e armazenamento">
          <div role="row">
            <strong role="columnheader">Nome</strong>
            <strong role="columnheader">Para que serve</strong>
            <strong role="columnheader">Tipo</strong>
            <strong role="columnheader">Duração</strong>
          </div>
          {rows.map((row) => (
            <div role="row" key={row[0]}>
              {row.map((cell) => (
                <span role="cell" key={cell}>
                  {cell}
                </span>
              ))}
            </div>
          ))}
        </div>
        <p>
          Não usamos cookies de publicidade nem rastreamos você em outros sites. Vídeos incorporados
          usam o modo sem cookies do YouTube.
        </p>
      </>
    ),
  },
  {
    id: 'controle',
    title: '3. Como controlar',
    content: (
      <p>
        Os itens essenciais são necessários para o login e para o site funcionar, por isso não
        dependem de consentimento (LGPD, art. 7º, V e IX). Você pode apagá-los nas configurações do
        navegador; nesse caso, será preciso entrar de novo. Mais detalhes na{' '}
        <Link href="/privacidade">Política de privacidade</Link>.
      </p>
    ),
  },
]

export default function CookiesPage() {
  return (
    <LegalPage
      title="Política de cookies"
      intro="Usamos só o necessário para você entrar e o site funcionar. Nada de publicidade."
      sections={sections}
    />
  )
}
