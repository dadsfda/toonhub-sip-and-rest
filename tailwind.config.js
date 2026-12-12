/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Anton', 'Impact', '"Arial Black"', 'sans-serif'],
        sans: ['Inter', '"Microsoft YaHei UI"', '"Segoe UI"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
