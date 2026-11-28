/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: {
          canvas: "#0C0C0B",
          surface: "#141413",
          elevated: "#1C1B1A",
          border: "#262523",
          borderStrong: "#353330",
        },
        paper: {
          primary: "#F3F1EC",
          secondary: "#9B968E",
          muted: "#6E6A63",
        },
        terracotta: {
          DEFAULT: "#D97736",
          hover: "#E68748",
          soft: "rgba(217, 119, 54, 0.14)",
        },
        status: {
          safe: "#2F9E66",
          warn: "#D99B26",
          danger: "#D1493F",
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "system-ui", "sans-serif"],
        display: ['"Space Grotesk"', '"Plus Jakarta Sans"', "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};
