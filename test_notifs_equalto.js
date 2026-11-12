const https = require('https');

https.get('https://bbcn-networking-default-rtdb.firebaseio.com/notifications.json?orderBy="userId"&equalTo="y3zwyJfCtcTKjnbDad5flE7cT4x1"', (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => {
    try {
      const parsed = JSON.parse(data);
      console.log('Keys:', Object.keys(parsed || {}));
      console.log(JSON.stringify(parsed, null, 2));
    } catch(e) {
      console.log(data);
    }
  });
});
