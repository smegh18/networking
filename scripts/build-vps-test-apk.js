// Builds "Brahmin Connect VPS Test" (com.netconnect.app.vpstest), an Android APK that talks to the
// self-hosted backend. Builds in a sibling copy of the project so this repo's android/ is untouched.
//   node scripts/build-vps-test-apk.js [backendUrl]
// Output: backups/BrahminConnect-vpstest.apk (backups/ is git-ignored)
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const backend = process.argv[2] || 'https://200-97-180-57.sslip.io';
const repo = path.join(__dirname, '..');
const work = path.join(repo, '..', 'nc-vpstest'); // short path: Windows native builds break on long ones
const run = (cmd, cwd, env = {}) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

// 1. fresh copy of the project sources (robocopy exit codes below 8 mean success)
const skip = ['node_modules', 'android', 'ios', '.git', 'dist', 'backups', 'functions', 'server', '.expo', '.firebase'];
try {
  execSync(`robocopy "${repo}" "${work}" /MIR /NFL /NDL /NJH /NJS /NP /XD ${skip.map((d) => `"${path.join(repo, d)}"`).join(' ')} "${path.join(work, 'node_modules')}"`, { stdio: 'inherit' });
} catch (e) {
  if (e.status >= 8) throw e;
}
if (!fs.existsSync(path.join(work, 'node_modules'))) {
  execSync(`mklink /J "${path.join(work, 'node_modules')}" "${path.join(repo, 'node_modules')}"`, { shell: 'cmd.exe', stdio: 'inherit' });
}

// 2. google-services.json for the test package (same Firebase project; only the package name differs)
const gs = JSON.parse(fs.readFileSync(path.join(repo, 'google-services.json'), 'utf8'));
gs.client = gs.client.map((c) => ({ ...c, client_info: { ...c.client_info,
  android_client_info: { ...c.client_info.android_client_info, package_name: 'com.netconnect.app.vpstest' } } }));
fs.writeFileSync(path.join(work, 'google-services-vpstest.json'), JSON.stringify(gs, null, 2));

// 3. native project + release APK (signed with the debug keystore, as the Expo template does)
const env = { APP_VARIANT: 'vpstest', VPS_GOOGLE_SERVICES_FILE: './google-services-vpstest.json', EXPO_PUBLIC_BACKEND_URL: backend, CI: '1' };
run('npx expo prebuild --platform android --clean --no-install', work, env);
run(`"${path.join(work, 'android', 'gradlew.bat')}" assembleRelease --no-daemon --max-workers=2 -PreactNativeArchitectures=arm64-v8a`, path.join(work, 'android'), env);

const apk = path.join(work, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const out = path.join(repo, 'backups', 'BrahminConnect-vpstest.apk');
fs.copyFileSync(apk, out);
console.log(`\nAPK: ${out}`);
