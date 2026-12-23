import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer, request } from 'node:https';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { IncomingMessage } from 'node:http';
import {
  encodeServiceValue,
  decodeServiceValue,
} from '@w-sue/verd-board-app/headless';
import { check, newId } from './sharing-protocol';

export const addresses = () =>
  Object.values(networkInterfaces())
    .flatMap((rows) => rows ?? [])
    .filter((r) => r.family === 'IPv4' && !r.internal)
    .map((r) => r.address);
export async function save(file: string, data: string) {
  const temp = file + '.' + newId();
  await writeFile(temp, data, { mode: 0o600, flag: 'wx' });
  await rename(temp, file);
}
async function identity(root: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const location = join(root, 'identity.json');
  try {
    return JSON.parse(await readFile(location, 'utf8')) as {
      key: string;
      cert: string;
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const key = join(root, newId() + '.pem');
  await promisify(execFile)(
    process.platform === 'darwin' ? '/usr/bin/openssl' : 'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '365',
      '-subj',
      '/CN=verdboard.local',
      '-keyout',
      key,
      '-out',
      key + '.crt',
    ],
  );
  const value = {
    key: await readFile(key, 'utf8'),
    cert: await readFile(key + '.crt', 'utf8'),
  };
  await Promise.all([unlink(key), unlink(key + '.crt')]);
  await save(location, JSON.stringify(value));
  return value;
}
async function read(input: IncomingMessage, limit = 64 * 1024 * 1024) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.length;
    check(size <= limit);
    chunks.push(chunk);
  }
  return decodeServiceValue(JSON.parse(Buffer.concat(chunks).toString()));
}
export async function listen(
  root: string,
  ip: string,
  run: (value: unknown, token: string) => Promise<unknown>,
  allowance: (token: string) => number,
  port = 0,
) {
  check(isIP(ip) === 4);
  const tls = await identity(root);
  let pending = 0,
    reserved = 0;
  const server = createServer(
    { ...tls, minVersion: 'TLSv1.2', requestTimeout: 30000 },
    async (req, res) => {
      try {
        check(
          req.method === 'POST' &&
            req.url === '/remote/v1' &&
            !req.headers.origin &&
            req.headers['content-type'] === 'application/json',
        );
        const token = req.headers.authorization ?? '';
        check(token.startsWith('Bearer '));
        const secret = token.slice(7);
        const limit = allowance(secret);
        const length = Number(req.headers['content-length']);
        check(
          Number.isSafeInteger(length) &&
            length > 0 &&
            length <= limit &&
            pending < 8 &&
            reserved + length <= 64 * 1024 * 1024,
        );
        pending++;
        reserved += length;
        try {
          const result = await run(await read(req, length), secret);
          res.end(JSON.stringify(encodeServiceValue(result)));
        } finally {
          pending--;
          reserved -= length;
        }
      } catch {
        res.writeHead(403, { Connection: 'close' });
        res.end();
      }
    },
  );
  server.maxConnections = 24;
  server.setTimeout(30000);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, ip, () => resolve());
  });
  const address = server.address();
  check(address && typeof address === 'object');
  const invitation = Buffer.from(
    JSON.stringify({ ip, port: address.port, cert: tls.cert }),
  ).toString('base64url');
  return {
    invitation,
    port: address.port,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
export async function send(invitation: string, token: string, body: unknown) {
  check(invitation.length < 8192);
  const { ip, port, cert } = JSON.parse(
    Buffer.from(invitation, 'base64url').toString(),
  );
  check(
    typeof ip === 'string' &&
      isIP(ip) === 4 &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65535 &&
      typeof cert === 'string' &&
      cert.startsWith('-----BEGIN CERTIFICATE-----'),
  );
  return new Promise<unknown>((resolve, reject) => {
    const payload = JSON.stringify(encodeServiceValue(body));
    const req = request(
      {
        hostname: ip,
        port,
        ca: cert,
        servername: 'verdboard.local',
        agent: false,
        method: 'POST',
        path: '/remote/v1',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          Authorization: 'Bearer ' + token,
        },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error('访问被拒绝，请检查配对码或共享权限'));
          return;
        }
        read(res).then(resolve, reject);
      },
    );
    req.setTimeout(15000, () => req.destroy(new Error('主机连接超时')));
    req.on('error', reject);
    req.end(payload);
  });
}
