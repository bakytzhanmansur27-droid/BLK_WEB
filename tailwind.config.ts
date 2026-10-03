import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx,mdx}", "./components/**/*.{ts,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        blk: {
          bg: "#0a0a0c",
          card: "#131316",
          border: "#222226",
          accent: "#e2a8b8",
          text: "#f3f3f5",
          muted: "#8a8a93",
        },
      },
    },
  },
  plugins: [],
};

export default config;
