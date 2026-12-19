import type { ReactNode } from 'react'
import { SiteHeader } from './site-header'
import { SiteFooter } from './site-footer'
import '../../app/marketing.css'

export type LegalSection = { id: string; title: string; content: ReactNode }

export function LegalPage({
  title,
  intro,
  sections,
  updatedAt = '10 de dezembro de 2026',
}: {
  title: string
  intro: string
  sections: LegalSection[]
  /** Data por extenso de quando ESTA página mudou pela última vez. */
  updatedAt?: string
}) {
  return (
    <div className="marketing" id="topo">
      <SiteHeader />
      <main className="legal-main" id="conteudo">
        <div className="legal-intro">
          <span className="section-kicker">TRANSPARÊNCIA, EM PALAVRAS SIMPLES</span>
          <h1>{title}</h1>
          <p>{intro}</p>
          <span className="legal-meta">
            Versão {LEGAL_VERSION} · Atualizada em {updatedAt}
          </span>
        </div>

        <div className="legal-layout">
          <nav className="legal-toc" aria-label="Nesta página">
            {sections.map((section) => (
              <a key={section.id} href={`#${section.id}`}>
                {section.title}
              </a>
            ))}
          </nav>
          <article className="legal-content">
            {sections.map((section) => (
              <section key={section.id} id={section.id}>
                <h2>{section.title}</h2>
                {section.content}
              </section>
            ))}
          </article>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}

/** Version of the terms and privacy policy recorded with each acceptance. */
export const LEGAL_VERSION = '1.0'
export const PRIVACY_CONTACT = 'contato@luminix.beauty'

export function ResponsibleParty() {
  return (
    <>
      <p>
        <strong>Plataforma:</strong> Luminix, software de gestão para clínicas, salões, studios e
        profissionais da beleza e do bem-estar.
      </p>
      <p>
        <strong>Responsável:</strong> KOMMITE DESENVOLVIMENTO DE SOFTWARE NAO CUSTOMIZAVEL LTDA,
        CNPJ 70.483.681/0001-71, Rua Pais Leme, 215, conj. 1713, Pinheiros, São Paulo/SP, 05424-150.
        <br />
        <strong>Canal de atendimento e privacidade (encarregado):</strong>{' '}
        <a href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>
      </p>
      <p>
        Para assuntos do atendimento prestado por um espaço (procedimento, horário, valores), fale
        também diretamente com o estabelecimento.
      </p>
    </>
  )
}
