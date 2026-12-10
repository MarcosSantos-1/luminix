# ADR-055 — Identificação na ficha, consentimento de dados de saúde e cookies

Status:
Accepted

Data:
2026-12-10

## Contexto

A ficha (ADR-030) pedia CPF a todas as clientes. Estrangeiras não têm CPF, e exigir o número de
quem só corta o cabelo cria atrito sem ganho. Espaços de estética e depilação, por outro lado,
querem saber quem está atendendo (por exemplo, espaços femininos que recebem homens na depilação).
As páginas de privacidade e termos ainda descreviam a fase de testes ("não pedimos CPF nem dados de
saúde"), e o aceite da ficha não separava o consentimento para dados sensíveis (LGPD, art. 11).

## Decisão

1. **Identificação só onde é preciso.** A etapa de CPF aparece em fichas de nível III e em espaços
   com serviço de depilação ou cera (`luminix.clinic_requires_identity`, migration 0137). Fichas
   básicas não pedem.
2. **CPF ou documento.** Quem não tem CPF envia a foto de um documento (passaporte, RNM, RG, CNH),
   guardada na conta (`client_profiles.identity_document`). A ficha recebe só o marcador
   `identityDocument: 'sent'`; a API recusa o marcador sem documento.
3. **Quem vê o documento.** Só a equipe com `client:manage` de um espaço que exige identificação e
   com quem a cliente compartilhou a ficha, sob demanda (`GET .../identity-document`).
4. **Bloqueio.** Em espaço que exige, a falta de CPF válido ou documento torna a ficha
   "incompleta" e impede agendar até a cliente se identificar.
5. **Contato e idade.** Celular brasileiro com DDD e 9 (ou número estrangeiro com "+"), e-mail
   validado; idade mínima de 12 anos para ter ficha própria (abaixo disso, LGPD art. 14).
6. **Consentimento destacado.** A tela final da ficha tem dois aceites: veracidade e "Consinto o uso
   dos meus dados de saúde", com link para a política. A API grava `consent: {at, version}` no
   registro (versão `1.0`).
7. **Cookies.** Só armazenamento essencial (login, preferências, etapas). Aviso informativo, sem
   botão de recusar, porque não há cookie opcional; página `/cookies` com a lista. Adotar qualquer
   cookie de publicidade ou análise identificável exige consentimento prévio e revisão desta ADR.
8. **Documentos legais 1.0** publicados com o responsável (Kommite, CNPJ 70.483.681/0001-71), canal
   `contato@luminix.beauty`, bases legais, fornecedores, retenção e direitos.

## Alternativas consideradas

- CPF para todas: descartado (estrangeiras, atrito em serviços simples).
- Validação do CPF na Receita: custo e dependência externa; o dígito verificador basta agora.
- Banner de consentimento com recusa: sem cookie opcional, seria teatro.

## Consequências positivas

Menos atrito na ficha básica, segurança onde importa e textos legais alinhados com o que o sistema
faz.

## Consequências negativas

Clientes de espaços que passam a exigir identificação precisam completar a ficha antes do próximo
agendamento. O documento fica como data URL no banco (TD-012).

## Riscos

- Os textos legais não passaram por revisão de advogado.
- A ficha preenchida pela equipe no painel não coleta o consentimento da cliente: a base é a tutela
  da saúde pelo profissional; o espaço é o controlador.
- Ainda não se registra a versão dos termos aceita no cadastro da dona e da cliente (só na ficha).

## Quando revisar esta decisão

Ao adotar qualquer ferramenta de análise ou publicidade, ao ligar a IA ao atendimento com acesso a
dados de clientes, ou se um espaço pedir identificação fora das regras acima.
