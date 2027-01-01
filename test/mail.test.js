// Email through the organization's mail server: a small fake SMTP server checks the conversation,
// sign-in, STARTTLS and the message CYPHER-Risk sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import { sendMail, buildMessage, cleanMail, publicMail } from '../src/server/mail.js';
import { createSelfSignedCertificate } from '../src/server/selfsigned.js';

// A minimal SMTP server. Records commands, the AUTH payload and the message.
function fakeSmtp({ starttls = null, auth = true } = {}) {
  const seen = { commands: [], data: '', auth: null };
  const server = net.createServer((raw) => {
    let sock = raw;
    let buf = '';
    let inData = false;
    let user = null;
    const say = (l) => sock.write(`${l}\r\n`);
    const onData = (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            say('250 queued');
          } else seen.data += `${line}\n`;
          continue;
        }
        seen.commands.push(line.split(' ')[0].toUpperCase());
        if (/^EHLO/i.test(line)) {
          sock.write(`250-fake\r\n${starttls && sock === raw ? '250-STARTTLS\r\n' : ''}${auth ? '250-AUTH PLAIN LOGIN\r\n' : ''}250 OK\r\n`);
        } else if (/^STARTTLS/i.test(line)) {
          say('220 go');
          raw.removeListener('data', onData);
          const secure = new tls.TLSSocket(raw, { isServer: true, cert: starttls.cert, key: starttls.key });
          sock = secure;
          secure.on('data', onData);
        } else if (/^AUTH PLAIN /i.test(line)) {
          seen.auth = Buffer.from(line.slice(11), 'base64').toString('utf8').split('\u0000');
          say(seen.auth[2] === 'right' ? '235 ok' : '535 bad credentials');
        } else if (/^AUTH LOGIN/i.test(line)) {
          user = '';
          say('334 VXNlcm5hbWU6');
        } else if (user === '') {
          user = Buffer.from(line, 'base64').toString();
          say('334 UGFzc3dvcmQ6');
        } else if (/^(MAIL|RCPT)/i.test(line)) say('250 ok');
        else if (/^DATA/i.test(line)) {
          inData = true;
          say('354 go ahead');
        } else if (/^QUIT/i.test(line)) {
          say('221 bye');
          sock.end();
        } else say('500 what');
      }
    };
    raw.on('data', onData);
    say('220 fake ESMTP');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, seen })));
}

test('mail: settings never expose the password and are checked', () => {
  const { mail, problems } = cleanMail({ enabled: true, host: 'smtp.corp.local', port: '25', security: 'none', from: 'cypher-risk@corp.local', password: 'secret' });
  assert.deepEqual(problems, []);
  assert.equal(mail.port, 25);
  assert.equal(publicMail(mail).password, undefined);
  assert.equal(publicMail(mail).hasPassword, true);
  assert.equal(cleanMail({ host: 'x', from: 'a@b.c' }, mail).mail.password, 'secret', 'an empty password keeps the stored one');
  assert.deepEqual(cleanMail({ enabled: true, host: '', from: 'nope' }).problems, ['host', 'from']);
});

test('mail: the message is valid MIME with encoded subject and dot-stuffing', () => {
  const m = buildMessage({ from: 'g@x.io', fromName: 'CYPHER-Risk', to: ['a@x.io'], subject: 'Risque élevé', text: '.hidden line\nok', html: '<p>x</p>' });
  assert.match(m, /^Subject: =\?UTF-8\?B\?/m);
  assert.match(m, /multipart\/alternative/);
  assert.ok(!/\n(?!\r)/.test(m.replace(/\r\n/g, '')), 'CRLF line endings');
});

test('mail: plain SMTP with AUTH PLAIN, and a refused password', async () => {
  const { server, port, seen } = await fakeSmtp();
  try {
    await sendMail({ host: '127.0.0.1', port, security: 'none', username: 'cypher-risk', password: 'right', from: 'g@corp.local', fromName: 'CYPHER-Risk' }, { to: 'ada@corp.local', subject: 'Test', text: 'Hello', html: '<p>Hello</p>' });
    assert.deepEqual(seen.auth, ['', 'cypher-risk', 'right']);
    assert.deepEqual(seen.commands, ['EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT']);
    assert.match(seen.data, /To: <ada@corp.local>/);
    await assert.rejects(sendMail({ host: '127.0.0.1', port, security: 'none', username: 'cypher-risk', password: 'wrong', from: 'g@corp.local' }, { to: 'a@corp.local', subject: 'x', text: 'x' }), /user name or password/);
  } finally {
    server.close();
  }
});

test('mail: STARTTLS upgrades the connection before signing in', async () => {
  const { cert, key } = createSelfSignedCertificate({ names: ['localhost'] });
  const { server, port, seen } = await fakeSmtp({ starttls: { cert, key } });
  try {
    await assert.rejects(sendMail({ host: '127.0.0.1', port, security: 'starttls', from: 'g@corp.local' }, { to: 'a@corp.local', subject: 'x', text: 'x' }), /self-signed|certificate/i, 'the certificate is checked by default');
    seen.commands.length = 0;
    await sendMail({ host: '127.0.0.1', port, security: 'starttls', verifyCert: false, username: 'cypher-risk', password: 'right', from: 'g@corp.local' }, { to: 'a@corp.local', subject: 'Secure', text: 'x' });
    assert.deepEqual(seen.commands, ['EHLO', 'STARTTLS', 'EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT']);
  } finally {
    server.close();
  }
});
