const { initializeApp } = require('firebase/app');
const { getDatabase, ref, query, orderByChild, limitToLast, get } = require('firebase/database');

const app = initializeApp({ databaseURL: 'https://bbcn-networking-default-rtdb.firebaseio.com' });
const rtdb = getDatabase(app);

async function test() {
  console.log('Fetching latest notifications...');
  try {
    const snap = await get(query(ref(rtdb, 'notifications'), limitToLast(5)));
    if (snap.exists()) {
      const data = snap.val();
      Object.entries(data).forEach(([key, val]) => {
        console.log(`Notification: ${val.title}`);
        console.log(`- Type: ${val.type}`);
        console.log(`- Push Status: ${val.pushStatus}`);
        console.log(`- Push Error: ${val.pushError || 'None'}`);
      });
    } else {
      console.log('No notifications found.');
    }
  } catch (e) {
    console.error('Error:', e);
  }
  process.exit(0);
}

test();
