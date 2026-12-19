// Stand-ins for 'firebase/app' and 'firebase/firestore' (the app only initialises them).
const app = { name: '[DEFAULT]', options: {} };
export const initializeApp = (..._args: unknown[]) => app;
export const getApps = () => [app];
export const getApp = () => app;
export const getFirestore = (..._args: unknown[]) => ({});
