import { siteLayout } from '@luminix/contracts/site-layout'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getPreviewClinic, previewThemeOverride } from '../../../../lib/preview-clinic'
import { ClinicCatalogHeader, ClinicTopNav } from '../clinic-nav'
import { ClinicServices, ClinicWhatsAppButton } from '../clinic-services'
import { loadPublicClinic } from '../../../../lib/load-public-clinic'
import {
  bookableServices,
  clinicServicePhotos,
  clinicTheme,
  groupServices,
  whatsappLink,
} from '../../../../lib/public-clinic'

export const metadata: Metadata = {
  title: 'Catálogo de serviços',
  robots: { index: false, follow: false },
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
  const photos = clinicServicePhotos(clinic)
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
      />
      <div className="clinic-services">
        {groups.length ? (
          <>
            <nav className="clinic-categories" aria-label="Categorias de serviços">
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
        <p className="clinic-service-note">
          Confirme valores e disponibilidade com o estabelecimento.
        </p>
      </div>
      {whatsappLink(clinic.whatsapp) && !getPreviewClinic(clinica) ? (
        <ClinicWhatsAppButton href={whatsappLink(clinic.whatsapp)!} />
      ) : null}
    </main>
  )
}
