/**
 * Run your own ZeroCloud sync server.
 *
 *   npm run example:server
 *   # -> listening on http://localhost:8787
 *
 * ⚠️ The authorize hook below is a demo shared-secret check. In
 * production, verify your app's session/JWT and confirm the caller
 * owns the namespace they are syncing.
 */
import { createSyncServer } from "../src/server.js";

const port = Number(process.env.PORT ?? 8787);

createSyncServer({
  authorize: (req) =>
    req.headers.authorization === `Bearer ${process.env.ZEROCLOUD_TOKEN ?? "dev-token"}`,
}).listen(port, () => {
  console.log(`ZeroCloud sync server on http://localhost:${port}`);
});
