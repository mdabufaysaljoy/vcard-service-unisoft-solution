// Local Docker setup only. Repeated runs preserve the existing replica configuration/data.
try {
  rs.status();
} catch (error) {
  if (error.code !== 94) throw error;
  rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] });
}
let primary = false;
for (let attempt = 0; attempt < 100; attempt++) {
  if (db.hello().isWritablePrimary) {
    primary = true;
    break;
  }
  sleep(200);
}
if (!primary)
  throw new Error(
    'Local replica set did not become primary within 20 seconds.',
  );
