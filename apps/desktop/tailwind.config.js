/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Cores de marca do Ghost Profile (Bloco 6.3 — design system).
        brand: {
          DEFAULT: "#0f172a", // slate-900
          soft: "#f8fafc", // slate-50
          accent: "#059669", // emerald-600
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      maxWidth: {
        page: "72rem", // 1152px
      },
    },
  },
  plugins: [],
};