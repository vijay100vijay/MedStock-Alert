import { LocalNotifications } from '@capacitor/local-notifications';
import { registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { App } from '@capacitor/app';
import { BackgroundRunner } from '@capacitor/background-runner';
import { Browser } from '@capacitor/browser';
import { BarcodeScanner, BarcodeFormat } from '@capacitor-mlkit/barcode-scanning';

const MedStockSettings = registerPlugin('MedStockSettings');

// Expose official Capacitor plugins to the framework-free app shell.
if (typeof window !== 'undefined') {
  window.MedStockLocalNotifications = LocalNotifications;
  window.MedStockSettings = MedStockSettings;
  window.MedStockFilesystem = { plugin: Filesystem, Directory };
  window.MedStockShare = Share;
  window.MedStockApp = App;
  window.MedStockBackgroundRunner = BackgroundRunner;
  window.MedStockBrowser = Browser;
  window.MedStockBarcodeScanner = { plugin: BarcodeScanner, BarcodeFormat };
}
