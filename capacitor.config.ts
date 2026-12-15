import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.mrwhite',
  appName: 'Mr. White',
  webDir: 'dist',
  android: {
    // Keeps the webview from resizing under the keyboard in unexpected ways.
    adjustMarginsForEdgeToEdge: 'auto',
  },
};

export default config;
