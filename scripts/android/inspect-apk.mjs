import { inspectApk } from './common.mjs';

if (!process.argv[2]) throw new Error('Usage: npm run android:inspect -- path/to/app.apk');
console.log(JSON.stringify(inspectApk(process.argv[2]), null, 2));
