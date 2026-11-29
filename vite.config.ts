import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Üretim derlemesine sıkı Content-Security-Policy ekler (geliştirmede Vite satır içi betik kullanır, bu yüzden yalnızca build).
const csp = {
  name: 'inject-csp',
  apply: 'build' as const,
  transformIndexHtml(html: string) {
    const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://www.youtube.com https://s.ytimg.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://i.ytimg.com https://*.ytimg.com; media-src 'self' blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; connect-src 'self' https://www.youtube.com https://*.youtube.com https://*.ytimg.com https://cdn.jsdelivr.net; worker-src 'self' blob:; object-src 'none'; base-uri 'self'" />`;
    return html.replace('</title>', `</title>\n    ${meta}`);
  }
};

export default defineConfig({
  plugins: [react(), csp],
  base: './',
  server: { port: 5173, strictPort: true }
});
