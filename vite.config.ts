import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { accountBackend, accountMiddleware } from "./server/accounts.mjs";

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "SUPABASE_");
  return {
    base: "./",
    envPrefix: "GR26_PUBLIC_",
    plugins: [react(), tailwindcss(), {
      name: "goalrush-account-api",
      configureServer(server) {
        if (command === "serve") server.middlewares.use(accountMiddleware(accountBackend(env), { secure: false }));
      },
      configurePreviewServer(server) {
        server.middlewares.use(accountMiddleware(accountBackend(env), { secure: false }));
      },
    }],
    server: { host: "127.0.0.1" },
    preview: { host: "127.0.0.1" },
  };
});
