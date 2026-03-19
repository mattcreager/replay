import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@replay/replayer': resolve(__dirname, '../replayer/src/index.ts'),
      '@replay/core': resolve(__dirname, '../core/src/index.ts'),
    },
  },
});
