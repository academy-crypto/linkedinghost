/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // ─── Editorial Instrument Surface & Ink Tokens ────────────────────
        surface: "rgb(var(--surface) / <alpha-value>)",
        "surface-container": "rgb(var(--surface-container) / <alpha-value>)",
        "surface-container-low": "rgb(var(--surface-container-low) / <alpha-value>)",
        "surface-container-lowest": "rgb(var(--surface-container-lowest) / <alpha-value>)",
        "surface-container-high": "rgb(var(--surface-container-high) / <alpha-value>)",
        "surface-container-highest": "rgb(var(--surface-container-highest) / <alpha-value>)",
        "surface-bright": "rgb(var(--surface-bright) / <alpha-value>)",
        "surface-variant": "rgb(var(--surface-container-high) / <alpha-value>)",
        outline: "rgb(var(--outline) / <alpha-value>)",
        "outline-variant": "rgb(var(--outline-variant) / <alpha-value>)",
        "on-surface": "rgb(var(--on-surface) / <alpha-value>)",
        "on-surface-variant": "rgb(var(--on-surface-variant) / <alpha-value>)",

        // ─── Neutros semânticos (shadcn-like) ─────────────────────────────
        background: "rgb(var(--surface) / <alpha-value>)",
        foreground: "rgb(var(--on-surface) / <alpha-value>)",
        muted: "rgb(var(--surface-container) / <alpha-value>)",
        "muted-foreground": "rgb(var(--on-surface-variant) / <alpha-value>)",
        border: "rgb(var(--outline-variant) / <alpha-value>)",

        // ─── Acentos Editorial Instrument ─────────────────────────────────
        primary: "rgb(var(--primary) / <alpha-value>)",
        "primary-active": "rgb(var(--primary-active) / <alpha-value>)",
        "primary-foreground": "rgb(var(--primary-foreground) / <alpha-value>)",
        secondary: "rgb(var(--secondary) / <alpha-value>)",
        "secondary-foreground": "rgb(var(--secondary-foreground) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",

        // ─── Estados Semânticos ───────────────────────────────────────────
        success: "rgb(var(--success) / <alpha-value>)",
        warning: "rgb(var(--warning) / <alpha-value>)",
        error: "rgb(var(--error) / <alpha-value>)",
        "on-error": "rgb(var(--on-error) / <alpha-value>)",

        // ─── Compatibilidade e Aliases ────────────────────────────────────
        brand: "rgb(var(--primary) / <alpha-value>)",
        "brand-accent": "rgb(var(--secondary) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["Hanken Grotesk", "system-ui", "sans-serif"],
        serif: ["Source Serif 4", "Libre Caslon Text", "serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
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
        DEFAULT: "0 1px 3px 0 rgb(var(--shadow-rgb) / 0.08), 0 1px 2px -1px rgb(var(--shadow-rgb) / 0.06)",
        sm: "0 1px 2px 0 rgb(var(--shadow-rgb) / 0.06)",
        md: "0 4px 6px -1px rgb(var(--shadow-rgb) / 0.08), 0 2px 4px -2px rgb(var(--shadow-rgb) / 0.06)",
        lg: "0 10px 15px -3px rgb(var(--shadow-rgb) / 0.12), 0 4px 6px -4px rgb(var(--shadow-rgb) / 0.08)",
        xl: "0 20px 25px -5px rgb(var(--shadow-rgb) / 0.16), 0 8px 10px -6px rgb(var(--shadow-rgb) / 0.08)",
      },
      maxWidth: {
        page: "72rem", // 1152px
      },
    },
  },
  plugins: [],
};
