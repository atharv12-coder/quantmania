import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const proxyTarget = env.VITE_API_PROXY_TARGET || "http://127.0.0.1:8000";
  const scannerTarget =
    env.VITE_SCANNER_API_TARGET || "http://127.0.0.1:8051";

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": {
          target: proxyTarget,
          changeOrigin: true,
        },
        "/scanner-api": {
          target: scannerTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/scanner-api/, ""),
        },
      },
    },
  };
});
