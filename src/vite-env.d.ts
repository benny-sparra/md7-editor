interface ImportMetaEnv {
  /** The site's token in Cloudflare Web Analytics. Public: it is in the page. */
  readonly VITE_CF_BEACON_TOKEN?: string
  /** `off` in a build that takes the service worker out of people's browsers (docs/deployment.md). */
  readonly VITE_OFFLINE?: 'off'
}
