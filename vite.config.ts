import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: {
    // Bind to IPv4 loopback explicitly. With "localhost", Node may bind only to ::1 (IPv6),
    // and a browser that tries 127.0.0.1 then cannot connect. Loopback only: not reachable from the network.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // '/api/' with the slash: '/api' would also capture the module '/api.ts' and break the page.
    proxy: { '/api/': 'http://127.0.0.1:3000' },
  },
});
