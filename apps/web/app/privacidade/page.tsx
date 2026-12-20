import type { Metadata } from 'next'
import Link from 'next/link'
import { marketingMetadata } from '../../lib/site'
import {
  LegalPage,
  PRIVACY_CONTACT,
  ResponsibleParty,
  type LegalSection,
} from '../../components/marketing/legal-page'

export const metadata: Metadata = marketingMetadata({
  title: 'Política de privacidade',
  description:
    'Como o Luminix trata dados pessoais, inclusive dados de saúde da ficha de anamnese, e como exercer seus direitos (LGPD).',
  path: '/privacidade',
})

const sections: LegalSection[] = [
  { id: 'responsavel', title: '1. Responsável e contato', content: <ResponsibleParty /> },
  {
    id: 'papeis',
    title: '2. Quem decide sobre cada dado',
    content: (
      <>
        <p>
          <strong>Luminix como controlador:</strong> contas de gestão (donas, equipe), contas de
          clientes no app e no site, autenticação, segurança, faturamento da assinatura e a ficha
          que a cliente guarda na própria conta para reaproveitar em vários espaços.
        </p>
        <p>
          <strong>Luminix como operador:</strong> dados que um estabelecimento cadastra ou recebe
          para atender (agenda, histórico, fotos de procedimento, ficha da clínica, financeiro).
          Nesses casos o estabelecimento é o controlador e o Luminix trata os dados conforme as
          instruções dele e este documento.
        </p>
        <p>
          Cada estabelecimento só vê os próprios clientes. A ficha guardada na conta da cliente só
          chega a um espaço quando ela escolhe compartilhá-la, e pode deixar de compartilhar.
        </p>
      </>
    ),
  },
  {
    id: 'informacoes',
    title: '3. Quais dados tratamos',
    content: (
      <ul>
        <li>
          <strong>Cadastro:</strong> nome, e-mail, celular, foto, data de nascimento e sexo
          biológico.
        </li>
        <li>
          <strong>Identificação:</strong> CPF ou, para quem não tem CPF, a foto de um documento.
          Pedimos só em fichas completas (estética, massagem e similares) e em espaços que fazem
          depilação, para a segurança da cliente e da equipe. Fichas básicas (cabelo, unhas,
          sobrancelhas, cílios) não pedem identificação.
        </li>
        <li>
          <strong>Ficha de anamnese (dados de saúde):</strong> alergias, doenças, medicamentos,
          gestação, condições de pele, hábitos e objetivos, conforme o nível que o espaço pede.
        </li>
        <li>
          <strong>Atendimento:</strong> horários, serviços, profissional, valores, pagamentos,
          pacotes, endereço do atendimento em domicílio e fotos de resultado e de antes e depois.
        </li>
        <li>
          <strong>Mensagens:</strong> conversas e avisos por WhatsApp, e-mail e notificações do app.
        </li>
        <li>
          <strong>Estabelecimento:</strong> dados do espaço, equipe, serviços, estoque, finanças,
          marca e conteúdos de marketing.
        </li>
        <li>
          <strong>Técnicos:</strong> registros de acesso, dispositivo, navegador e eventos de
          segurança e auditoria.
        </li>
      </ul>
    ),
  },
  {
    id: 'saude',
    title: '4. Dados de saúde e de identificação',
    content: (
      <>
        <p>
          Dados de saúde são dados sensíveis (art. 11 da LGPD). Usamos a ficha apenas para que o
          profissional ofereça um atendimento seguro: identificar contraindicações, alergias e
          cuidados antes de um procedimento. Não usamos esses dados para publicidade, perfilamento,
          venda ou treinamento de inteligência artificial.
        </p>
        <p>
          Ao salvar a ficha, a cliente dá um consentimento específico e destacado para esse uso. A
          data e a versão do aceite ficam registradas. O consentimento pode ser revogado a qualquer
          momento apagando a ficha ou a conta; o espaço pode, nesse caso, recusar um procedimento
          que dependa dessas informações.
        </p>
        <p>
          O documento de identidade fica guardado de forma privada e só é exibido à equipe de um
          espaço que exige identificação e com quem a cliente compartilhou a ficha, a pedido de
          alguém com permissão para gerir clientes.
        </p>
        <p>
          Menores de 18 anos devem preencher a ficha com um responsável. Não aceitamos ficha de
          pessoas com menos de 12 anos.
        </p>
      </>
    ),
  },
  {
    id: 'finalidades',
    title: '5. Para que usamos e com qual base legal',
    content: (
      <ul>
        <li>
          <strong>Prestar o serviço contratado</strong> (agenda, ficha, pagamentos, avisos):
          execução de contrato.
        </li>
        <li>
          <strong>Dados de saúde da ficha:</strong> consentimento específico e destacado da titular
          e, quando aplicável, tutela da saúde por profissional da área.
        </li>
        <li>
          <strong>Segurança, prevenção a fraude e auditoria:</strong> legítimo interesse e
          cumprimento de obrigação legal (inclusive a guarda de registros de acesso pelo Marco Civil
          da Internet).
        </li>
        <li>
          <strong>Notas, recibos e registros financeiros:</strong> cumprimento de obrigação legal.
        </li>
        <li>
          <strong>Mensagens promocionais</strong> do espaço (aniversário, saudade, campanhas):
          somente com o aceite de novidades da cliente, que pode ser retirado a qualquer momento.
        </li>
      </ul>
    ),
  },
  {
    id: 'whatsapp',
    title: '6. WhatsApp, mensagens e inteligência artificial',
    content: (
      <>
        <p>
          Os avisos de agendamento, lembretes, clientes do dia e as artes de marketing são enviados
          pelo número de atendimento do Luminix no WhatsApp. Mensagens promocionais só vão para quem
          aceitou recebê-las.
        </p>
        <p>
          Recursos de IA (criação de artes e textos de marketing, respostas do atendimento) usam
          provedores de modelos de linguagem. Enviamos só o necessário para a tarefa, como serviços,
          preços e a marca do espaço. Fichas de saúde e documentos nunca são enviados a esses
          provedores.
        </p>
      </>
    ),
  },
  {
    id: 'fornecedores',
    title: '7. Fornecedores e transferência internacional',
    content: (
      <>
        <p>
          Usamos Google Firebase (autenticação), Neon (banco de dados, em São Paulo), Fly.io e
          Vercel (hospedagem e métricas de visitas e velocidade, sem cookies), Cloudflare R2
          (arquivos), Stripe (pagamentos), Resend (e-mails), Meta (WhatsApp e Instagram), OpenAI (IA
          de marketing), Google Maps (endereços), Google Analytics (estatísticas das páginas de
          apresentação, só se você permitir) e Pixel da Meta (medição dos anúncios do Luminix, só se
          você permitir). Cada um recebe só o necessário para sua função.
        </p>
        <p>
          Alguns desses fornecedores tratam dados fora do Brasil. Essas transferências se apoiam nas
          cláusulas contratuais e garantias oferecidas por eles, conforme o art. 33 da LGPD e a
          regulamentação da ANPD. Não vendemos dados pessoais.
        </p>
      </>
    ),
  },
  {
    id: 'cookies',
    title: '8. Cookies e armazenamento no navegador',
    content: (
      <p>
        Usamos cookies e armazenamento local essenciais: manter você conectada, lembrar preferências
        e guardar etapas em andamento. Nas páginas de apresentação do Luminix, e só se você permitir
        no aviso, usamos também o Google Analytics para contar visitas e cliques, sem personalização
        de anúncios, e o Pixel da Meta para medir quantas pessoas que viram um anúncio do Luminix
        chegaram ao site e clicaram em criar conta. Nenhum dos dois roda na área da cliente, no
        painel nem nos sites dos espaços, e dados de clientes dos espaços não são enviados a eles.
        Você pode mudar a escolha quando quiser. Veja a lista completa em{' '}
        <Link href="/cookies">Política de cookies</Link>.
      </p>
    ),
  },
  {
    id: 'retencao',
    title: '9. Por quanto tempo guardamos',
    content: (
      <>
        <ul>
          <li>Conta e ficha: enquanto a conta existir.</li>
          <li>
            Ficha de saúde: segue a validade definida pelo espaço; a cliente pode apagá-la quando
            quiser.
          </li>
          <li>Registros de acesso: pelo menos 6 meses, como exige o Marco Civil da Internet.</li>
          <li>
            Registros financeiros e fiscais: pelo prazo exigido pela legislação tributária (em geral
            5 anos), sem o nome da cliente quando a conta for excluída.
          </li>
          <li>Cópias de segurança: apagadas no ciclo de retenção do provedor do banco.</li>
        </ul>
        <p>
          Ao excluir a conta, apagamos cadastro, contato, foto, fichas, documento, endereço, cartões
          salvos e avisos. Horários futuros são cancelados.
        </p>
      </>
    ),
  },
  {
    id: 'seguranca',
    title: '10. Segurança',
    content: (
      <p>
        Usamos conexão criptografada, isolamento de dados por estabelecimento no próprio banco,
        permissões por cargo, arquivos privados com links temporários e registros de auditoria. Em
        caso de incidente com risco relevante, comunicaremos as pessoas afetadas e a ANPD nos prazos
        previstos.
      </p>
    ),
  },
  {
    id: 'direitos',
    title: '11. Seus direitos',
    content: (
      <>
        <p>
          Você pode pedir confirmação e acesso aos dados, correção, anonimização, bloqueio ou
          eliminação, portabilidade, informação sobre compartilhamento e revogação do consentimento,
          além de revisão de decisões automatizadas (art. 18 da LGPD). Boa parte disso está no
          próprio app: editar dados, apagar a ficha, deixar de compartilhar com um espaço e excluir
          a conta.
        </p>
        <p>
          Para o restante, escreva para <a href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>.
          Respondemos em até 15 dias. Pode ser necessária uma verificação de identidade. Você também
          pode reclamar à{' '}
          <a href="https://www.gov.br/anpd/pt-br">Autoridade Nacional de Proteção de Dados</a>.
        </p>
      </>
    ),
  },
  {
    id: 'mudancas',
    title: '12. Mudanças nesta política',
    content: (
      <p>
        Mudanças relevantes serão avisadas no app e no painel. Quando uma mudança afetar o uso dos
        dados de saúde, pediremos um novo consentimento. Referência:{' '}
        <a href="https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm">
          Lei 13.709/2018 (LGPD)
        </a>
        .
      </p>
    ),
  },
]

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Política de privacidade"
      intro="Quais dados passam pelo Luminix, por que são necessários e como você cuida deles."
      sections={sections}
      updatedAt="20 de dezembro de 2026"
    />
  )
}
