// Build the web app against the self-hosted backend and publish it to a Firebase Hosting preview
// channel (its own *.web.app link). The live site, dist/ and the mobile apps are not touched.
//   node scripts/deploy-vps-test.js [backendUrl]
const { execSync } = require('child_process');
const path = require('path');

const backend = process.argv[2] || 'https://200-97-180-57.sslip.io';
const hostingDir = path.join(__dirname, '..', 'server', 'hosting');
const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });

run(`npx expo export --platform web --clear --output-dir ${path.join(hostingDir, 'dist')}`, {
  env: { ...process.env, EXPO_PUBLIC_BACKEND_URL: backend },
});
run('npx firebase hosting:channel:deploy vps-test --expires 30d --project bbcn-networking', { cwd: hostingDir });
