import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    // 'preview' 建置會顯示草稿並標示未核定；其餘（production）資料檔只含 approved
    __BUILD_MODE__: JSON.stringify(mode === 'preview' ? 'preview' : mode === 'production' ? 'production' : 'dev'),
  },
  build: { target: 'es2022', sourcemap: true, rollupOptions: { input: { main: 'index.html', gallery: 'gallery.html', demo: 'demo/index.html' } } },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
}))
