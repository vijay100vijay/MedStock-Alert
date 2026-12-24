'use strict';
const fs=require('node:fs');
const path=require('node:path');
const file=path.resolve(__dirname,'..','android','app','build.gradle');
if(!fs.existsSync(file)) throw new Error('Generated Android app/build.gradle is missing.');
for(const name of ['MEDSTOCK_KEYSTORE_FILE','ANDROID_KEYSTORE_PASSWORD','ANDROID_KEY_ALIAS','ANDROID_KEY_PASSWORD','MEDSTOCK_VERSION_CODE','MEDSTOCK_VERSION_NAME']){
  if(!process.env[name]) throw new Error('Missing required release environment variable: '+name);
}
let gradle=fs.readFileSync(file,'utf8');
if(!/versionCode\\s+\\d+/.test(gradle)) throw new Error('Could not find generated Android versionCode.');
if(!/versionName\\s+['"][^'"]+['"]/.test(gradle)) throw new Error('Could not find generated Android versionName.');
gradle=gradle.replace(/versionCode\\s+\\d+/, 'versionCode Integer.parseInt(System.getenv("MEDSTOCK_VERSION_CODE"))');
gradle=gradle.replace(/versionName\\s+['"][^'"]+['"]/, 'versionName System.getenv("MEDSTOCK_VERSION_NAME")');
if(!gradle.includes('signingConfigs {')){
  const buildTypesIndex=gradle.indexOf('buildTypes {');
  if(buildTypesIndex<0) throw new Error('Could not find Android buildTypes block.');
  const signing=`signingConfigs {
        release {
            storeFile file(System.getenv("MEDSTOCK_KEYSTORE_FILE"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }

    `;
  gradle=gradle.slice(0,buildTypesIndex)+signing+gradle.slice(buildTypesIndex);
}
if(!/buildTypes\\s*\\{[\\s\\S]*?release\\s*\\{[\\s\\S]*?signingConfig\\s+signingConfigs\\.release/.test(gradle)){
  const match=gradle.match(/buildTypes\\s*\\{[\\s\\S]*?release\\s*\\{/);
  if(!match) throw new Error('Could not find the generated release build type.');
  const at=match.index+match[0].length;
  gradle=gradle.slice(0,at)+'\\n            signingConfig signingConfigs.release'+gradle.slice(at);
}
fs.writeFileSync(file,gradle,'utf8');
console.log('Configured Android release signing from CI-only environment variables.');
