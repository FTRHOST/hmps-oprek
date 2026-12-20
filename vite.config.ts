import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import type {IncomingMessage, ServerResponse} from 'http';
import {defineConfig, type Plugin} from 'vite';

function miminRoutePlugin(): Plugin {
  const rewriteMiddleware = (
    req: IncomingMessage,
    _res: ServerResponse,
    next: () => void,
  ) => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0];
    const query = rawUrl.includes('?') ? rawUrl.slice(rawUrl.indexOf('?')) : '';
    if (pathname === '/mimin' || pathname === '/mimin/') {
      req.url = `/mimin/index.html${query}`;
    } else if (pathname === '/penilai' || pathname === '/penilai/') {
      req.url = `/penilai/index.html${query}`;
    } else if (pathname === '/antrean' || pathname === '/antrean/') {
      req.url = `/antrean/index.html${query}`;
    } else if (pathname === '/keterima' || pathname === '/keterima/') {
      req.url = `/keterima/index.html${query}`;
    }
    next();
  };

  return {
    name: 'mimin-route-rewrite',
    configureServer(server) {
      server.middlewares.use(rewriteMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteMiddleware);
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      miminRoutePlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          mimin: path.resolve(__dirname, 'mimin/index.html'),
          penilai: path.resolve(__dirname, 'penilai/index.html'),
          antrean: path.resolve(__dirname, 'antrean/index.html'),
          keterima: path.resolve(__dirname, 'keterima/index.html'),
        },
      },
    },
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
