/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        dhs: {
          dark: "#141414",
          header: "#16171d",
          red: "#d2462a",
          redHover: "#b8371e",
          border: "#e2d9d7",
          bg: "#ededed",
          label: "#f8f5f4",
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Segoe UI"', "Arial", "sans-serif"],
      },
    },
  },
  plugins: [],
};
