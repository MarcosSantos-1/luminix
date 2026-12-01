/**
 * Ilustrações das telas de estado (404, sem acesso, entrar, erro, sem conexão).
 * SVG puro, sem imagens externas: carrega junto com a página e funciona até offline.
 * As cores vêm das variáveis --sa-* definidas em status.css (seguem o tema da tela).
 *
 * Mantenha em sincronia com apps/admin/components/status/status-art.tsx.
 */

import type { ReactNode } from 'react'

export type StatusKind = 'not-found' | 'forbidden' | 'unauthorized' | 'error' | 'offline'

export function StatusArt({ kind }: { kind: StatusKind }) {
  return (
    <svg
      className="status-art"
      data-kind={kind}
      viewBox="0 0 320 240"
      role="presentation"
      aria-hidden="true"
      focusable="false"
    >
      {/* fundo comum: mancha, pontilhado e brilhos */}
      <path
        className="sa-blob"
        d="M62 58C96 18 170 8 226 30c52 20 82 66 72 116-10 52-60 82-122 84-60 2-120-20-142-66-18-38 0-74 28-106Z"
      />
      <g className="sa-dots">
        {Array.from({ length: 12 }, (_, index) => (
          <circle
            key={index}
            cx={250 + (index % 4) * 12}
            cy={36 + Math.floor(index / 4) * 12}
            r="2.4"
          />
        ))}
      </g>
      <g className="sa-float">{scenes[kind]}</g>
      <g className="sa-sparkles">
        <path d="M44 74l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" />
        <path d="M282 170l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
      </g>
    </svg>
  )
}

const scenes: Record<StatusKind, ReactNode> = {
  /* Mapa dobrado com trilha pontilhada que termina numa interrogação. */
  'not-found': (
    <>
      <ellipse className="sa-shadow" cx="160" cy="206" rx="92" ry="10" />
      <path className="sa-paper" d="M74 70l56-18 60 18 56-18v124l-56 18-60-18-56 18Z" />
      <path className="sa-fold" d="M130 52v124M190 70v124" />
      <path className="sa-soft-fill" d="M130 52l60 18v124l-60-18Z" />
      <path className="sa-trail" d="M96 160c18-10 22-34 44-38s34 18 52 10 18-30 30-40" />
      <circle className="sa-accent-fill" cx="96" cy="160" r="6" />
      <g transform="translate(222 64)">
        <path
          className="sa-accent-fill"
          d="M0-30c-14 0-24 10-24 23 0 17 24 37 24 37s24-20 24-37C24-20 14-30 0-30Z"
        />
        <text className="sa-pin-mark" x="0" y="-1" textAnchor="middle">
          ?
        </text>
      </g>
    </>
  ),
  /* Porta de espaço fechada com cadeado e plaquinha. */
  forbidden: (
    <>
      <ellipse className="sa-shadow" cx="160" cy="208" rx="86" ry="10" />
      <path className="sa-ink-fill" d="M98 204V86a62 62 0 0 1 124 0v118Z" />
      <path className="sa-paper" d="M110 204V90a50 50 0 0 1 100 0v114Z" />
      <path className="sa-soft-fill" d="M122 204V96a38 38 0 0 1 76 0v108Z" />
      <circle className="sa-ink-fill" cx="186" cy="150" r="4" />
      <g transform="translate(160 132)">
        <path className="sa-lock-shackle" d="M-14-6v-10a14 14 0 0 1 28 0v10" />
        <rect className="sa-accent-fill" x="-22" y="-8" width="44" height="36" rx="10" />
        <circle className="sa-paper-fill" cx="0" cy="6" r="5" />
        <path className="sa-paper-fill" d="M-2 8h4l2 10h-8Z" />
      </g>
      <g transform="translate(160 64) rotate(-6)">
        <rect className="sa-accent-soft" x="-36" y="-13" width="72" height="26" rx="13" />
        <text className="sa-sign" x="0" y="5" textAnchor="middle">
          fechado
        </text>
      </g>
    </>
  ),
  /* Crachá de acesso com avatar e seta de entrada. */
  unauthorized: (
    <>
      <ellipse className="sa-shadow" cx="160" cy="208" rx="80" ry="10" />
      <path className="sa-lanyard" d="M138 18l22 46 22-46" />
      <rect className="sa-paper" x="104" y="58" width="112" height="140" rx="22" />
      <rect className="sa-ink-fill" x="146" y="66" width="28" height="8" rx="4" />
      <circle className="sa-soft-fill" cx="160" cy="112" r="24" />
      <circle className="sa-accent-fill" cx="160" cy="104" r="9" />
      <path className="sa-accent-fill" d="M142 128a18 14 0 0 1 36 0Z" />
      <rect className="sa-line-fill" x="128" y="150" width="64" height="8" rx="4" />
      <rect className="sa-line-fill" x="140" y="166" width="40" height="8" rx="4" />
      <g transform="translate(236 132)">
        <circle className="sa-accent-fill" r="22" />
        <path className="sa-arrow" d="M-9 0h16M1-7l7 7-7 7" />
      </g>
    </>
  ),
  /* Secador de cabelo com fumacinha: algo esquentou por aqui. */
  error: (
    <>
      <ellipse className="sa-shadow" cx="160" cy="208" rx="88" ry="10" />
      <g transform="rotate(-12 160 120)">
        <path
          className="sa-accent-fill"
          d="M92 92c0-26 22-42 50-42h52c16 0 26 14 26 30v8c0 16-10 30-26 30h-52c-28 0-50-4-50-26Z"
        />
        <rect className="sa-ink-fill" x="206" y="66" width="22" height="48" rx="8" />
        <path
          className="sa-accent-fill"
          d="M126 112h34l-6 76a10 10 0 0 1-10 9h-2a10 10 0 0 1-10-9Z"
        />
        <circle className="sa-paper-fill" cx="140" cy="84" r="16" />
        <circle className="sa-soft-fill" cx="140" cy="84" r="8" />
        <path className="sa-cord" d="M146 196c4 14-14 18-24 10s-20 2-14 10" />
      </g>
      <g className="sa-puffs">
        <circle cx="248" cy="74" r="10" />
        <circle cx="262" cy="56" r="13" />
        <circle cx="280" cy="38" r="9" />
      </g>
      <path className="sa-zap" d="M58 120l14-26h-10l8-20" />
    </>
  ),
  /* Nuvem com o sinal de Wi-Fi cortado e o plugue solto. */
  offline: (
    <>
      <ellipse className="sa-shadow" cx="160" cy="208" rx="90" ry="10" />
      <path
        className="sa-paper"
        d="M86 150a34 34 0 0 1 10-66 50 50 0 0 1 94-12 38 38 0 0 1 44 38 30 30 0 0 1-8 40Z"
      />
      <g transform="translate(160 132)">
        <path className="sa-wifi" d="M-40-24a58 58 0 0 1 80 0" />
        <path className="sa-wifi" d="M-26-10a38 38 0 0 1 52 0" />
        <path className="sa-wifi is-on" d="M-12 4a18 18 0 0 1 24 0" />
        <circle className="sa-accent-fill" cx="0" cy="16" r="5" />
        <path className="sa-cut" d="M-34-40l68 68" />
      </g>
      <path className="sa-cord" d="M70 196c26-4 40-20 52-14" />
      <g transform="translate(130 182) rotate(-18)">
        <rect className="sa-ink-fill" x="-6" y="-10" width="22" height="20" rx="5" />
        <path className="sa-prong" d="M16-5h8M16 5h8" />
      </g>
      <g transform="translate(210 188) rotate(12)">
        <rect className="sa-accent-fill" x="-14" y="-12" width="26" height="24" rx="6" />
        <circle className="sa-paper-fill" cx="-4" cy="-3" r="2" />
        <circle className="sa-paper-fill" cx="-4" cy="5" r="2" />
      </g>
      <path className="sa-cord" d="M222 190c18 6 26-2 40 6" />
    </>
  ),
}
