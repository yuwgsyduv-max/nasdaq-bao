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
  plugins: {
    // We invoke CapacitorHttp.get() explicitly in marketApi.ts for deterministic
    // HTTPS headers (Referer/User-Agent) and Base64->GBK decoding on Android.
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
