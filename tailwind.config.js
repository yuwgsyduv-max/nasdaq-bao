/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        stonebg: '#F4F4F2',
        surface: '#FFFFFF',
        trough: '#ECECE9',
        obsidian: '#111111',
        avocado: '#C7E96E',
        'avocado-soft': '#EAF6C9',
        'avocado-ink': '#1D3B0A',
        cream: '#FCE89C',
        'cream-ink': '#5C4406',
        coral: '#EF5B5B',
        'coral-soft': '#FCE8E8',
        forest: '#2E9E5B',
        'forest-soft': '#E6F5EC',
        muted: '#8A8A86',
        hairline: '#EAEAE6',
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          '"Inter"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
      },
      borderRadius: {
        card: '24px',
        hero: '28px',
      },
    },
  },
  plugins: [],
};
