import mongoose from 'mongoose';

export interface Database {
  isReady(): Promise<boolean>;
  close(): Promise<void>;
}
/** One bounded connection pool; no model or persistence detail crosses the API boundary. */
export function createMongoDatabase(
  uri: string,
): Database & { connection: mongoose.Connection } {
  const connection = mongoose.createConnection(uri, {
    bufferCommands: false,
    serverSelectionTimeoutMS: 1500,
    connectTimeoutMS: 1500,
    socketTimeoutMS: 1500,
    maxPoolSize: 10,
    heartbeatFrequencyMS: 1000,
  });
  // Initial failures are represented by readiness, never logged with URI/credentials.
  void connection.asPromise().catch(() => undefined);
  return {
    connection,
    async isReady() {
      if (connection.readyState !== 1 || !connection.db) return false;
      try {
        await connection.db.admin().ping({ timeoutMS: 1500 });
        return true;
      } catch {
        return false;
      }
    },
    async close() {
      await connection.close();
    },
  };
}
