import { defineConfig } from 'vite';
import { resolve } from 'path';
import { splitData } from './scripts/split_data';

export default defineConfig({
  base: './',
  plugins: [splitData('ireland-mtdna-atlas', ['ancient'])],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        poster: resolve(__dirname, 'poster.html'),
      },
    },
  },
});
