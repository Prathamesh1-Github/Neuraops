/**
 * Vercel settings for the web app (runs at build time).
 *
 * The browser only ever talks to the Vercel address: /api/* is passed on to the API at BACKEND_URL. The sign-in cookie
 * is SameSite=Strict, so calling the API on another site directly would sign users out on every page reload.
 *
 * Set BACKEND_URL in Vercel → Settings → Environment Variables, e.g. https://neuraops-api.onrender.com, and redeploy
 * after changing it.
 */
const backend = (process.env.BACKEND_URL ?? '').trim().replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '');
if (!/^https:\/\/[^/\s]+$/.test(backend)) {
  throw new Error('Set BACKEND_URL to the address of the API, e.g. https://neuraops-api.onrender.com');
}

export const config = {
  framework: 'vite',
  buildCommand: 'VITE_API_URL=/api/v1 npm run build',
  outputDirectory: 'dist',
  rewrites: [
    { source: '/api/:path*', destination: `${backend}/api/:path*` },
    // Single-page app: unknown paths serve index.html, so a reload on any page works.
    { source: '/(.*)', destination: '/index.html' },
  ],
  headers: [
    // Company data must never be kept in Vercel's shared cache.
    { source: '/api/(.*)', headers: [{ key: 'CDN-Cache-Control', value: 'no-store' }] },
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
      ],
    },
  ],
};
