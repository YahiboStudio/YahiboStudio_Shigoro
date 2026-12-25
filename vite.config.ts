import { defineConfig } from 'vite';

// ブラウザ版とデスクトップ版（Tauri）で同じものを使う。どの場所に置いても動くよう、パスは相対にする
export default defineConfig({
  base: './',
  clearScreen: false,
  server: { port: 1430, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: ['chrome111', 'safari16.2', 'firefox113'] },
});
