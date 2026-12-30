import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Testlar bitta bazadan foydalanadi, shuning uchun fayllar navbat bilan yuradi.
    fileParallelism: false,
  },
});
