const fs = require('fs');
const path = require('path');

const base = 'C:\\Users\\sankh\\AppData\\Local\\Google\\Chrome\\User Data';
const dirs = fs.readdirSync(base);

for (const d of dirs) {
  // Check Local Storage
  const lsPath = path.join(base, d, 'Local Storage', 'leveldb');
  if (fs.existsSync(lsPath)) {
    try {
      const files = fs.readdirSync(lsPath);
      for (const f of files) {
        if (f.endsWith('.log') || f.endsWith('.ldb')) {
          try {
            const content = fs.readFileSync(path.join(lsPath, f), 'utf8');
            if (content.includes('firebase:authUser') || content.includes('bbcn-networking')) {
              console.log('Profile (LocalStorage):', d, 'File:', f);
              const m = content.match(/"uid":"([^"]+)"/g);
              if (m) console.log('  UIDs:', Array.from(new Set(m)));
            }
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  // Check IndexedDB
  const idbPath = path.join(base, d, 'IndexedDB');
  if (fs.existsSync(idbPath)) {
    try {
      const subdirs = fs.readdirSync(idbPath);
      for (const sd of subdirs) {
        if (sd.includes('bbcn-networking')) {
          console.log('Profile (IndexedDB bbcn):', d, 'Subdir:', sd);
          const fullSub = path.join(idbPath, sd);
          const files = fs.readdirSync(fullSub);
          for (const f of files) {
            if (f.endsWith('.log') || f.endsWith('.ldb')) {
              try {
                const content = fs.readFileSync(path.join(fullSub, f), 'utf8');
                const m = content.match(/"uid":"([^"]+)"/g);
                if (m) console.log('  UIDs in IDB:', Array.from(new Set(m)));
                const emails = content.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
                if (emails) console.log('  Emails in IDB:', Array.from(new Set(emails)));
              } catch (e) {}
            }
          }
        }
      }
    } catch (e) {}
  }
}
