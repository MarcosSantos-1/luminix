import { CalendarRange, Check, Layers, Sparkle } from 'lucide-react'
import type { PublicPackage } from '../../../lib/public-clinic'
import { ClinicSpaceLink } from './clinic-space-link'
import { WhatsAppIcon } from './clinic-services'

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** What the same sessions cost one by one, when every service has a fixed price. */
function singlePrice(item: PublicPackage) {
  if (!item.items.length || item.items.some((entry) => entry.priceType !== 'fixed')) return null
  return item.items.reduce((sum, entry) => sum + entry.priceCents * entry.sessions, 0)
}

/** "Pacotes": sessions of one service or a combo, sold by the space. */
export function ClinicPackages({
  packages,
  slug,
  name,
  logoUrl,
  whatsapp,
  edit,
}: {
  packages: PublicPackage[]
  slug: string
  name: string
  logoUrl: string | null
  whatsapp: string | null
  edit?: { 'data-edit'?: string }
}) {
  if (!packages.length) return null
  return (
    <section className="clinic-packages" id="pacotes" aria-labelledby="packages-title" {...edit}>
      <div className="clinic-section-heading">
        <span className="clinic-kicker">PACOTES</span>
        <h2 id="packages-title">Pacotes e combos</h2>
        <p>Mais sessões, melhor valor. Pergunte como usar.</p>
      </div>
      <div className="clinic-package-grid">
        {packages.map((item, index) => {
          const single = singlePrice(item)
          const saving =
            single && single > item.priceCents
              ? Math.round(((single - item.priceCents) / single) * 100)
              : 0
          const combo = item.kind === 'combo'
          const perSession =
            !combo && item.sessions > 1 ? money.format(item.priceCents / item.sessions / 100) : null
          return (
            <article
              key={item.id}
              className={`clinic-package${index === 0 && packages.length > 1 ? ' is-featured' : ''}`}
            >
              <header>
                <span className="clinic-package-badge">
                  {combo ? <Layers size={13} aria-hidden /> : <Sparkle size={13} aria-hidden />}
                  {combo ? 'Combo' : `${item.sessions} sessões`}
                </span>
                {saving >= 5 ? <span className="clinic-package-save">-{saving}%</span> : null}
              </header>
              <h3>{item.name}</h3>
              <ul>
                {item.items.map((entry) => (
                  <li key={entry.serviceId}>
                    <Check size={15} aria-hidden />
                    <span>
                      {entry.sessions > 1 ? `${entry.sessions}× ` : ''}
                      {entry.name}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="clinic-package-price">
                {single && saving >= 5 ? <s>{money.format(single / 100)}</s> : null}
                <strong>{money.format(item.priceCents / 100)}</strong>
                {perSession ? <small>{perSession} por sessão</small> : null}
              </div>
              {item.validityDays ? (
                <p className="clinic-package-validity">
                  <CalendarRange size={14} aria-hidden /> Válido por {item.validityDays} dias
                </p>
              ) : null}
              <div className="clinic-package-actions">
                {whatsapp ? (
                  <a
                    className="clinic-package-cta"
                    href={`${whatsapp}?text=${encodeURIComponent(`Olá! Tenho interesse no pacote ${item.name}.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <WhatsAppIcon size={16} /> Quero este pacote
                  </a>
                ) : (
                  <ClinicSpaceLink
                    className="clinic-package-cta"
                    href={`/cliente?espaco=${encodeURIComponent(slug)}`}
                    name={name}
                    logoUrl={logoUrl}
                  >
                    Ver no Meu Espaço
                  </ClinicSpaceLink>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
