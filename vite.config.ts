import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const isLoopback = (ip?: string) => {
  if (!ip) return true;
  const clean = ip.trim().replace(/^::ffff:/, '');
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost' || clean === '';
};

const extractClientIp = (req: any): string => {
  const headers = req.headers || {};
  const candidates: string[] = [];

  const pushHeader = (val: string | string[] | undefined) => {
    if (!val) return;
    const str = Array.isArray(val) ? val.join(',') : val;
    for (const part of str.split(',')) {
      const cleaned = part.trim().replace(/^::ffff:/, '');
      if (cleaned) candidates.push(cleaned);
    }
  };

  pushHeader(headers['cf-connecting-ip']);
  pushHeader(headers['true-client-ip']);
  pushHeader(headers['x-original-forwarded-for']);
  pushHeader(headers['x-real-ip']);
  pushHeader(headers['x-client-ip']);
  pushHeader(headers['x-forwarded-for']);

  // Parse RFC 7239 Forwarded header (e.g. "for=192.0.2.60;proto=http")
  if (typeof headers['forwarded'] === 'string') {
    const match = headers['forwarded'].match(/for="?\[?([^;\]," ]+)/i);
    if (match && match[1]) candidates.push(match[1].replace(/^::ffff:/, ''));
  }

  // Direct socket IP (e.g. LAN device 192.168.x.x)
  const socketIp = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  if (socketIp) candidates.push(socketIp);

  // Return first non-loopback IP; fall back to socket IP
  return candidates.find((ip) => !isLoopback(ip)) || socketIp || '127.0.0.1';
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const clientIp = extractClientIp(req);
            if (clientIp) {
              proxyReq.setHeader('x-forwarded-for', clientIp);
              proxyReq.setHeader('x-real-ip', clientIp);
            }
          });
        },
      },
    },
  },
});
