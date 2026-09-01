/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // ─── Base grafite (GHOST design system — Bloco 6.3) ───────────────
        surface: "#111417",
        "surface-container": "#1d2024",
        "surface-container-low": "#191c20",
        "surface-container-lowest": "#0b0e12",
        "surface-container-high": "#272a2e",
        "surface-container-highest": "#323539",
        "surface-bright": "#36393e",
        "surface-variant": "#323539",
        outline: "#8f9094",
        "outline-variant": "#45474a",
        "on-surface": "#e1e2e8",
        "on-surface-variant": "#c6c6ca",

        // ─── Neutros semânticos (shadcn-like) ─────────────────────────────
        background: "#111417", // = surface
        foreground: "#e1e2e8", // = on-surface
        muted: "#191c20", // = surface-container-low
        "muted-foreground": "#c6c6ca", // = on-surface-variant
        border: "#45474a", // = outline-variant

        // ─── Acentos ──────────────────────────────────────────────────────
        primary: "#dac76a", // Aged Gold
        "primary-foreground": "#393000",
        secondary: "#c1cab3", // oliva
        "secondary-foreground": "#2b3323",
        accent: "#bdac52", // container gold

        // ─── Estado de erro (Material 3 — dashboard_principal_1/code.html) ───
        error: "#ffb4ab",

        // ─── Aliases de marca (resíduo Fase 1 — ainda usados em BillingPage/UI) ───
        // TODO Fase 3: remover aliases brand
        brand: "#dac76a", // alias de primary (gold)
        "brand-accent": "#c1cab3", // alias de secondary (oliva)
      },
      fontFamily: {
        sans: ["Hanken Grotesk", "system-ui", "sans-serif"],
        serif: ["Libre Caslon Text", "serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      borderRadius: {
        DEFAULT: "0",
        none: "0",
        sm: "0",
        md: "0",
        lg: "0",
        xl: "0",
        "2xl": "0",
        "3xl": "0",
        full: "0",
      },
      boxShadow: {
        DEFAULT: "none",
        sm: "none",
        md: "none",
        lg: "none",
        xl: "none",
        "2xl": "none",
      },
      maxWidth: {
        page: "72rem", // 1152px
      },
    },
  },
  plugins: [],
};
