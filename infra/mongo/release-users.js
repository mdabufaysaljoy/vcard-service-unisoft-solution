// Official fresh-volume init only. No existing account/password is overwritten.
const fs = require('fs');
const database = process.env.MONGO_APP_DB;
if (!/^[A-Za-z0-9_-]{1,50}$/.test(database ?? ''))
  throw new Error('Invalid application database name.');
const target = db.getSiblingDB(database);
target.createUser({
  user: 'vcard_app',
  pwd: fs.readFileSync('/data/configdb/vcard-app-password', 'utf8').trim(),
  roles: [{ role: 'readWrite', db: database }],
});
