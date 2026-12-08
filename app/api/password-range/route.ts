// Only a five-character hash prefix is accepted. Never log request bodies or
// upstream URLs: the prefix is part of the upstream URL by HIBP's API design.
export async function POST(request: Request) {
  const headers = { "cache-control": "no-store" };
  const length = request.headers.get("content-length");
  if (length !== null && length !== "5") return new Response(null, { status: 400, headers });
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400, headers });
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 5) {
        await reader.cancel();
        return new Response(null, { status: 400, headers });
      }
      chunks.push(value);
    }
    const prefix = new TextDecoder().decode(Uint8Array.from(chunks.flatMap(chunk => Array.from(chunk))));
    if (!/^[A-F0-9]{5}$/.test(prefix)) return new Response(null, { status: 400, headers });
    const upstream = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true" },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      redirect: "error",
    });
    if (!upstream.ok) return new Response(null, { status: 503, headers });
    const body = await upstream.text();
    if (body.length > 100_000) return new Response(null, { status: 503, headers });
    return new Response(body, { headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
