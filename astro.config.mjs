import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import starlight from '@astrojs/starlight';

import { DESCRIPTION, GA_ID, REPO, SITE_URL } from './src/site.config.mjs';

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    starlight({
      title: 'Valence',
      description: DESCRIPTION,
      logo: { src: './src/assets/logo.svg', alt: 'Valence' },
      favicon: '/favicon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: REPO }],
      lastUpdated: true,
      // The marketing site has its own branded 404 (src/pages/404.astro).
      disable404Route: true,
      customCss: ['./src/styles/docs.css'],
      routeMiddleware: './src/route-middleware.ts',
      components: { Footer: './src/components/DocsFooter.astro', SiteTitle: './src/components/DocsSiteTitle.astro' },
      head: [
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '32x32' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
        { tag: 'link', attrs: { rel: 'stylesheet', href: '/fonts/fonts.css' } },
        { tag: 'script', attrs: { src: '/consent.js', defer: true, 'data-ga': GA_ID } },
      ],
      sidebar: [
        { label: 'Getting started', items: ['docs/getting-started/quick-start', 'docs/getting-started/concepts', 'docs/getting-started/beta', 'docs/getting-started/migrating-from-0-3', 'docs/getting-started/migrating-to-0-5'] },
        {
          label: 'Guides',
          items: [
            'docs/guides/web-app',
            'docs/guides/web-app-checklist',
            'docs/guides/debugging',
            'docs/guides/bridge',
            'docs/guides/capabilities-and-status',
            'docs/guides/plugins',
            'docs/guides/plugin-directory',
            'docs/guides/host',
            'docs/guides/accessibility',

            'docs/guides/development',
            'docs/guides/data-and-sync',
            'docs/guides/sync-outcomes',
            'docs/guides/offline-tooling',
            'docs/guides/seed-recovery',
            'docs/guides/state-restoration',
            'docs/guides/auth',
            'docs/guides/permissions',

            'docs/guides/local-notifications',
            'docs/guides/accounts',
            'docs/guides/lifecycle',
            'docs/guides/bundle-checks',
            'docs/guides/your-backend',
            'docs/guides/supabase',
            'docs/guides/http-response-limits',

            'docs/guides/persistent-sessions',
            'docs/guides/deep-links',

            'docs/guides/image-sharing',
            'docs/guides/releasing',
            'docs/guides/store-policy',
            'docs/guides/local-testing',
          ],
        },
        {
          label: 'Reference',
          items: [
            'docs/reference/cli',
            'docs/reference/config',
            'docs/reference/manifest',
            'docs/reference/update-protocol',
            'docs/reference/bridge-protocol',
            'docs/reference/spec',
            'docs/reference/troubleshooting',
          ],
        },
      ],
    }),
    sitemap({ filter: (page) => !page.includes('/404') }),
  ],
});
