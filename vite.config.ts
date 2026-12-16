import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const { VITE_SUPABASE_PUBLISHABLE_KEY: key } = loadEnv(mode, process.cwd(), "VITE_SUPABASE_");
  if (key && !/^sb_publishable_[\w-]+$/.test(key)) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must be a browser-safe Supabase publishable key.");
  }

  return {
    base: "./",
    plugins: [react(), tailwindcss()],
    server: { host: "127.0.0.1" },
    preview: { host: "127.0.0.1" },
  };
});
