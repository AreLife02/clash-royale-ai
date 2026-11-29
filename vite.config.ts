import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Üretim derlemesine sıkı Content-Security-Policy ekler (geliştirmede Vite satır içi betik kullanır, bu yüzden yalnızca build).
const csp = {
  name: 'inject-csp',
  apply: 'build' as const,
  transformIndexHtml(html: string) {
    const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:" />`;
    return html.replace('</title>', `</title>\n    ${meta}`);
  }
};

export default defineConfig({
  plugins: [react(), csp],
  base: './',
  server: { port: 5173, strictPort: true }
});
