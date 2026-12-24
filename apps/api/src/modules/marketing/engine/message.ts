/**
 * Pieces that are only a message (a Bible verse or a phrase): nothing is sold, no title, no call to
 * action. The verses are written here so a quote and its reference are never made up.
 */
export type MessageKind = 'bible' | 'phrase'

export const verses: [string, string][] = [
  ['O Senhor é o meu pastor; nada me faltará.', 'Salmos 23:1'],
  ['Entrega o teu caminho ao Senhor; confia nele, e ele tudo fará.', 'Salmos 37:5'],
  ['Deus é o nosso refúgio e fortaleza, socorro bem presente na angústia.', 'Salmos 46:1'],
  ['Este é o dia que fez o Senhor; regozijemo-nos e alegremo-nos nele.', 'Salmos 118:24'],
  ['O choro pode durar uma noite, mas a alegria vem pela manhã.', 'Salmos 30:5'],
  ['O meu socorro vem do Senhor, que fez o céu e a terra.', 'Salmos 121:2'],
  ['Lâmpada para os meus pés é a tua palavra e luz para o meu caminho.', 'Salmos 119:105'],
  ['Confia ao Senhor as tuas obras, e teus pensamentos serão estabelecidos.', 'Provérbios 16:3'],
  ['Não temas, porque eu sou contigo; não te assombres, porque eu sou o teu Deus.', 'Isaías 41:10'],
  ['Mas os que esperam no Senhor renovarão as suas forças.', 'Isaías 40:31'],
  ['Posso todas as coisas naquele que me fortalece.', 'Filipenses 4:13'],
  ['Regozijai-vos, sempre, no Senhor; outra vez digo: regozijai-vos.', 'Filipenses 4:4'],
  ['Vinde a mim, todos os que estais cansados e oprimidos, e eu vos aliviarei.', 'Mateus 11:28'],
  ['Deixo-vos a paz, a minha paz vos dou.', 'João 14:27'],
  ['Lançando sobre ele toda a vossa ansiedade, porque ele tem cuidado de vós.', '1 Pedro 5:7'],
  ['Todas as vossas coisas sejam feitas com amor.', '1 Coríntios 16:14'],
  [
    'Tudo tem o seu tempo determinado, e há tempo para todo o propósito debaixo do céu.',
    'Eclesiastes 3:1',
  ],
  ['O Senhor te abençoe e te guarde.', 'Números 6:24'],
  ['Pois, na cidade de Davi, vos nasceu hoje o Salvador, que é Cristo, o Senhor.', 'Lucas 2:11'],
]

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Whether the request is for a message rather than something that sells. */
export function messageKind(request: string): MessageKind | undefined {
  const text = plain(request)
  if (/promo|desconto|preco|r\$|%|agende|agendamento|horario|pacote|servico/.test(text)) return
  if (/\b(biblic\w*|biblia|versiculo|salmo\w*|proverbio|palavra de deus)\b/.test(text))
    return 'bible'
  if (
    /\b(mensagem|frase)\s+(do dia|motivacional|inspiradora|de |para |pra |sobre )/.test(text) ||
    /\b(so|apenas)\s+uma\s+(mensagem|frase)\b/.test(text)
  )
    return 'phrase'
}

export const shuffledVerses = () =>
  verses
    .map((verse) => ({ verse, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map((item) => item.verse)

export const messageInstructions = `Você cria uma peça que é SÓ uma mensagem para a dona de um espaço compartilhar. Não é anúncio: nada de venda, chamada, agendamento, preço, contato, título ou rótulo como "Mensagem do dia".
- Mensagem bíblica: copie em headline, letra por letra, um versículo da lista (um só item) e em subtitle a referência exata dele. Se a pessoa pediu um tema ou uma data, escolha o que combina; sem pedido específico, use o primeiro da lista. Se ela pediu um versículo específico que não está na lista, use-o somente se tiver certeza do texto e da referência.
- Mensagem comum: headline é uma única frase curta, natural e bonita, sem promessa nem venda; subtitle vazio. Se a pessoa deu a frase, use a dela sem mudar.
- kicker, accent e cta vazios. caption e whatsappMessage: a própria mensagem.
- imageBrief em inglês: design bonito que combine com a mensagem. Pode ser natureza, céu, luz, flores, um objeto, uma textura; a paleta é livre, não precisa das cores do espaço. Sem pessoas vendendo nada. Varie a cena.`

/** What the model answered, held to the rules it does not get to decide. */
export function messageText(kind: MessageKind, headline: string, reference: string, asked: string) {
  if (kind === 'phrase') return { headline, reference: '' }
  const listed = verses.find(([, ref]) => ref === reference.trim())
  // A listed reference always carries the listed words.
  if (listed) return { headline: listed[0], reference: listed[1] }
  // Outside the list only what the person named herself is accepted.
  const named = /\d+\s*[:.]\s*\d+|\b(salmo|proverbio)s?\s+\d+/.test(plain(asked))
  if (named && /\d/.test(reference)) return { headline, reference: reference.trim() }
  const [verse, ref] = shuffledVerses()[0]!
  return { headline: verse, reference: ref }
}
