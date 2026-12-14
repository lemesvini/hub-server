import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // caminhos relativos no build, pra servir o dist/ de qualquer pasta
  base: './',
  build: {
    // O navegador do quiosque (snap wpe-webkit-mir-kiosk 22/stable) é o WebKit 2.38,
    // da época do Safari 16.0. O padrão do Vite 8 é mais novo que isso.
    target: 'safari15',
    cssTarget: 'safari15',
  },
  server: {
    // permite abrir o dev server de outro aparelho da rede (ex.: o Mac)
    host: true,
    // no dev, a lâmpada e os vídeos vêm do server/ui_server.py rodando na 8080
    proxy: {
      '/api': 'http://127.0.0.1:8080',
      '/media': 'http://127.0.0.1:8080',
    },
  },
})
