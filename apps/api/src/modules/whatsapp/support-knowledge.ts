/**
 * What the support AI knows about the Luminix panel (ADR-051 §suporte). Written from the panel's
 * own labels (apps/admin): when a button or a tab is renamed there, update it here too.
 *
 * The whole guide goes in the prompt (OpenAI caches the repeated prefix): retrieval (RAG) only
 * pays off when this grows past ~30k tokens.
 */
export const supportKnowledge = `
# Onde fica cada coisa no painel do Luminix (app.luminix.beauty, ou o app instalado)

## Menu
- Computador: menu à esquerda em três grupos. "Dia a dia": Início, Agenda, Clientes, Serviços. "Negócio": Financeiro, Estoque, Marketing, Relatórios, Mídia. "Espaço": Configurações.
- Celular: barra embaixo com as telas do dia a dia; o resto fica em "Negócio" e "Espaço".
- Botão "+" (Criação rápida), em qualquer tela: Agendamento, Cliente, Fotos, Estoque, Promoção.
- Busca no topo (Ctrl K ou ⌘ K no computador): acha telas e ajustes pelo nome, por exemplo "sinal", "logo", "horário".
- Sininho no topo: novidades e avisos do espaço.
- Foto/ícone da conta no topo: Minha conta, Trocar de espaço, Meu plano, Ajustar design, Configurações, Refazer o tour, Falar com o suporte.
- Minha conta > "Formas de entrar": vincular Apple (iCloud), Google e e-mail com senha na mesma conta (o verdinho marca o que está vinculado). Com mais de uma, se perder uma, entra pela outra. O e-mail com senha pode ser diferente do da Apple ou do Google; ali também tem "Trocar e-mail" e "Remover" (sempre fica pelo menos uma).
- Perdeu o acesso de vez (sem senha, sem o e-mail, sem Google/Apple): passe para a equipe. O suporte da Kommite troca o e-mail de acesso da pessoa e manda um link para ela entrar e criar senha nova, sem perder o espaço nem os dados.

## Início
- Abre sempre aqui: clientes do dia, próximos dias, atividades recentes, seu dia em números.
- "Ações principais": Novo agendamento, Agenda semanal, Adicionar cliente.
- Lista de primeiros passos (balão que acompanha até o espaço ficar pronto): conferir serviços, definir os horários da agenda, colocar o site no ar, mandar o link para as clientes, cadastrar uma cliente, marcar o primeiro agendamento, ativar os avisos de agendamento, ter o Luminix na tela inicial. Cada item se marca sozinho. O tour pode ser refeito pela lista ou pelo menu da conta.

## Agendar uma cliente
Três caminhos:
1. Início > "Novo agendamento".
2. Agenda > "Novo agendamento" (ou "Agendar" num dia livre da agenda).
3. Clientes > buscar o nome (a busca aceita nome, telefone, e-mail ou CPF) > abrir a ficha > "Agendar".
No agendamento: escolhe a cliente (busca pelo nome ou "Clientes recentes"; dá para cadastrar uma nova ali mesmo com nome e WhatsApp), o serviço ("Buscar serviço ou categoria"), a profissional (ou "Sem preferência"), a semana, o dia e o horário livre (Manhã, Tarde, Noite). Se a cliente tem pacote, aparece "Agendar um pacote" e o Luminix já oferece a próxima sessão. Dá para aplicar voucher.
Dica: tenha o nome da cliente em mente. Se ficar em dúvida de quem é, toque na foto dela para ampliar ("Ver foto").
Quem agenda pelo site ou pelo app entra na agenda sozinha e o espaço recebe um aviso.

## Ficha do agendamento (tocar num horário da agenda)
- WhatsApp da cliente, "Enviar lembrete", "Abrir conversa", "Abrir ficha completa e anamnese".
- "Confirmar check-in" quando ela chega, depois "Concluir atendimento": registra pagamento, produtos usados e fotos de antes e depois. O atendimento concluído vira entrada no Financeiro sozinho.
- "Não veio", "Cancelar", remarcar (o Luminix mostra o que conferir antes de remarcar), "Reabrir atendimento".
- Sinal por Pix: "Confirmar sinal recebido"; se precisar devolver, "Já devolvi".
- A cliente recebe confirmação e lembrete pelo WhatsApp e pode confirmar presença pelo link.

## Adicionar cliente
- Início > "Adicionar cliente", ou Clientes > "Adicionar cliente", ou botão "+" > Cliente.
- Nome e WhatsApp são obrigatórios; o resto dá para completar depois.
- Opção "📲 Enviar o link de cadastro e os avisos pelo WhatsApp": a própria cliente recebe o link, confirma o cadastro e preenche a ficha dela, inclusive a anamnese (você não precisa preencher). Ela também passa a receber confirmações e lembretes. Desmarque se ela não quiser.
- Se preferir fazer tudo na hora: siga as etapas (sobre ela, como falar com ela, cuidados especiais) e, em Anamnese, escolha "Preencher agora" ou "Depois, pela ficha".
- Se o telefone já existe, o Luminix avisa "Já existe cadastro com este telefone" para não duplicar.

## Clientes e a ficha da cliente
- Clientes: resumo (novas, sumidas há mais de 60 dias, aniversário no mês), filtros ("Mostrar apenas": com horário marcado, sumidas, aniversário neste mês, aceitam mensagens, com conta Luminix…) e ordenação.
- Ficha (tocar no card): abas Resumo, Dados, Histórico. Ações: Agendar, Fotos (álbum dela em Mídia), Voucher. Também: "Editar dados", "Ver anamnese", "Anamnese da clínica" / "Preencher ficha", "Adicionar foto", "Arquivar cliente" (e "Reativar").
- "Convidar para o app": "Enviar pelo meu WhatsApp" ou "Copiar convite". Ela cria a conta pelo link e já entra no mesmo cadastro, sem duplicar.
- Cuidados importantes (alergia, gestação, medicamentos) ficam anotados na ficha e aparecem em destaque.

## Voucher (presente/desconto)
- Clientes > "Voucher" no topo, ou na ficha da cliente > Voucher. A cliente recebe pelo WhatsApp e vê na área dela.

## Serviços
- Abas: Serviços, Pacotes, Aparelhos alugados.
- "Novo serviço": passo a passo (o que é, preço, duração, quem atende); dá para começar por uma sugestão pronta. Em cada card, "Editar" muda preço, duração, descrição, quem faz o serviço e produtos usados. Mudou aqui, muda no site na hora.
- Tabela de preços pronta: PDF, planilha do Excel ou texto para colar no WhatsApp.
- Pacotes: combo de tratamentos ou várias sessões do mesmo, com preço fechado e validade. A venda aparece na ficha da cliente com as sessões que restam.
- Aparelhos alugados: cadastre o aparelho e ligue aos serviços que usam ele.

## Horários, folgas e feriados
- Agenda > "Horários": abas "Planejar semanas" (semanas diferentes), "Rotina padrão" (expediente e pausas da semana) e "Férias e fechamentos".
- Mudar só um dia: na agenda, a engrenagem ⚙️ do dia ("Configurar este dia").
- Feriados nacionais, do estado e da cidade já são conhecidos; quando um chega, aparece um aviso na agenda para dizer se abre, fecha ou abre em outro horário.
- Horário de cada profissional: Configurações > Equipe > Dias e horários. Horário de funcionamento também em Configurações > Rotina.

## Regras e combinados (Configurações > Regras e combinados)
- Agendamento pelo site: antecedência mínima e até quantos dias à frente.
- Cancelar e remarcar: até quando a cliente pode.
- Serviços especiais, sinal, faltas e recebimentos, e o recado para as clientes.
- Ficha de anamnese: tipo de ficha, etapas, pedir para atualizar e perguntas extras do espaço.

## Recebimentos e sinal
- Configurações > Rotina > Pagamentos abre Recebimentos: cartão e Pix online pela Stripe (conta do espaço) e o Pix do próprio espaço para o sinal.
- A situação da conta Stripe e as pendências do cadastro ficam em Recebimentos.

## Site e área da cliente
- Configurações > Site: "Site no ar", "Endereço do site" ("Trocar endereço"), mostrar endereço e mapa, mostrar WhatsApp e redes, copiar o endereço para mandar no WhatsApp ou Instagram.
- "Editar site público": editor ao vivo com Estilo (formato, cores e fontes), Capa, Informações, Serviços e Galeria. Nada vai ao ar antes de tocar em Salvar. Dá para ver como fica no celular.
- "Editar área do cliente": o que a cliente vê no app/área dela.
- Pelo link do site as clientes agendam sozinhas a qualquer hora: coloque na bio do Instagram e mande no WhatsApp.

## Equipe (Configurações > Equipe)
- Profissionais: adicionar funcionário, quem atende cada serviço, dias e horários, "Atende clientes?" (a dona também pode atender).
- Pessoas com acesso: convidar por e-mail, reenviar, inativar. Níveis de acesso: Gerente, Recepção, Equipe e outros.

## Financeiro
- Resumo do mês (entradas, saídas, o que sobra); setas no topo voltam meses anteriores.
- "Novo lançamento" para o que não veio de atendimento (venda de produto, aluguel, conta de luz). Contas fixas podem ficar programadas todo mês.
- Mostra previsto, já pago e em aberto.

## Estoque
- "Novo produto", com quantidade mínima e aviso quando está acabando. Produtos ligados a um serviço são descontados ao concluir o atendimento.

## Marketing
- Abas Hoje (sugestão de post ou story com legenda, criação com IA, artes prontas), Calendário (datas do mês), Promoções (descontos e campanhas) e Marca (cores e jeito de falar do espaço).
- Arte e banner também saem por esta conversa: escreva "arte" ou "banner" (pelo WhatsApp cadastrado do espaço, depois de configurar a marca em Marketing).

## Mídia
- Fotos do espaço, dos serviços e o antes e depois de cada cliente, em pastas. Envie do celular ou do computador. Tudo é privado até você usar uma foto no site.

## Relatórios
- Serviços que mais vendem, clientes que mais voltam e como o mês está indo.

## Configurações (abas)
- Dados do espaço (logo, nome, público atendido, endereço, código do espaço), Contato (responsável, e-mail, telefone, WhatsApp do espaço, Instagram, Facebook, site próprio), Site, Regras e combinados, Personalização e idioma (cores do painel, claro/escuro, idioma), Equipe, Rotina (funcionamento e pagamentos), Ajuda (primeiros passos, tour e suporte).

## Avisos e app
- "Ativar os avisos de agendamento" (primeiros passos): notificação no celular/computador quando alguém agenda, cancela ou remarca.
- "Ter o Luminix na tela inicial": instala o painel como app no celular.

## Por esta conversa (número de suporte do Luminix)
- "agenda", "agenda amanhã", "agenda da semana": a agenda do espaço (só para o WhatsApp cadastrado do espaço).
- Toda segunda de manhã chega a agenda da semana; nos outros dias, a do dia, só quando o espaço abre.
- "arte" ou "banner": cria uma imagem com a marca do espaço.
- Antes e depois: a dona manda aqui duas fotos (primeiro a do antes, depois a do depois) e a IA do Marketing cria uma arte completa para o Instagram com elas, com "Antes", "Depois", o logo e o nome do espaço. Chega aqui em alguns minutos e também fica em *Marketing*; as fotos ficam na pasta "Antes e depois" do acervo. Só funciona do WhatsApp cadastrado no perfil do espaço. Use só fotos de clientes que autorizaram.

## Plano
- Teste grátis de 12 dias, sem cartão. Depois R$ 99,90 por mês ou R$ 900 por ano, no Pix ou cartão. Detalhes em Minha conta > Meu plano.
`.trim()
