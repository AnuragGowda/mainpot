import { createServer } from "node:http";

// Answers the server's own session check for the made-up accounts. Browser
// requests to this address are answered by each spec's routes.
createServer((request, response) => {
  const token = request.headers.authorization?.split(" ")[1] ?? "";
  let claims = {};
  try { claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()); } catch {}
  const known = request.url === "/auth/v1/user" && claims.fixture;
  // Anything else looks like an outage, which leaves the session cookie alone.
  response.writeHead(known ? 200 : 503, { "content-type": "application/json" });
  response.end(JSON.stringify(known ? { id: claims.sub, aud: "authenticated", role: "authenticated", is_anonymous: false, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } : { message: "unavailable" }));
}).listen(3198, "127.0.0.1");
