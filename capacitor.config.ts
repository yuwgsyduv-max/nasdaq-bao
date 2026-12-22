import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nasdaqbao.app',
  appName: '基金宝',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  backgroundColor: '#F4F4F2',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F4F4F2',
  },
};

export default config;
