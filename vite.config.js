import { defineConfig } from 'vite';

const UNUSED_JSPDF_OPTIONAL_DEPS = new Set(['html2canvas', 'canvg', 'dompurify']);

function stubUnusedJspdfOptionalDeps() {
  return {
    name: 'stub-unused-jspdf-optional-deps',
    enforce: 'pre',
    resolveId(id) {
      if (UNUSED_JSPDF_OPTIONAL_DEPS.has(id)) {
        return `\0stub-${id}`;
      }
      return null;
    },
    load(id) {
      if (id.startsWith('\0stub-')) {
        return 'export default null;';
      }
      return null;
    },
    transform(code, id) {
      if (!id.includes('jspdf')) return null;
      const replaced = code.replace(
        /\bimport\(\s*["'](html2canvas|dompurify|canvg)["']\s*\)/g,
        'Promise.reject(new Error("Optional jsPDF dependency disabled"))'
      );
      if (replaced === code) return null;
      return { code: replaced, map: null };
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [stubUnusedJspdfOptionalDeps()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5173
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true
  }
});
