module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#f9f9ff',
        'surface-container-lowest': '#ffffff',
        'surface-container-low': '#f0f3ff',
        primary: '#00b4a2',
        'primary-dark': '#00897b',
        volt: '#ffd166',
        coral: '#ff6b5b',
        ink: '#1e293b',
        'ink-muted': '#64748b',
        'outline-variant': '#e2e8f0',
      },
      fontFamily: {
        headline: ['Fredoka', 'system-ui', 'sans-serif'],
        body: ['Nunito', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        '2xl': '16px',
        xl: '12px',
      },
    },
  },
  plugins: [],
};
