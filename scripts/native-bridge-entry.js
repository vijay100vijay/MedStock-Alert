import { LocalNotifications } from '@capacitor/local-notifications';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { BarcodeScanner, BarcodeFormat } from '@capacitor-mlkit/barcode-scanning';

// Expose official Capacitor plugins to the framework-free app shell.
if (typeof window !== 'undefined') {
  window.MedStockLocalNotifications = LocalNotifications;
  window.MedStockFilesystem = { plugin: Filesystem, Directory };
  window.MedStockShare = Share;
  window.MedStockApp = App;
  window.MedStockBrowser = Browser;
  window.MedStockBarcodeScanner = { plugin: BarcodeScanner, BarcodeFormat };
}
