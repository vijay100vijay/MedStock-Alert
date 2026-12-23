import { LocalNotifications } from '@capacitor/local-notifications';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

// Expose the official Capacitor plugins to the framework-free HTML entry point.
if (typeof window !== 'undefined') {
  window.MedStockLocalNotifications = LocalNotifications;
  window.MedStockFilesystem = { plugin: Filesystem, Directory };
  window.MedStockShare = Share;
}
