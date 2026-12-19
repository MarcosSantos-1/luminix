import type { Metadata } from 'next'
import Link from 'next/link'
import { marketingMetadata } from '../../lib/site'
import {
  LegalPage,
  ResponsibleParty,
  type LegalSection,
} from '../../components/marketing/legal-page'

export const metadata: Metadata = marketingMetadata({
  title: 'Termos de uso',
  description:
    'Condições de uso do Luminix: conta, uso responsável, assinatura, pagamentos, privacidade e encerramento.',
  path: '/termos',
})

const sections: LegalSection[] = [
  { id: 'responsavel', title: '1. Quem oferece o Luminix', content: <ResponsibleParty /> },
  {
    id: 'servico',
    title: '2. O que é a plataforma',
    content: (
      <>
        <p>
          O Luminix é uma plataforma de gestão para clínicas, salões, studios e profissionais. A
          experiência reúne configuração do estabelecimento, serviços, equipe, clientes e agenda,
          conforme os recursos disponibilizados em cada etapa.
        </p>
        <p>
          O Luminix não presta os procedimentos anunciados pelos estabelecimentos. Informações sobre
          tratamentos, profissionais, preços e condições de atendimento são de responsabilidade de
          quem oferece o serviço, sem afastar as responsabilidades legais de cada parte.
        </p>
        <p>
          O Luminix também oferece às clientes dos espaços um app e uma área no site para agendar,
          pagar e guardar a própria ficha de anamnese.
        </p>
      </>
    ),
  },
  {
    id: 'conta',
    title: '3. Sua conta e seus acessos',
    content: (
      <>
        <p>
          Informe dados corretos e mantenha-os atualizados. Quem cria ou administra um espaço deve
          ter autorização para representá-lo e cadastrar suas informações. A conta de gestão é
          destinada a pessoas com capacidade para assumir essas responsabilidades.
        </p>
        <p>
          Proteja sua senha e não compartilhe credenciais. O acesso de cada integrante da equipe
          depende dos vínculos e permissões atribuídos ao espaço. Ter uma conta não autoriza acesso
          aos dados de outros estabelecimentos.
        </p>
        <p>
          “Manter conectada” permite conservar a sessão no dispositivo. Evite essa opção em
          aparelhos compartilhados e use “Sair” ao terminar. Avise pelo canal confirmado de
          atendimento se suspeitar de uso indevido.
        </p>
      </>
    ),
  },
  {
    id: 'uso',
    title: '4. Uso responsável',
    content: (
      <>
        <p>
          Use a plataforma para finalidades legítimas. Não tente acessar contas alheias, contornar
          permissões, explorar vulnerabilidades, interromper o serviço, enviar conteúdo malicioso ou
          divulgar dados sem autorização.
        </p>
        <p>
          O estabelecimento é controlador dos dados das próprias clientes e responde por usá-los só
          para o atendimento, respeitar os direitos delas, pedir o aceite antes de enviar promoções
          e manter sigilo sobre fichas de saúde e documentos. A ficha apoia, mas não substitui, a
          avaliação do profissional, que continua responsável pelo procedimento.
        </p>
        <p>
          Não use a plataforma para spam, conteúdo ilegal, discriminação ou para guardar dados que
          não tenham relação com o atendimento.
        </p>
        <p>
          Você conserva os direitos sobre seu conteúdo. Seu envio permite ao Luminix processá-lo e
          exibi-lo na medida necessária à prestação do serviço. Não publique imagens, marcas ou
          outros materiais sem os direitos necessários.
        </p>
      </>
    ),
  },
  {
    id: 'pagamentos',
    title: '5. Valores, reservas e pagamentos',
    content: (
      <>
        <p>
          A assinatura do Luminix começa com 12 dias grátis, sem cartão. Depois, é cobrada por mês
          ou por ano, por Pix ou cartão, nos valores exibidos no momento da contratação. Pode ser
          cancelada a qualquer momento no painel; o acesso segue até o fim do período pago. Na
          primeira contratação, vale o direito de arrependimento de 7 dias (art. 49 do Código de
          Defesa do Consumidor).
        </p>
        <p>
          O plano inclui limites de uso justo, como 20 criativos de marketing feitos por IA por mês
          e por espaço (todos os formatos de um criativo contam uma vez; refazer conta como novo).
          Textos, legendas e ideias não entram nessa conta. Limites podem ser revistos com aviso
          prévio.
        </p>
        <p>
          Pagamentos de clientes a um espaço (sinal, pacotes, atendimentos) são processados pela
          Stripe na conta do próprio estabelecimento. As regras de sinal, cancelamento e falta são
          definidas pelo espaço e mostradas antes da reserva, sem afastar direitos do consumidor.
        </p>
      </>
    ),
  },
  {
    id: 'disponibilidade',
    title: '6. Disponibilidade e mudanças',
    content: (
      <>
        <p>
          A plataforma pode passar por manutenção, correções e alterações de funcionalidades.
          Serviços de terceiros e conexão à internet também podem afetar a disponibilidade. Não se
          promete funcionamento ininterrupto ou ausência total de falhas.
        </p>
        <p>
          Quando houver necessidade de restringir um acesso por segurança ou uso indevido, a medida
          deve ser proporcional ao risco. Sempre que possível e compatível com a proteção do
          serviço, serão informados o motivo e o caminho para esclarecimento.
        </p>
        <p>
          Não utilize a plataforma como canal de emergência ou substituto de orientação
          profissional. As responsabilidades por falhas e danos serão apuradas conforme a legislação
          aplicável, sem exclusão de direitos obrigatórios.
        </p>
      </>
    ),
  },
  {
    id: 'dados',
    title: '7. Privacidade e encerramento',
    content: (
      <>
        <p>
          O tratamento de dados é descrito na{' '}
          <Link href="/privacidade">Política de privacidade</Link>. Aceitar termos de uso não
          constitui autorização genérica para qualquer finalidade de tratamento ou para publicidade.
        </p>
        <p>
          Remover um vínculo com uma clínica, encerrar uma conta e cancelar um serviço ou assinatura
          são ações diferentes. Desinstalar um aplicativo ou deixar de acessar a plataforma não
          executa essas ações automaticamente.
        </p>
        <p>
          Solicitações de encerramento e de exercício de direitos serão tratadas pelo canal de
          atendimento confirmado. Alguns registros poderão precisar ser mantidos para cumprir
          obrigações ou resguardar direitos, conforme explicado na política.
        </p>
      </>
    ),
  },
  {
    id: 'atualizacoes',
    title: '8. Atualizações e legislação',
    content: (
      <>
        <p>
          A data e a versão no início desta página identificam o texto. Mudanças relevantes deverão
          ser comunicadas de forma adequada; quando necessário, haverá novo aceite antes da
          utilização do recurso afetado.
        </p>
        <p>
          Aplicam-se as leis brasileiras, inclusive as normas de proteção de dados e de defesa do
          consumidor quando cabíveis. Estes termos não impõem renúncia a direitos ou foro exclusivo
          que contrarie a legislação.
        </p>
        <p>
          A versão aceita da ficha de anamnese fica registrada com a data do aceite. Mudanças que
          afetem dados de saúde exigirão novo aceite.
        </p>
      </>
    ),
  },
]

export default function TermsPage() {
  return (
    <LegalPage
      title="Termos de uso"
      intro="O que você precisa saber sobre sua conta, o uso da plataforma e as responsabilidades de cada parte."
      sections={sections}
    />
  )
}
