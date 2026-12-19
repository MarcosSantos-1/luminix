import type { Metadata } from 'next'
import { ArrowRight, Check } from 'lucide-react'
import { CampaignShowcase } from '../../components/landing/campaign-showcase'
import { CheckoutScene } from '../../components/landing/checkout-scene'
import { ChatScenes } from '../../components/landing/chat-scene'
import { scenes } from '../../lib/feature-scenes'
import { LandingHeader } from '../../components/landing/landing-header'
import { LandingFooter } from '../../components/landing/landing-footer'
import { SupportFab } from '../../components/landing/support-fab'
import { FeaturesNav } from '../../components/landing/features-nav'
import { FeatureMediaViewer } from '../../components/landing/feature-media'
import { adminUrl } from '../../lib/admin-url'
import { featureGroups, type Feature } from '../../lib/features'
import { TRIAL_DAYS, marketingMetadata } from '../../lib/site'
import '../landing.css'
import './docs.css'

export const metadata: Metadata = marketingMetadata({
  title: 'Funcionalidades',
  description: 'Tudo o que o Luminix faz pelo seu espaço, explicado tópico por tópico.',
  path: '/funcionalidades',
})

function Media({ feature }: { feature: Feature }) {
  if (feature.id === 'imagens-ia')
    return (
      <>
        <FeatureMediaViewer feature={feature} />
        <CampaignShowcase />
      </>
    )
  if (feature.id === 'pagamento-online') return <CheckoutScene />
  const scene = scenes[feature.id]
  if (scene) return <ChatScenes scenes={scene} />
  if (!feature.media && !feature.gallery?.length) return null
  return <FeatureMediaViewer feature={feature} />
}

export default function FeaturesPage() {
  return (
    <div className="lp docs">
      <LandingHeader />
      <div className="docs-layout">
        <FeaturesNav groups={featureGroups} />
        <main id="conteudo" className="docs-main">
          <header className="docs-intro">
            <p className="lp-kicker">Funcionalidades</p>
            <h1>O que o Luminix faz, tópico por tópico.</h1>
            <p className="lp-lead">
              Explicações curtas de cada parte do sistema, com imagens do painel e as dúvidas mais
              comuns.
            </p>
          </header>

          {featureGroups.map((group) => (
            <section key={group.title} className="docs-group" aria-label={group.title}>
              <p className="docs-group-title">{group.title}</p>
              {group.features.map((feature) => (
                <article key={feature.id} id={feature.id} className="docs-article">
                  <div className="docs-article-head">
                    <h2>{feature.title}</h2>
                    {feature.status === 'em-breve' ? (
                      <span className="docs-status" data-status="em-breve">
                        Em breve
                      </span>
                    ) : null}
                  </div>
                  <p className="docs-summary">{feature.summary}</p>
                  <Media feature={feature} />
                  <ul className="docs-points">
                    {feature.points.map((point) => (
                      <li key={point}>
                        <Check size={15} aria-hidden />
                        {point}
                      </li>
                    ))}
                  </ul>
                  {feature.faq && (
                    <div className="docs-faq">
                      {feature.faq.map((item) => (
                        <details key={item.question}>
                          <summary>{item.question}</summary>
                          <p>{item.answer}</p>
                        </details>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </section>
          ))}

          <aside className="docs-cta">
            <div>
              <h2>Melhor que ler é usar.</h2>
              <p>Teste com a sua agenda por {TRIAL_DAYS} dias.</p>
            </div>
            <a className="lp-btn lp-btn-light" href={adminUrl('/cadastro')}>
              Testar {TRIAL_DAYS} dias grátis <ArrowRight size={18} aria-hidden />
            </a>
          </aside>
        </main>
      </div>
      <LandingFooter />
      <SupportFab />
    </div>
  )
}
