// Tiny in-process SMTP sink for tests. Captures MAIL FROM / RCPT TO / DATA; supports AUTH PLAIN/LOGIN.
export type Captured = { from: string; rcpt: string[]; data: string; authUser?: string; authPass?: string }
export type SinkOpts = { user?: string; pass?: string; mode?: 'normal' | 'hang' }

export async function startSink(opts: SinkOpts = {}) {
  const messages: Captured[] = []
  const server = Bun.listen<{ buf: string; st: any }>({
    hostname: '127.0.0.1', port: 0,
    socket: {
      open(s) {
        s.data = { buf: '', st: { from: '', rcpt: [] as string[], inData: false, data: '', auth: '' as '' | 'login-user' | 'login-pass' } }
        if (opts.mode === 'hang') return
        s.write('220 sink ESMTP\r\n')
      },
      data(s, chunk) {
        if (opts.mode === 'hang') return
        const d = s.data; const st = d.st
        d.buf += chunk.toString('utf8')
        let i: number
        while ((i = d.buf.indexOf('\r\n')) >= 0) {
          const line = d.buf.slice(0, i); d.buf = d.buf.slice(i + 2)
          if (st.inData) {
            if (line === '.') {
              st.inData = false
              messages.push({ from: st.from, rcpt: st.rcpt, data: st.data, authUser: st.user, authPass: st.pass })
              st.from = ''; st.rcpt = []; st.data = ''
              s.write('250 queued\r\n')
            } else st.data += (line.startsWith('..') ? line.slice(1) : line) + '\r\n'
            continue
          }
          if (st.auth === 'login-user') { st.user = Buffer.from(line, 'base64').toString(); st.auth = 'login-pass'; s.write('334 UGFzc3dvcmQ6\r\n'); continue }
          if (st.auth === 'login-pass') { st.pass = Buffer.from(line, 'base64').toString(); st.auth = ''; finishAuth(s, st); continue }
          const up = line.toUpperCase()
          if (up.startsWith('EHLO')) s.write(`250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n`)
          else if (up.startsWith('HELO')) s.write('250 sink\r\n')
          else if (up.startsWith('AUTH PLAIN')) {
            const [, u, p] = Buffer.from(line.slice(11).trim(), 'base64').toString().split('\0')
            st.user = u; st.pass = p; finishAuth(s, st)
          } else if (up.startsWith('AUTH LOGIN')) { st.auth = 'login-user'; s.write('334 VXNlcm5hbWU6\r\n') }
          else if (up.startsWith('MAIL FROM:')) { st.from = line.slice(10).trim(); s.write('250 ok\r\n') }
          else if (up.startsWith('RCPT TO:')) { st.rcpt.push(line.slice(8).trim()); s.write('250 ok\r\n') }
          else if (up === 'DATA') { st.inData = true; s.write('354 go\r\n') }
          else if (up === 'QUIT') { s.write('221 bye\r\n'); s.end() }
          else if (up === 'RSET' || up === 'NOOP') s.write('250 ok\r\n')
          else s.write('502 unsupported\r\n')
        }
      },
    },
  })
  function finishAuth(s: any, st: any) {
    if (opts.user !== undefined && (st.user !== opts.user || st.pass !== opts.pass)) s.write('535 bad credentials\r\n')
    else s.write('235 ok\r\n')
  }
  return { port: server.port, messages, stop: () => server.stop(true) }
}
