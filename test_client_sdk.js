const { initializeApp } = require('firebase/app');
const { getDatabase, ref, query, orderByChild, equalTo, get, onValue } = require('firebase/database');

const app = initializeApp({ databaseURL: 'https://bbcn-networking-default-rtdb.firebaseio.com' });
const rtdb = getDatabase(app);

const q = query(ref(rtdb, 'notifications'), orderByChild('userId'), equalTo('y3zwyJfCtcTKjnbDad5flE7cT4x1'));

async function test() {
  console.log('Testing get()...');
  try {
    const snap = await get(q);
    console.log('get() succeeded. Exists?', snap.exists());
    if (snap.exists()) {
      console.log('Keys from get():', Object.keys(snap.val()).length);
    }
  } catch (e) {
    console.error('get() error:', e);
  }
  
  console.log('Testing onValue()...');
  onValue(q, (snap) => {
    console.log('onValue succeeded. Exists?', snap.exists());
    if (snap.exists()) {
      console.log('Keys from onValue():', Object.keys(snap.val()).length);
    }
    process.exit(0);
  }, (err) => {
    console.error('onValue error:', err);
    process.exit(1);
  });
}

test();
