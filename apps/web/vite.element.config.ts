import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@zeckout/sdk': path.resolve(__dirname, '../../packages/sdk/dist/index.js'),
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    target: 'es2022',
    lib: {
      entry: path.resolve(__dirname, 'src/element/standalone.ts'),
      name: 'ZeckoutElement',
      formats: ['es'],
      fileName: () => 'zeckout-element.js',
    },
  },
});
