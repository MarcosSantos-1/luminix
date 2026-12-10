/** @type {import('next').NextConfig} */
const adminOrigins = [
  'https://app.luminix.beauty',
  'https://admin-xi-snowy.vercel.app',
  ...(process.env.NEXT_PUBLIC_ADMIN_URL ? [new URL(process.env.NEXT_PUBLIC_ADMIN_URL).origin] : []),
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:3000'] : []),
]

const nextConfig = {
  // Shared TypeScript sources (packages/contracts) are compiled by each app.
  transpilePackages: ['@luminix/contracts'],
  // Fonts of the gift link preview (app/presente/[token]/opengraph-image.tsx).
  outputFileTracingIncludes: { '/presente/**': ['./assets/og/**'] },
  // Dev only: 127.0.0.1 opens the site with its own storage, signed out, beside a localhost session.
  allowedDevOrigins: ['127.0.0.1'],
  // Google/Apple sign-in served from our own domain (see lib/client-app/firebase.ts, authDomain).
  // Button of the WhatsApp templates for a space without a public site (whatsapp/notices.ts).
  async redirects() {
    return [
      { source: '/c/_area', destination: '/cliente', permanent: false },
      // Button of the WhatsApp templates (they start at "/c/"): the confirmation screen.
      { source: '/c/_ok-:token', destination: '/confirmar/:token', permanent: false },
    ]
  },
  async rewrites() {
    return [
      {
        source: '/__/auth/:path*',
        destination: 'https://luminix-316aa.firebaseapp.com/__/auth/:path*',
      },
      {
        source: '/__/firebase/:path*',
        destination: 'https://luminix-316aa.firebaseapp.com/__/firebase/:path*',
      },
    ]
  },
  async headers() {
    const framedByAdmin = [
      {
        key: 'Content-Security-Policy',
        value: `frame-ancestors 'self' ${[...new Set(adminOrigins)].join(' ')}`,
      },
    ]
    // The site and client area editor previews may only be framed by the admin. The signed-in
    // client area is never framed by other sites; the preview entries come after it and win.
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          ...framedByAdmin,
        ],
      },
      {
        source: '/cliente/:path*',
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }],
      },
      { source: '/c/previa', headers: framedByAdmin },
      { source: '/cliente/previa', headers: framedByAdmin },
      { source: '/cliente/previa-anamnese', headers: framedByAdmin },
    ]
  },
}

export default nextConfig
