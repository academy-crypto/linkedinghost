/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // ─── Base Obsidian Quente (Claude / Anthropic Design System) ───────
        surface: "#181715",
        "surface-container": "#1f1e1b",
        "surface-container-low": "#1a1917",
        "surface-container-lowest": "#141311",
        "surface-container-high": "#252320",
        "surface-container-highest": "#2d2a26",
        "surface-bright": "#36332e",
        "surface-variant": "#252320",
        outline: "#6c6a64",
        "outline-variant": "#34322e",
        "on-surface": "#faf9f5",
        "on-surface-variant": "#a09d96",

        // ─── Neutros semânticos (shadcn-like) ─────────────────────────────
        background: "#181715", // = surface dark
        foreground: "#faf9f5", // = on-surface
        muted: "#1f1e1b", // = surface-container
        "muted-foreground": "#a09d96", // = on-surface-variant
        border: "#34322e", // = outline-variant

        // ─── Acentos Claude (Anthropic Terracotta / Coral) ────────────────
        primary: "#cc785c", // Claude Signature Warm Terracotta/Coral
        "primary-active": "#a9583e",
        "primary-foreground": "#ffffff",
        secondary: "#5db8a6", // Claude accent teal
        "secondary-foreground": "#141413",
        accent: "#e8a55a", // Claude accent amber

        // ─── Estados Semânticos ───────────────────────────────────────────
        success: "#5db872",
        warning: "#d4a017",
        error: "#c64545",

        // ─── Compatibilidade e Aliases ────────────────────────────────────
        brand: "#cc785c",
        "brand-accent": "#5db8a6",
      },
      fontFamily: {
        sans: ["Hanken Grotesk", "Inter", "system-ui", "sans-serif"],
        serif: ["Libre Caslon Text", "Copernicus", "serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      borderRadius: {
        DEFAULT: "8px",
        none: "0",
        xs: "4px",
        sm: "6px",
        md: "8px",
        lg: "12px",
        xl: "16px",
        "2xl": "20px",
        "3xl": "24px",
        pill: "9999px",
        full: "9999px",
      },
      boxShadow: {
        DEFAULT: "0 1px 3px 0 rgba(0, 0, 0, 0.3), 0 1px 2px -1px rgba(0, 0, 0, 0.3)",
        sm: "0 1px 2px 0 rgba(0, 0, 0, 0.25)",
        md: "0 4px 6px -1px rgba(0, 0, 0, 0.35), 0 2px 4px -2px rgba(0, 0, 0, 0.35)",
        lg: "0 10px 15px -3px rgba(0, 0, 0, 0.4), 0 4px 6px -4px rgba(0, 0, 0, 0.4)",
        xl: "0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)",
        glow: "0 0 20px -2px rgba(204, 120, 92, 0.35)",
      },
      maxWidth: {
        page: "72rem", // 1152px
      },
    },
  },
  plugins: [],
};
