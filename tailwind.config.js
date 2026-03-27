/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        caddy: {
          black: '#07071a',
          dark: '#0d0d24',
          gray: '#151530',
          muted: '#1e1e3a',
          light: '#6b6b8a',
          wine: '#7b1c3a',
          'wine-bright': '#a32850',
          'wine-dim': '#5a1228',
          bone: '#ede0c4',
          'bone-dark': '#c4b89e',
          accent: '#4a9eff',
        }
      }
    },
  },
  plugins: [],
}
