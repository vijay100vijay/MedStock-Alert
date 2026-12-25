'use strict';
const assert = require('node:assert/strict');
const { configureAndroidAbis } = require('./configure-android-abis');

const fixture = `android {
    buildTypes {
        debug {
            applicationIdSuffix ".debug"
        }
        release {
            minifyEnabled false
        }
    }
}`;
const result = configureAndroidAbis(fixture);
const types = result.slice(result.indexOf('buildTypes'));
const release = types.slice(types.indexOf('release {'), types.indexOf('debug {') > -1 ? types.indexOf('debug {') : undefined);
assert.match(release, /abiFilters 'armeabi-v7a', 'arm64-v8a'/);
const debug = types.slice(types.indexOf('debug {'));
assert.doesNotMatch(debug, /abiFilters/);
assert.match(result, /applicationIdSuffix ".debug"/);
console.log('PASS  Release ABI filter contains only ARM ABIs');
console.log('PASS  Debug ABI configuration leaves emulator ABIs unrestricted');
