import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src/web',
  plugins: [react(), tailwindcss()],
  // Keep every asset a same-origin file so the content security policy stays strict.
  build: { outDir: '../../dist/web', emptyOutDir: true, assetsInlineLimit: 0 },
})
