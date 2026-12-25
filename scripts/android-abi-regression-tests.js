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
assert.match(types, /release\\s*\\{[\\s\\S]*?abiFilters 'armeabi-v7a', 'arm64-v8a'/);
const debugMatch = types.match(/debug\\s*\\{([\\s\\S]*?)\\n\\s*\\}/);
assert.ok(debugMatch, 'Debug build type must remain present');
assert.doesNotMatch(debugMatch[1], /abiFilters/);
assert.match(result, /applicationIdSuffix ".debug"/);
console.log('PASS  Release ABI filter contains only ARM ABIs');
console.log('PASS  Debug ABI configuration leaves emulator ABIs unrestricted');
