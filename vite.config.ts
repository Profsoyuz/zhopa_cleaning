import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/zhopa_cleaning/' : '/',
  plugins: [react()],
  server: { allowedHosts: ['.e2b.app'] },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('node_modules/postprocessing/') || id.includes('node_modules/@react-three/postprocessing/')) return 'effects';
          if (id.includes('node_modules/@react-three/')) return 'react-three';
        }
      }
    }
  }
}));
