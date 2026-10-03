import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx,mdx}", "./components/**/*.{ts,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Значения — в app/globals.css (тёмная тема и data-theme="light")
        blk: {
          bg: "var(--blk-bg)",
          card: "var(--blk-card)",
          border: "var(--blk-border)",
          accent: "var(--blk-accent)",
          text: "var(--blk-text)",
          muted: "var(--blk-muted)",
        },
      },
    },
  },
  plugins: [],
};

export default config;
