import { siteLayout } from '@luminix/contracts/site-layout'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getPreviewClinic, isShowcase, previewThemeOverride } from '../../../../lib/preview-clinic'
import { ClinicCatalogHeader, ClinicTopNav } from '../clinic-nav'
import { ClinicServices, ClinicWhatsAppButton } from '../clinic-services'
import { ClinicPackages } from '../clinic-packages'
import { loadPublicClinic } from '../../../../lib/load-public-clinic'
import { serviceDisplayPhotos } from '../../../../lib/clinic-categories'
import {
  bookableServices,
  clinicTheme,
  groupServices,
  whatsappLink,
} from '../../../../lib/public-clinic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ clinica: string }>
}): Promise<Metadata> {
  const { clinica } = await params
  const clinic = await loadPublicClinic(clinica)
  const searchable = clinic?.searchable === true
  return {
    title: clinic ? `Serviços e valores · ${clinic.name}` : 'Catálogo de serviços',
    description: clinic ? `Serviços, preços e duração em ${clinic.name}.` : undefined,
    alternates: searchable ? { canonical: `/c/${clinic.slug}/servicos` } : undefined,
    robots: { index: searchable, follow: searchable },
  }
}

export default async function ServiceCatalog({
  params,
  searchParams,
}: {
  params: Promise<{ clinica: string }>
  searchParams: Promise<{ tema?: string | string[] }>
}) {
  const { clinica } = await params
  const clinic = await loadPublicClinic(clinica)
  const theme = previewThemeOverride(clinica, (await searchParams).tema)
  const themeQuery = theme ? `?tema=${theme}` : ''
  if (!clinic) notFound()
  const groups = groupServices(bookableServices(clinic.services))
  const photos = serviceDisplayPhotos(clinic)
  const promos = bookableServices(clinic.services).filter(
    (service) => service.promoPercent && service.promoPriceCents != null,
  )
  const contact = whatsappLink(clinic.whatsapp)
  return (
    <main
      className="clinic-site clinic-catalog"
      data-theme={theme ?? clinicTheme(clinic.theme)}
      data-surface={siteLayout(clinic.layout).surface}
      data-font={siteLayout(clinic.layout).font}
      data-radius={siteLayout(clinic.layout).radius}
    >
      <ClinicTopNav clinic={clinic} active="servicos" themeQuery={themeQuery} />
      <ClinicCatalogHeader
        clinic={clinic}
        title="Catálogo de serviços"
        subtitle="Conheça tudo o que fazemos. Toque em um serviço para ver detalhes e agendar."
        backHref={`/c/${encodeURIComponent(clinica)}${themeQuery}#servicos`}
        whatsapp={contact}
      />
      <div className="clinic-services">
        {promos.length ? (
          <section className="clinic-category" id="promocoes">
            <div className="clinic-category-heading">
              <span className="clinic-category-number" aria-hidden>
                %
              </span>
              <h2>Promoções</h2>
              <p>Condições especiais por tempo limitado.</p>
            </div>
            <ClinicServices
              services={promos}
              photos={Object.fromEntries(photos)}
              slug={clinic.slug}
              name={clinic.name}
              logoUrl={clinic.logoUrl}
              whatsapp={contact}
            />
          </section>
        ) : null}
        {groups.length ? (
          <>
            <nav className="clinic-categories" aria-label="Categorias de serviços">
              {promos.length ? (
                <a href="#promocoes">
                  Promoções <span>{promos.length}</span>
                </a>
              ) : null}
              {clinic.packages?.length ? (
                <a href="#pacotes">
                  Pacotes <span>{clinic.packages.length}</span>
                </a>
              ) : null}
              {groups.map(({ anchor, name, items }) => (
                <a key={anchor} href={`#${anchor}`}>
                  {name} <span>{items.length}</span>
                </a>
              ))}
            </nav>
            {groups.map((group, index) => (
              <section className="clinic-category" key={group.anchor} id={group.anchor}>
                <div className="clinic-category-heading">
                  <span className="clinic-category-number" aria-hidden>
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <h2>{group.name}</h2>
                  <p>{group.introduction}</p>
                </div>
                <ClinicServices
                  services={group.items}
                  photos={Object.fromEntries(photos)}
                  slug={clinic.slug}
                  name={clinic.name}
                  logoUrl={clinic.logoUrl}
                  whatsapp={whatsappLink(clinic.whatsapp)}
                />
              </section>
            ))}
          </>
        ) : (
          <p className="clinic-empty">O catálogo está sendo preparado.</p>
        )}
        {clinic.packages?.length ? (
          <ClinicPackages
            packages={clinic.packages}
            slug={clinic.slug}
            name={clinic.name}
            logoUrl={clinic.logoUrl}
            whatsapp={contact}
          />
        ) : null}
        <p className="clinic-service-note">
          Confirme valores e disponibilidade com o estabelecimento.
        </p>
      </div>
      {whatsappLink(clinic.whatsapp) && (!getPreviewClinic(clinica) || isShowcase(clinica)) ? (
        <ClinicWhatsAppButton href={whatsappLink(clinic.whatsapp)!} />
      ) : null}
    </main>
  )
}
