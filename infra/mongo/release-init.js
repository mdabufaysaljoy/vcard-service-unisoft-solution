const fs = require('fs');
const connection = new Mongo('mongodb://mongo:27017/?directConnection=true');
const admin = connection.getDB('admin');
if (
  !admin.auth(
    'vcard_admin',
    fs.readFileSync('/data/configdb/vcard-admin-password', 'utf8').trim(),
  )
)
  throw new Error('Replica-set administration unavailable.');
let config;
try {
  config = admin.runCommand({ replSetGetConfig: 1 });
} catch (error) {
  if (error.code !== 94) throw error;
  config = { code: 94 };
}
if (config.code === 94) {
  const result = admin.runCommand({
    replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] },
  });
  if (!result.ok) throw new Error('Replica-set initialization failed.');
} else if (
  !config.ok ||
  config.config._id !== 'rs0' ||
  config.config.members.length !== 1 ||
  config.config.members[0].host !== 'mongo:27017'
) {
  throw new Error(
    'Existing replica configuration differs. Administrative review required; no reconfiguration performed.',
  );
}
let primary = false;
for (let attempt = 0; attempt < 150; attempt++) {
  if (admin.runCommand({ hello: 1 }).isWritablePrimary) {
    primary = true;
    break;
  }
  sleep(200);
}
if (!primary) throw new Error('Replica-set primary unavailable.');
print('Release replica set ready; existing data preserved.');
