import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getPreviewClinic, isShowcase, previewThemeOverride } from '../../../lib/preview-clinic'
import { loadPublicClinic } from '../../../lib/load-public-clinic'
import { bookableServices } from '../../../lib/public-clinic'
import { clinicJsonLd, clinicSearchDescription, clinicSearchTitle } from '../../../lib/clinic-seo'
import { SITE_URL } from '../../../lib/site'
import { ClinicSiteView } from './clinic-site-view'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ clinica: string }>
}): Promise<Metadata> {
  const { clinica } = await params
  const clinic = await loadPublicClinic(clinica)
  if (!clinic) return { title: 'Espaço não encontrado', robots: { index: false, follow: false } }
  const description = clinicSearchDescription(clinic)
  const searchable = clinic.searchable === true
  // Link preview for the space's own clients: its logo or one of its photos, never the
  // Luminix ad (that one is only on the marketing pages).
  const image = [
    clinic.logoUrl,
    clinic.featured?.find((item) => item.photoUrl)?.photoUrl,
    clinic.gallery?.[0],
  ].find((url): url is string => Boolean(url && /^https:\/\//i.test(url)))
  return {
    title: clinicSearchTitle(clinic),
    description,
    alternates: searchable ? { canonical: `/c/${clinic.slug}` } : undefined,
    robots: { index: searchable, follow: searchable },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      siteName: clinic.name,
      url: `/c/${clinic.slug}`,
      title: clinic.name,
      description,
      images: image ? [{ url: image, alt: clinic.name }] : undefined,
    },
    twitter: { card: 'summary', title: clinic.name, description },
  }
}

export default async function ClinicPage({
  params,
  searchParams,
}: {
  params: Promise<{ clinica: string }>
  searchParams: Promise<{ tema?: string | string[] }>
}) {
  const { clinica } = await params
  const clinic = await loadPublicClinic(clinica)
  if (!clinic) notFound()
  const demo = Boolean(getPreviewClinic(clinica)) && !isShowcase(clinica)
  const { tema } = await searchParams
  return (
    <>
      {clinic.searchable ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: clinicJsonLd(clinic, SITE_URL) }}
        />
      ) : null}
      <ClinicSiteView
        // Special-agenda services with no open date stay off the site, like in the client area.
        clinic={{ ...clinic, services: bookableServices(clinic.services) }}
        demo={demo}
        previewTheme={previewThemeOverride(clinica, tema)}
      />
    </>
  )
}
