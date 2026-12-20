/** In-process S3-compatible stub: path-style PUT/GET/DELETE/HEAD object. SigV4 is NOT verified. */
export function startS3Stub() {
  const objects = new Map<string, { body: Uint8Array; type: string }>()
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname) // /bucket/key
      const o = objects.get(path)
      switch (req.method) {
        case 'PUT': {
          objects.set(path, { body: new Uint8Array(await req.arrayBuffer()), type: req.headers.get('content-type') ?? 'application/octet-stream' })
          return new Response(null, { status: 200, headers: { ETag: '"stub"' } })
        }
        case 'GET':
          return o ? new Response(o.body, { headers: { 'content-type': o.type } }) : new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 })
        case 'HEAD':
          return o ? new Response(null, { headers: { 'content-type': o.type, 'content-length': String(o.body.length) } }) : new Response(null, { status: 404 })
        case 'DELETE':
          objects.delete(path)
          return new Response(null, { status: 204 })
      }
      return new Response('nope', { status: 405 })
    },
  })
  return { objects, endpoint: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}
