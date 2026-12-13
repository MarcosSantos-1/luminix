import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { allGalleryPhotos, type PublicClinic } from '../../../lib/public-clinic'

/** Top bar of the catalog pages (Serviços, Galeria): the space's logo and its sections. */
export function ClinicTopNav({
  clinic,
  active,
  themeQuery = '',
}: {
  clinic: PublicClinic
  active: 'servicos' | 'galeria'
  themeQuery?: string
}) {
  const base = `/c/${encodeURIComponent(clinic.slug)}`
  const hasGallery = allGalleryPhotos(clinic).length > 0
  return (
    <nav className="clinic-topnav" aria-label="Navegação do espaço">
      <Link className="clinic-topnav-brand" href={`${base}${themeQuery}`}>
        <span className="clinic-topnav-logo">
          {clinic.logoUrl ? (
            <Image src={clinic.logoUrl} alt="" width={40} height={40} unoptimized />
          ) : (
            clinic.name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')
          )}
        </span>
        <span>{clinic.name}</span>
      </Link>
      <div className="clinic-topnav-links">
        <Link href={`${base}${themeQuery}`}>Início</Link>
        <Link
          href={`${base}/servicos${themeQuery}`}
          aria-current={active === 'servicos' ? 'page' : undefined}
        >
          Serviços
        </Link>
        {hasGallery && (
          <Link
            href={`${base}/galeria${themeQuery}`}
            aria-current={active === 'galeria' ? 'page' : undefined}
          >
            Galeria
          </Link>
        )}
        <Link href={`${base}${themeQuery}#visita`}>Informações</Link>
      </div>
    </nav>
  )
}

/** Header band of a catalog page, with a clear way back to the site. */
export function ClinicCatalogHeader({
  clinic,
  title,
  subtitle,
  backHref,
  whatsapp,
}: {
  clinic: PublicClinic
  title: string
  subtitle: string
  backHref: string
  /** wa.me link of the space; the button shows only when the manager set one. */
  whatsapp?: string | null
}) {
  return (
    <header className="clinic-catalog-header">
      <Link className="clinic-back" href={backHref}>
        <span aria-hidden>
          <ArrowLeft size={16} />
        </span>
        Voltar ao site
      </Link>
      <p>{clinic.name}</p>
      <h1>{title}</h1>
      <span className="clinic-catalog-sub">{subtitle}</span>
      {whatsapp ? (
        <a
          className="clinic-catalog-cta"
          href={`${whatsapp}?text=${encodeURIComponent('Olá! Vim pelo catálogo de serviços e gostaria de falar com vocês.')}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Falar no WhatsApp
        </a>
      ) : null}
    </header>
  )
}
