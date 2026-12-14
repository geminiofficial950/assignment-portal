// Server-only. One shared MongoDB client per server instance (reused across hot reloads in dev).
import { MongoClient, type Db } from "mongodb";

export const DEFAULT_DB = "assessment_writer";

const globalForMongo = globalThis as unknown as { _mongoClient?: Promise<MongoClient> };

export async function getDb(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Add it to .env (and to the Vercel project settings).");
  globalForMongo._mongoClient ??= new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 10_000 }).connect().catch((err) => {
    globalForMongo._mongoClient = undefined; // let the next request try again
    throw err;
  });
  const client = await globalForMongo._mongoClient;
  // Always this app's own database (MONGODB_DB overrides), never the one named in the URI:
  // the cluster may be shared with other apps whose data must not be mixed with ours.
  return client.db(process.env.MONGODB_DB || DEFAULT_DB);
}
