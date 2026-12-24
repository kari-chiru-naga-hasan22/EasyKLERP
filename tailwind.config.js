/** @type {import('tailwindcss').Config} */
export default {
  // On touch screens a hover look would stay after the tap
  future: { hoverOnlyWhenSupported: true },
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "rgb(var(--bg-canvas) / <alpha-value>)",
        "surface-1": "rgb(var(--bg-surface-1) / <alpha-value>)",
        "surface-2": "rgb(var(--bg-surface-2) / <alpha-value>)",
        hairline: "var(--border-hairline)",
        "hairline-strong": "var(--border-strong)",
        ink: {
          primary: "rgb(var(--text-primary) / <alpha-value>)",
          secondary: "rgb(var(--text-secondary) / <alpha-value>)",
          muted: "rgb(var(--text-muted) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "rgb(var(--accent-primary) / <alpha-value>)",
          fg: "rgb(var(--accent-fg) / <alpha-value>)",
        },
        status: {
          safe: "rgb(var(--status-safe) / <alpha-value>)",
          warn: "rgb(var(--status-warn) / <alpha-value>)",
          danger: "rgb(var(--status-danger) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: ['"Inter Tight"', "system-ui", "sans-serif"],
      },
      borderRadius: {
        lg: "12px",
        xl: "18px",
        "2xl": "24px",
      },
      fontSize: {
        xs: ["13px", "18px"],
        sm: ["15px", "22px"],
        base: ["16px", "24px"],
        lg: ["17px", "24px"],
        xl: ["20px", "26px"],
        "2xl": ["22px", "28px"],
        "3xl": ["32px", "36px"],
        "4xl": ["48px", "50px"],
      },
    },
  },
  plugins: [],
};
