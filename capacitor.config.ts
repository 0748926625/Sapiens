import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sapiens.temple',
  appName: 'Le temple du savoir',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    url:"https://letempledusavoir.ai.studio/",
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
