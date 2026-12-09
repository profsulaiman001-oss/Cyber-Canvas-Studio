import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.spiexel.app',
  appName: 'Spiexel',
  // Points at the Vite build output directory (relative to this file)
  webDir: 'dist',
  // WebView background: dark, so there is no white flash before the app paints.
  backgroundColor: '#0d1117',
  server: {
    // 'https' scheme ensures the Android WebView treats the local assets as a
    // secure origin, which is required for Service Workers and IndexedDB.
    androidScheme: 'https',
  },
  android: {
    // Allow the app to run fully offline; no cleartext traffic needed.
    allowMixedContent: false,
    backgroundColor: '#0d1117',
  },
  plugins: {
    // Only read if @capacitor/splash-screen is installed; the native launch
    // screen is themed in android/app/src/main/res/values/styles.xml either way.
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: true,
      backgroundColor: '#0d1117',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    CapacitorUpdater: {
      // Manual / custom-UI mode: the app downloads and applies updates itself
      // so it can show a branded prompt before reloading.  notifyAppReady()
      // is still required on every start to clear any pending rollback flag.
      autoUpdate: false,
    },
    Media: {
      // Save exports into public, Gallery-visible media storage and request
      // the Android media permissions needed by the community Media plugin.
      androidGalleryMode: true,
    },
  },
};

export default config;
