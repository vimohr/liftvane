import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.vimohr.liftvane',
  appName: 'Liftvane',
  webDir: 'dist',
  plugins: {
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/CapacitorDatabase',
      iosIsEncryption: false,
      androidIsEncryption: false,
    },
    Keyboard: {
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      // The app hides the splash once the database is open; the timeout is only a safety net.
      launchAutoHide: true,
      launchShowDuration: 5000,
      backgroundColor: '#f6f7fb',
    },
  },
};

export default config;
