import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// base "./" faz o build funcionar em qualquer caminho (GitHub Pages, Vercel, pasta local).
export default defineConfig({
  base: "./",
  server: { host: true },
  optimizeDeps: {
    // O Havok carrega um .wasm próprio; o pré-bundle do Vite quebra o caminho dele.
    exclude: ["@babylonjs/havok"],
  },
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@babylonjs/core")) return "babylon";
          if (id.includes("@babylonjs/havok")) return "havok";
        },
      },
    },
  },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/*.png", "icons/*.svg"],
      manifest: {
        name: "Pé Na Areia FTV",
        short_name: "Pé Na Areia",
        description: "Futevôlei 3D no navegador",
        lang: "pt-BR",
        start_url: ".",
        scope: ".",
        display: "fullscreen",
        orientation: "landscape",
        background_color: "#06324a",
        theme_color: "#06324a",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,wasm,png,svg,jpg,webp,glb,gltf,env,hdr,ktx2,mp3,ogg}"],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
      },
    }),
  ],
});
