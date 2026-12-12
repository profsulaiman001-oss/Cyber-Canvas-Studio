import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
import { VitePWA } from 'vite-plugin-pwa';

// Enable relative paths for Capacitor OR Electron desktop builds
const isDesktopOrMobile = process.env.CAPACITOR_BUILD === 'true' || process.env.ELECTRON_BUILD === 'true';
const isCapacitor = process.env.CAPACITOR_BUILD === 'true';
const isBuild = process.env.NODE_ENV === 'production' ||
                process.argv.includes('build') ||
                isDesktopOrMobile;

// For regular web builds BASE_PATH is required; Desktop/Capacitor builds always use './'
const rawPort = process.env.PORT;
if (!isBuild && !rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}
const port = Number(rawPort || '3000');
if (!isBuild && (Number.isNaN(port) || port <= 0)) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;
if (!isBuild && !basePath) {
  throw new Error(
    "BASE_PATH environment variable is required but was not provided.",
  );
}

// Relative asset paths ('./') are required for local file:// loading in Electron & Capacitor
const resolvedBase = isDesktopOrMobile ? './' : (basePath ?? '/');

export default defineConfig({
  base: resolvedBase,
  plugins: [
    react(),
    tailwindcss(),
    // Only include the runtime error overlay during web development
    ...(!isDesktopOrMobile ? [runtimeErrorOverlay()] : []),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icon.png', 'spiexel-s-mark.webp', 'pwa-192x192.png', 'pwa-512x512.png'],
      workbox: {
        // Precache only what the app needs to boot and run offline.
        // Source maps, the social-share image and big icons are excluded so the
        // service worker installs in seconds instead of downloading MBs.
        globPatterns: ['**/*.{js,css,html,woff2,webp}', 'icon.png', 'pwa-*.png', 'manifest.json'],
        globIgnores: ['**/*.map', '**/opengraph.jpg', '**/favicon.svg', '**/*.{woff,ttf,otf}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\.(?:woff2?|ttf|otf)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'fonts-cache',
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /\.(?:png|webp|jpg|jpeg|svg|ico)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'images-cache',
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      manifest: {
        name: 'Spiexel - Shape Your Vision',
        short_name: 'Spiexel',
        description: 'Offline graphic design editor for shaping your vision.',
        theme_color: '#0d1117',
        background_color: '#0d1117',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined &&
    !isDesktopOrMobile
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    // Never ship .map files in the APK, the Electron installer or the PWA precache.
    sourcemap: false,
    // Target modern WebViews (Android 7+/Chromium, Electron 34) - no legacy transforms.
    target: 'es2020',
    cssCodeSplit: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Stable vendor chunks. Heavy libs only reachable through dynamic import()
        // (jszip, paper, capacitor plugins) stay in their own lazy chunks and are
        // NOT listed here, so they are fetched on first use (e.g. Export / .spx).
        manualChunks(id) {
          const p = id.replace(/\\/g, '/');
          if (!p.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/fabric\//.test(p)) return 'vendor-fabric';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(p)) return 'vendor-react';
          if (/\/node_modules\/(@radix-ui|vaul|cmdk|sonner|framer-motion)/.test(p)) return 'vendor-ui';
          return undefined;
        },
      },
    },
  },
  esbuild: isBuild ? { legalComments: 'none' } : undefined,
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
