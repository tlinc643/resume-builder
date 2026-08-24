import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    oxc: {
      transform: {
        react: {
          runtime: "automatic",
          importSource: "preact",
        },
      },
    },
  },
});
