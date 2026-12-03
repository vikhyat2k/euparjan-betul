/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#e8eef5',
          100: '#c5d4e6',
          200: '#9fb7d4',
          300: '#7999c2',
          400: '#5c82b4',
          500: '#3f6ba6',
          600: '#345f99',
          700: '#274f88',
          800: '#1a3f78',
          900: '#1e3a5f',
          950: '#0f1f35',
        },
        wheat: {
          50: '#fef9ee',
          100: '#fdf0d0',
          200: '#fbde9d',
          300: '#f8c660',
          400: '#f5aa30',
          500: '#f29010',
          600: '#e0720a',
          700: '#ba540b',
          800: '#944211',
          900: '#783712',
        }
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Devanagari', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
