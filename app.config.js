// app.json stays the source of truth. APP_VARIANT=vpstest (scripts/build-vps-test-apk.js) makes a
// separate test app on the self-hosted backend: own package, so it installs next to the real app,
// and no over-the-air updates, so a production update can't swap its bundle back to Firebase.
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'vpstest') return config;
  return {
    ...config,
    name: `${config.name} VPS Test`,
    android: {
      ...config.android,
      package: 'com.netconnect.app.vpstest',
      googleServicesFile: process.env.VPS_GOOGLE_SERVICES_FILE || config.android.googleServicesFile,
    },
    updates: { ...config.updates, enabled: false },
  };
};
