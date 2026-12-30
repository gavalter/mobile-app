const config = {
  appId: 'com.gavalter.ai',
  appName: 'Gavalter AI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#0A0D12',
      showSpinner: false,
    },
  },
};

export default config;
