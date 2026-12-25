'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),main=path.join(root,'android','app','src','main'),res=path.join(main,'res');
const read=p=>fs.readFileSync(path.join(res,p),'utf8');
const manifest=fs.readFileSync(path.join(main,'AndroidManifest.xml'),'utf8');
if(!/android:icon="@mipmap\/ic_launcher"/.test(manifest)||!/android:roundIcon="@mipmap\/ic_launcher_round"/.test(manifest))throw new Error('Android manifest does not use the branded MedStock launcher icons.');
const adaptive=read('mipmap-anydpi-v26/ic_launcher.xml');
if(!adaptive.includes('@drawable/medstock_launcher_foreground')||!adaptive.includes('@color/medstock_launcher_background'))throw new Error('Adaptive launcher icon is missing its MedStock foreground/background.');
if(!read('mipmap/ic_launcher.xml').includes('M19,7h10v12h12v10'))throw new Error('Legacy launcher fallback is not the MedStock vector.');
if(!read('drawable/medstock_splash.xml').includes('M43,18h22v25'))throw new Error('Branded splash vector is missing.');
const v31=fs.readFileSync(path.join(res,'values-v31','styles.xml'),'utf8');
if(!v31.includes('windowSplashScreenAnimatedIcon')||!v31.includes('@drawable/medstock_splash'))throw new Error('Android 12+ splash theme does not use the MedStock mark.');
for(const density of ['mipmap-mdpi','mipmap-hdpi','mipmap-xhdpi','mipmap-xxhdpi','mipmap-xxxhdpi']){
 for(const file of ['ic_launcher.png','ic_launcher_round.png','ic_launcher_foreground.png'])if(fs.existsSync(path.join(res,density,file)))throw new Error('Default launcher placeholder remains: '+density+'/'+file);
}
console.log('PASS Branded MedStock launcher icon and splash are configured for adaptive, legacy and Android 12+ launchers.');
