import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const sharedHeaders = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const proxyConfig = {
  '/api/em-push2': {
    target: 'https://push2.eastmoney.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/em-push2/, ''),
    headers: { ...sharedHeaders, Referer: 'https://quote.eastmoney.com/' },
  },
  '/api/em-push2delay': {
    target: 'https://push2delay.eastmoney.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/em-push2delay/, ''),
    headers: { ...sharedHeaders, Referer: 'https://quote.eastmoney.com/' },
  },
  '/api/em-push2his': {
    target: 'https://push2his.eastmoney.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/em-push2his/, ''),
    headers: { ...sharedHeaders, Referer: 'https://quote.eastmoney.com/' },
  },
  '/api/em-fund': {
    target: 'https://api.fund.eastmoney.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/em-fund/, ''),
    headers: { ...sharedHeaders, Referer: 'https://fundf10.eastmoney.com/' },
  },
  '/api/em-cdn': {
    target: 'https://fund.eastmoney.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/em-cdn/, ''),
    headers: { ...sharedHeaders, Referer: 'https://fund.eastmoney.com/' },
  },
  '/api/em-search': {
    target: 'https://fundsuggest.eastmoney.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/em-search/, ''),
    headers: { ...sharedHeaders, Referer: 'https://fund.eastmoney.com/' },
  },
  '/api/qq-kline': {
    target: 'https://web.ifzq.gtimg.cn',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/qq-kline/, ''),
    headers: { ...sharedHeaders, Referer: 'https://gu.qq.com/' },
  },
  '/api/qq-qt': {
    target: 'https://qt.gtimg.cn',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/qq-qt/, ''),
    headers: { ...sharedHeaders, Referer: 'https://gu.qq.com/' },
  },
  '/api/qq-proxy': {
    target: 'https://proxy.finance.qq.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/qq-proxy/, ''),
    headers: { ...sharedHeaders, Referer: 'https://gu.qq.com/' },
  },
  '/api/sina-fx-kline': {
    target: 'https://vip.stock.finance.sina.com.cn',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/sina-fx-kline/, ''),
    headers: { ...sharedHeaders, Referer: 'https://finance.sina.com.cn/' },
  },
  '/api/sina-kline': {
    target: 'https://stock2.finance.sina.com.cn',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/sina-kline/, ''),
    headers: { ...sharedHeaders, Referer: 'https://finance.sina.com.cn/' },
  },
  '/api/sina': {
    target: 'https://hq.sinajs.cn',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/sina/, ''),
    headers: { ...sharedHeaders, Referer: 'https://finance.sina.com.cn/' },
  },
};

import { execSync } from 'node:child_process';

function readGitShortSha(): string {
  try {
    return execSync('git -C /home/antigravity/nasdaq-bao-repo rev-parse --short HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'local';
  }
}

const buildTimeLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify('v26'),
    __GIT_SHA__: JSON.stringify(readGitShortSha()),
    __BUILD_TIME__: JSON.stringify(buildTimeLabel),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: proxyConfig,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    proxy: proxyConfig,
  },
});
