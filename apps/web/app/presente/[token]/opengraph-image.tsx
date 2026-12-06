import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import { giftContents, giftPalette, loadGift } from '../../../lib/gift'

// The picture WhatsApp shows when the link is pasted (ADR-049): the space's colors, who gave it
// and what is inside. Drawn with shapes and type only.

export const alt = 'Você ganhou um presente'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const font = (file: string) => readFile(join(process.cwd(), 'assets/og', file))

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const [gift, serif, body, heavy] = await Promise.all([
    loadGift(token),
    font('fraunces-600.woff'),
    font('manrope-600.woff'),
    font('manrope-800.woff'),
  ])
  const colors = giftPalette(gift?.clinic.theme)
  const recipient = gift?.recipientName.split(' ')[0] ?? ''
  const title = recipient ? `${recipient}, você ganhou um presente` : 'Você ganhou um presente'
  const from = gift ? `de ${gift.buyerName} · ${gift.clinic.name}` : 'Luminix'
  const contents = gift ? giftContents(gift) : ''

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        position: 'relative',
        overflow: 'hidden',
        color: '#fff',
        fontFamily: 'Manrope',
        background: `linear-gradient(135deg, ${colors.accent} 0%, ${colors.deep} 78%)`,
      }}
    >
      {/* Background lines and asymmetric shapes. */}
      <div
        style={{
          position: 'absolute',
          right: -160,
          top: -220,
          width: 760,
          height: 760,
          borderRadius: 760,
          border: '2px solid rgba(255,255,255,0.18)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: -60,
          top: -120,
          width: 560,
          height: 560,
          borderRadius: 560,
          border: '2px solid rgba(255,255,255,0.12)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: -120,
          bottom: -260,
          width: 520,
          height: 520,
          borderRadius: 520,
          background: `radial-gradient(circle, ${colors.glow} 0%, rgba(255,255,255,0) 70%)`,
          opacity: 0.45,
        }}
      />

      {/* Text column. */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: '0 0 0 80px',
          width: 760,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignSelf: 'flex-start',
            padding: '10px 22px',
            borderRadius: 999,
            background: 'rgba(255,255,255,0.16)',
            border: '1.5px solid rgba(255,255,255,0.35)',
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: 3,
            textTransform: 'uppercase',
          }}
        >
          Presente
        </div>
        <div
          style={{
            display: 'flex',
            marginTop: 30,
            fontFamily: 'Fraunces',
            fontSize: title.length > 34 ? 66 : 76,
            lineHeight: 1.04,
            letterSpacing: -1.5,
          }}
        >
          {title}
        </div>
        {contents && (
          <div
            style={{
              display: 'flex',
              marginTop: 28,
              fontSize: 32,
              fontWeight: 800,
              lineHeight: 1.25,
              maxWidth: 640,
            }}
          >
            {contents.length > 90 ? `${contents.slice(0, 88)}…` : contents}
          </div>
        )}
        <div style={{ display: 'flex', marginTop: 18, fontSize: 28, opacity: 0.86, maxWidth: 640 }}>
          {from}
        </div>
      </div>

      {/* Gift box: lid, box and ribbon, drawn with blocks. */}
      <div
        style={{
          position: 'absolute',
          right: 110,
          top: 150,
          width: 300,
          height: 330,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', position: 'relative', width: 180, height: 70 }}>
          <div
            style={{
              position: 'absolute',
              left: 10,
              top: 8,
              width: 80,
              height: 56,
              borderRadius: '50% 50% 10% 50%',
              border: '14px solid #fff',
              transform: 'rotate(-18deg)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: 10,
              top: 8,
              width: 80,
              height: 56,
              borderRadius: '50% 50% 50% 10%',
              border: '14px solid #fff',
              transform: 'rotate(18deg)',
            }}
          />
        </div>
        <div
          style={{
            display: 'flex',
            width: 300,
            height: 70,
            borderRadius: 16,
            background: '#fff',
            justifyContent: 'center',
          }}
        >
          <div style={{ width: 46, height: 70, background: colors.accent }} />
        </div>
        <div
          style={{
            display: 'flex',
            marginTop: 12,
            width: 264,
            height: 190,
            borderRadius: 16,
            background: 'rgba(255,255,255,0.92)',
            justifyContent: 'center',
          }}
        >
          <div style={{ width: 46, height: 190, background: colors.accent }} />
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          right: 64,
          bottom: 40,
          display: 'flex',
          fontSize: 22,
          fontWeight: 800,
          letterSpacing: 2,
          opacity: 0.8,
        }}
      >
        LUMINIX
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: 'Fraunces', data: serif, weight: 600, style: 'normal' },
        { name: 'Manrope', data: body, weight: 600, style: 'normal' },
        { name: 'Manrope', data: heavy, weight: 800, style: 'normal' },
      ],
    },
  )
}
