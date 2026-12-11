import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Tauri の開発サーバーは固定のポートを使う
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
})
