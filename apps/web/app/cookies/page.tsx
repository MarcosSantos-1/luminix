import type { Metadata } from 'next'
import Link from 'next/link'
import { CookieChoiceButton } from '../../components/legal/cookie-choice-button'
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
  ['Sua escolha de cookies', 'Lembra o que você respondeu neste aviso', 'Essencial', '12 meses'],
  [
    'Métricas do site e do painel (Vercel)',
    'Páginas mais visitadas e velocidade de carregamento, sem cookies e sem identificar você',
    'Desempenho',
    'Agregado',
  ],
  [
    'Google Analytics (_ga)',
    'Conta visitas e cliques nas páginas de apresentação do Luminix (início, funcionalidades, páginas por público e textos legais). Só liga se você permitir',
    'Estatística (opcional)',
    'Até 13 meses',
  ],
  [
    'Pixel da Meta (_fbp, _fbc)',
    'Mede quantas pessoas que viram um anúncio do Luminix no Instagram ou no Facebook chegaram ao site e clicaram em criar conta. Só liga se você permitir, nas mesmas páginas de apresentação',
    'Publicidade (opcional)',
    'Até 3 meses',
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
          O Pixel da Meta serve só para medir os anúncios do próprio Luminix; não o usamos para
          mostrar anúncios a você em outros lugares. O Google Analytics fica sem sinais do Google e
          sem personalização de anúncios. Nenhum dos dois roda na área da cliente, no painel nem nos
          sites dos espaços, e nenhum dado de clientes dos espaços é enviado a eles. Vídeos
          incorporados usam o modo sem cookies do YouTube.
        </p>
      </>
    ),
  },
  {
    id: 'controle',
    title: '3. Como controlar',
    content: (
      <>
        <p>
          Os itens essenciais são necessários para o login e para o site funcionar, por isso não
          dependem de consentimento (LGPD, art. 7º, V e IX). Você pode apagá-los nas configurações
          do navegador; nesse caso, será preciso entrar de novo.
        </p>
        <p>
          As estatísticas do Google Analytics e a medição de anúncios do Pixel da Meta são opcionais
          e só ligam depois que você permite no aviso. Você pode mudar de ideia quando quiser: ao
          tirar a permissão, apagamos os cookies dos dois deste aparelho.
        </p>
        <CookieChoiceButton />
        <p>
          Mais detalhes na <Link href="/privacidade">Política de privacidade</Link>.
        </p>
      </>
    ),
  },
]

export default function CookiesPage() {
  return (
    <LegalPage
      title="Política de cookies"
      intro="Usamos o necessário para você entrar e o site funcionar e, só se você permitir, estatísticas e medição dos anúncios do Luminix."
      sections={sections}
      updatedAt="20 de dezembro de 2026"
    />
  )
}
