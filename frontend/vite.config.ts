import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  nitro: { preset: "node-server" },
  vite: {
    server: {
      port: 8080,
      strictPort: true,
      host: "0.0.0.0",
      proxy: { "/api": "http://127.0.0.1:8000", "/media": "http://127.0.0.1:8000" },
    },
    resolve: {
      tsconfigPaths: true,
    },
    optimizeDeps: {
      include: ["@tanstack/react-query"],
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
