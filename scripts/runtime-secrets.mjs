import { readFileSync, lstatSync } from 'node:fs';
/** Node preload for API/admin only. Compose secrets are never copied into images. */
if (process.env.MONGODB_URI_FILE) {
  if (process.env.MONGODB_URI)
    throw new Error('Specify only one MongoDB credential source.');
  const file = process.env.MONGODB_URI_FILE,
    stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192)
    throw new Error('Invalid MongoDB secret file.');
  const uri = readFileSync(file, 'utf8').trim();
  if (!/^mongodb(?:\+srv)?:\/\/\S+$/.test(uri))
    throw new Error('Invalid MongoDB credential configuration.');
  process.env.MONGODB_URI = uri;
}
