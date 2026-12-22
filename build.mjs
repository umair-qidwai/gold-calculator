import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, readdirSync, writeFileSync, lstatSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function securityHeaders(html) {
  function pin(tag) {
    const blocks = html.split(`<${tag}>`);
    if (blocks.length !== 2 || !blocks[1].includes(`</${tag}>`)) throw Error(`Expected one inline ${tag}`);
    const body = blocks[1].split(`</${tag}>`)[0].replace(/\r\n?/g, '\n');
    return `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
  }
  return `/*
  Content-Security-Policy: default-src 'none'; script-src ${pin('script')}; style-src ${pin('style')}; connect-src https://api.gold-api.com https://api.frankfurter.dev; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const html = readFileSync('index.html', 'utf8');
  const headers = securityHeaders(html);
  mkdirSync('dist', {recursive:true});
  if (!lstatSync('dist').isDirectory() || readdirSync('dist', {withFileTypes:true}).some(entry =>
    !entry.isFile() || !['index.html', '_headers'].includes(entry.name))) throw Error('Unexpected deployment files in dist');
  writeFileSync('dist/index.html', html);
  writeFileSync('dist/_headers', headers);
}
