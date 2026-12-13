/**
 * Downloads a picture given by address in an import (destinations' "photo address" column).
 *
 * The address comes from a file, so it is treated as hostile: only http(s), only public internet addresses (the
 * address a host name resolves to is checked on every connection, which also covers redirects and DNS rebinding),
 * at most 15 MB, 20 seconds and 3 redirects, and the answer must say it is an image. storeImage() then decodes it, so
 * anything that is not really a picture is refused there.
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { config } from '../../config/env.js';

const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;

/** Whether an IP address is on the public internet (not private, loopback, link-local, carrier-grade NAT …). */
export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && ip.startsWith('192.0.0.')) || (b === 0 && ip.startsWith('192.0.2.')))) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPublicAddress(mapped[1]!);
    if (v === '::' || v === '::1') return false;
    if (/^(fc|fd)/.test(v) || /^fe[89ab]/.test(v) || v.startsWith('ff') || v.startsWith('2001:db8')) return false;
    return true;
  }
  return false;
}

/** DNS lookup that refuses non-public addresses – used for the actual connection, so the checked address is the one used. */
const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 4);
    const list = Array.isArray(addresses) ? addresses : [addresses];
    const ok = list.find((a) => isPublicAddress(a.address));
    if (!ok || list.some((a) => !isPublicAddress(a.address))) {
      return callback(Object.assign(new Error(`Refusing to fetch from ${hostname}: not a public address`), { code: 'EBLOCKED' }), '', 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, [ok]);
    callback(null, ok.address, ok.family);
  });
};

function get(url: URL, redirects: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return reject(new Error('Only http and https addresses can be fetched.'));
    if (net.isIP(url.hostname.replace(/^\[|\]$/g, '')) && !isPublicAddress(url.hostname.replace(/^\[|\]$/g, ''))) {
      return reject(new Error('Refusing to fetch from a non-public address.'));
    }
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.get(
      url,
      {
        lookup: publicLookup,
        timeout: TIMEOUT_MS,
        headers: { 'User-Agent': `TravelSphere/${config.version} (photo import)`, Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirects >= MAX_REDIRECTS) return reject(new Error('Too many redirects.'));
          get(new URL(res.headers.location, url), redirects + 1).then(resolve, reject);
          return;
        }
        if (status !== 200) {
          res.resume();
          // "Too many requests" / "busy": the caller may try again after the time the server asks for.
          const wait = Number(res.headers['retry-after']);
          return reject(Object.assign(new Error(`The server answered ${status}.`), { status, retryAfterS: Number.isFinite(wait) ? wait : null }));
        }
        const type = String(res.headers['content-type'] ?? '');
        if (!/^image\//i.test(type)) {
          res.resume();
          return reject(new Error('The address is not a picture.'));
        }
        if (Number(res.headers['content-length'] ?? 0) > MAX_BYTES) {
          res.resume();
          return reject(new Error('The picture is too large.'));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            req.destroy(new Error('The picture is too large.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('The picture took too long to download.')));
    req.on('error', reject);
  });
}

/**
 * Downloads a picture. A refusal carries the HTTP status and the server's Retry-After (seconds), so the caller can
 * wait and try again when the server limits the rate of requests (HTTP 429 or 503).
 */
export async function fetchRemoteImage(address: string): Promise<Buffer> {
  return get(new URL(address), 0);
}
