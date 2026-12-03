/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './public/**/*.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f4f6f9',
          100: '#e3e8f0',
          200: '#cdd7e4',
          300: '#aabed2',
          400: '#819ebb',
          500: '#6181a5',
          600: '#4c678a',
          700: '#3f5372',
          800: '#35465e',
          900: '#1f3864',
          950: '#1e2d4d',
        }
      }
    },
  },
  plugins: [],
};
