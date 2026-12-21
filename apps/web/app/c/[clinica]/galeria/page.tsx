import { siteLayout } from '@luminix/contracts/site-layout'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getPreviewClinic, isShowcase, previewThemeOverride } from '../../../../lib/preview-clinic'
import { ClinicCatalogHeader, ClinicTopNav } from '../clinic-nav'
import { ClinicWhatsAppButton } from '../clinic-services'
import { loadPublicClinic } from '../../../../lib/load-public-clinic'
import { allGalleryPhotos, clinicTheme, whatsappLink } from '../../../../lib/public-clinic'
import { ClinicGalleryGrid } from '../clinic-gallery-grid'

export const metadata: Metadata = { title: 'Galeria', robots: { index: false, follow: false } }

export default async function ClinicGalleryPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ tema?: string | string[] }>
  params: Promise<{ clinica: string }>
}) {
  const { clinica } = await params
  const clinic = await loadPublicClinic(clinica)
  const theme = previewThemeOverride(clinica, (await searchParams).tema)
  const themeQuery = theme ? `?tema=${theme}` : ''
  if (!clinic || !allGalleryPhotos(clinic).length) notFound()

  return (
    <main
      className="clinic-site clinic-catalog"
      data-theme={theme ?? clinicTheme(clinic.theme)}
      data-surface={siteLayout(clinic.layout).surface}
      data-font={siteLayout(clinic.layout).font}
      data-radius={siteLayout(clinic.layout).radius}
    >
      <ClinicTopNav clinic={clinic} active="galeria" themeQuery={themeQuery} />
      <ClinicCatalogHeader
        clinic={clinic}
        title="Galeria"
        subtitle="Nosso espaço e trabalhos reais. Toque em uma foto para ampliar."
        backHref={`/c/${encodeURIComponent(clinic.slug)}${themeQuery}#galeria`}
      />
      <section className="clinic-gallery clinic-gallery-full" aria-label="Todas as fotos">
        {getPreviewClinic(clinica) && !isShowcase(clinica) && <p>Imagens ilustrativas da demonstração.</p>}
        <ClinicGalleryGrid photos={allGalleryPhotos(clinic)} name={clinic.name} masonry />
      </section>
      {whatsappLink(clinic.whatsapp) && (!getPreviewClinic(clinica) || isShowcase(clinica)) ? (
        <ClinicWhatsAppButton href={whatsappLink(clinic.whatsapp)!} />
      ) : null}
    </main>
  )
}
