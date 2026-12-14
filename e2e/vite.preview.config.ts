import { defineConfig } from 'vite'

// Serves the test bundle over plain HTTP. Kept apart from vite.config.ts because
// vite-plugin-mkcert would try to install a local certificate authority.
export default defineConfig({
  build: { outDir: 'dist-e2e' },
  preview: { host: 'localhost', port: 4173, strictPort: true },
})
