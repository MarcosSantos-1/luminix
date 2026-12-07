import Image from 'next/image'
import './campaign-showcase.css'

export function CampaignShowcase() {
  return (
    <figure className="lp-campaign">
      <div className="lp-campaign-grid">
        <Image
          src="/landing/campanha-estetica.webp"
          alt="Peça de estética em tons de pêssego para limpeza de pele com 20% de desconto."
          width={640}
          height={800}
          sizes="(max-width: 600px) 48vw, 280px"
        />
        <div className="lp-campaign-stack">
          <Image
            src="/landing/campanha-manicure.webp"
            alt="Peça lilás de manicure com o título Unhas de festa."
            width={640}
            height={640}
            sizes="(max-width: 600px) 42vw, 240px"
          />
          <Image
            src="/landing/campanha-cabeleireiro.webp"
            alt="Peça verde de salão de beleza anunciando a agenda de sábado."
            width={640}
            height={480}
            sizes="(max-width: 600px) 42vw, 240px"
          />
        </div>
      </div>
      <figcaption>Exemplos de criativos de IA para estética, manicure e cabelo</figcaption>
    </figure>
  )
}
