import { defineConfig, loadEnv } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import checker from "vite-plugin-checker";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
  base: env.VITE_BASE_PATH || "./",
  build: {
    outDir: "build",
    chunkSizeWarningLimit: 5120,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/testSetup.ts"],
  },
  plugins: [
    react(),
    checker({
      typescript: true,
      eslint: {
        useFlatConfig: true,
        lintCommand: 'eslint -c ./eslint.config.mjs "./src/**/*.{ts,tsx}"',
      },
    }),
  ],
});
