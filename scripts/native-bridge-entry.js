import { LocalNotifications } from '@capacitor/local-notifications';

// Expose the official Capacitor plugin to the app's framework-free HTML entry point.
if (typeof window !== 'undefined') {
  window.MedStockLocalNotifications = LocalNotifications;
}
