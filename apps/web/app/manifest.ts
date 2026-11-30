import type { MetadataRoute } from 'next'

/** Installed app (Android/Chrome "Adicionar à tela inicial"): icon from appLogo.png. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Luminix',
    short_name: 'Luminix',
    start_url: '/cliente',
    display: 'standalone',
    background_color: '#f3f3f6',
    theme_color: '#530025',
    icons: [
      { src: '/brand/app-icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/brand/app-icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/brand/app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
