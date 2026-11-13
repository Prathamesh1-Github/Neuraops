import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: {
    rollupOptions: {
      output: {
        // Cache-friendly vendor chunks: app code changes don't invalidate these.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
          radix: [
            '@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-popover', '@radix-ui/react-select',
            '@radix-ui/react-tabs', '@radix-ui/react-tooltip', '@radix-ui/react-alert-dialog', '@radix-ui/react-switch', '@radix-ui/react-toast',
          ],
        },
      },
    },
  },
});
