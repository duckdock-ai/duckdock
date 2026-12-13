import type { Config } from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import { codeTheme } from './src/codeTheme';

const REPOSITORY = 'https://github.com/duckdock-ai/duckdock';
const LANDING = process.env.DUCKDOCK_LANDING_URL ?? 'https://duckdock.ai/';
const DOCS_URL = process.env.DUCKDOCK_DOCS_URL ?? 'https://docs.duckdock.ai';
const DOCS_BASE = process.env.DUCKDOCK_DOCS_BASE ?? '/';
const PAPER = '#FBF8F3';
const MARK_SIZE = 28;
const NEVER_ACTIVE = '^$';

const config: Config = {
  title: 'DuckDock Docs',
  tagline: 'A control room for AI coding agents',
  favicon: 'img/favicon.svg',
  url: DOCS_URL,
  baseUrl: DOCS_BASE,
  trailingSlash: true,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw', onBrokenMarkdownImages: 'throw' } },
  i18n: { defaultLocale: 'en', locales: ['en'] },
  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
          editUrl: `${REPOSITORY}/edit/main/website/`,
        },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    colorMode: { defaultMode: 'light', disableSwitch: true, respectPrefersColorScheme: false },
    metadata: [{ name: 'theme-color', content: PAPER }],
    navbar: {
      title: 'DuckDock',
      logo: { alt: 'DuckDock', src: 'img/mark.svg', width: MARK_SIZE, height: MARK_SIZE },
      items: [
        { type: 'docSidebar', sidebarId: 'docs', position: 'left', label: 'Docs' },
        { to: '/reference/cli/', position: 'left', label: 'CLI', activeBaseRegex: NEVER_ACTIVE },
        { to: '/guides/write-a-plugin/', position: 'left', label: 'Plugins', activeBaseRegex: NEVER_ACTIVE },
        { href: LANDING, position: 'right', label: 'Product site', className: 'nav-home' },
        { href: REPOSITORY, position: 'right', label: 'GitHub', className: 'nav-github' },
      ],
    },
    footer: {
      links: [
        {
          title: 'Docs',
          items: [
            { label: 'Get started', to: '/getting-started/install/' },
            { label: 'Concepts', to: '/concepts/projects/' },
            { label: 'Using DuckDock', to: '/using/for-me-and-notifications/' },
            { label: 'Guides', to: '/guides/pull-request-and-ci/' },
            { label: 'Reference', to: '/reference/cli/' },
            { label: 'Troubleshooting', to: '/reference/troubleshooting/' },
            { label: 'FAQ', to: '/reference/faq/' },
          ],
        },
        {
          title: 'Project',
          items: [
            { label: 'Licence', to: '/project/licence/' },
            { label: 'Contributing', to: '/project/contributing/' },
            { label: 'Security', to: '/project/security/' },
          ],
        },
        {
          title: 'Elsewhere',
          items: [
            { label: 'Product site', href: LANDING },
            { label: 'Source on GitHub', href: REPOSITORY },
            { label: 'Downloads', href: `${REPOSITORY}/releases` },
            { label: 'Changelog', href: `${REPOSITORY}/blob/main/CHANGELOG.md` },
          ],
        },
      ],
      copyright: 'DuckDock, its logo and the ducks are marks and artwork of the project. Source available under the Sustainable Use License.',
    },
    prism: { theme: codeTheme, additionalLanguages: ['bash', 'json'] },
    tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
  } satisfies Preset.ThemeConfig,
};

export default config;
