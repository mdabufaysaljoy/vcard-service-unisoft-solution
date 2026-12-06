#!/bin/sh
set -eu
# Official entrypoint drops to mongodb after preparing the fresh volume/users.
cp /run/secrets/mongo_replica_key /data/configdb/vcard-keyfile
cp /run/secrets/mongo_admin_password /data/configdb/vcard-admin-password
cp /run/secrets/mongo_app_password /data/configdb/vcard-app-password
chown mongodb:mongodb /data/configdb/vcard-*
chmod 400 /data/configdb/vcard-*
export MONGO_INITDB_ROOT_PASSWORD_FILE=/data/configdb/vcard-admin-password
exec /usr/local/bin/docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --keyFile /data/configdb/vcard-keyfile
