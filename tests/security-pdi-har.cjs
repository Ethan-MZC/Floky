// Offline, one Chrome "sanitized HAR with content" per role. Do not share the
// capture: Studio bodies, custom headers and URLs may still contain secrets.
// No network, archive extraction, persistence or printing of input values.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
require('../extension/security-model.js');
const model = globalThis.flokySecurityModel;
const maxBody = 524288;
const id = /^[a-f0-9]{32}$/;
const route = /^\/api\/(?!now\/)[a-z][a-z0-9_]{0,63}\/[a-z][a-z0-9_]{0,63}\/security$/;
const usage = 'node tests/security-pdi-har.cjs <capture.har> --config <instances.json> ' +
  '(--manifest <manifest.json> [--root-index N] | --flow <id>) --role user|reviewer ' +
  '[--instance-index N] [--markers <strings.json>]\n' +
  'Use explicit zero-based indexes for multiple instances or roots. Use only local files.\n' +
  'Exit 0 = selected GET(s) verified in this capture, 1 = review, 2 = invalid input.';
const limits = [
  'Only entries in this HAR. No independent coverage of the service worker or side panel.',
  'Request attribution, omitted or redacted data, and transformed markers cannot be verified.',
  'Other Studio traffic can include markers. External attempts alone do not establish disclosure.'
];

function check(ok) {
  if (!ok) throw new Error('invalid input');
}
function utf8(bytes) {
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
function readJSON(file,limit) {
  check(typeof file === 'string' && file && !/^(?:[\\/]{2}|[a-z]+:\/{2})/i.test(file));
  const local = path.resolve(file);
  check(!/^[\\/]{2}/.test(local) && fs.lstatSync(local).isFile());
  const fd = fs.openSync(local,'r');
  try {
    const stat = fs.fstatSync(fd);
    check(stat.isFile() && stat.size > 0 && stat.size <= limit);
    const buf = Buffer.alloc(stat.size);
    check(fs.readSync(fd,buf) === buf.length && fs.readSync(fd,Buffer.alloc(1)) === 0);
    return JSON.parse(utf8(buf));
  } finally { fs.closeSync(fd); }
}
function select(list,index) {
  check(Array.isArray(list) && list.length && (index === undefined ? list.length === 1 : /^(0|[1-9]\d*)$/.test(index)));
  check(Number(index ?? 0) < list.length);
  return list[index ?? 0];
}
function input(args) {
  const [file,...options] = args;
  check(file && !file.startsWith('-') && options.length % 2 === 0);
  const opts = Object.create(null);
  for (let i=0;i<options.length;i+=2) {
    const key = options[i];
    check(['--config','--manifest','--flow','--role','--root-index','--instance-index','--markers'].includes(key)
      && !Object.hasOwn(opts,key) && options[i+1]);
    opts[key] = options[i+1];
  }
  const role = opts['--role'];
  check(['user','reviewer'].includes(role) && !!opts['--manifest'] !== !!opts['--flow']);
  let flow = opts['--flow'];
  if (opts['--manifest']) {
    const {roots} = readJSON(opts['--manifest'],1024*1024);
    check(roots && typeof roots === 'object' && !Array.isArray(roots));
    flow = select(Object.keys(roots),opts['--root-index']);
  } else check(!opts['--root-index']);
  check(id.test(flow));
  const {instances} = readJSON(opts['--config'],256*1024);
  const {origin,environment,endpoint} = select(instances,opts['--instance-index']);
  const url = new URL(origin);
  check(typeof origin === 'string' && url.origin === origin && url.protocol === 'https:' &&
    !url.hostname.includes('*') && url.hostname !== 'service-now.com' &&
    (url.hostname.endsWith('.service-now.com') ? environment === 'B' && !url.port : environment === 'A') &&
    typeof endpoint === 'string' && route.test(endpoint));
  const markers = opts['--markers'] ? readJSON(opts['--markers'],16384) : [];
  check(Array.isArray(markers) && markers.length <= 32 &&
    markers.every(s=>typeof s === 'string' && s.trim().length >= 4 && s.length <= 256));
  const entries = readJSON(file,64*1024*1024)?.log?.entries;
  check(Array.isArray(entries) && entries.length <= 10000);
  return {entries,origin,endpoint,flow,role,markers};
}

function marked(text,markers) {
  const match = s => /SYNTHETIC_(?:EDITOR|REJECTED|DENIED|SESSION_\d+)_|(?:FIXTURE|MOCK)_[0-9a-f]{36}/i.test(s) ||
    markers.some(marker=>s.includes(marker));
  if (match(text)) return true;
  if (!text.includes('%')) return false;
  // Decode each URL-encoded run separately. A stray percent elsewhere in a
  // Studio response must not hide a UTF-8 marker in the same entry.
  for (let i=0;i<text.length;i+=65536) {
    const chunk = text.slice(i,i+65536+3072);
    if (match(chunk.replace(/(?:%[a-f\d]{2})+/gi,encoded=>{
      try { return decodeURIComponent(encoded); } catch { return encoded; }
    }))) return true;
  }
  return false;
}
function headerMap(headers) {
  check(Array.isArray(headers));
  const result = Object.create(null);
  for (const h of headers) {
    check(typeof h.name === 'string' && typeof h.value === 'string');
    (result[h.name.trim().toLowerCase()] ??= []).push(h.value.trim());
  }
  return result;
}
function bodyText(content) {
  if (typeof content?.text !== 'string' || !content.text) return null;
  if (content.encoding === undefined) return content.text;
  if (content.encoding !== 'base64') return null;
  const bytes = Buffer.from(content.text,'base64');
  if (bytes.toString('base64') !== content.text) return null;
  try { return utf8(bytes); } catch { return null; }
}
function projection(text,content,flow,role) {
  if (!text || Buffer.byteLength(text) > maxBody || (content.size >= 0 && content.size !== Buffer.byteLength(text))) return false;
  // JSON.parse discards shadowed members. Reject duplicate keys even when the
  // final value alone would pass the extension's schema.
  let quoted = false, keys = 0;
  for (let i=0;i<text.length;i++) {
    if (quoted && text[i] === '\\') i++;
    else if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text[i] === ':') keys++;
  }
  try {
    const parsed = JSON.parse(text,(_,value)=>{
      if (value && typeof value === 'object' && !Array.isArray(value)) keys -= Object.keys(value).length;
      return value;
    });
    return keys === 0 && model.parse(parsed,flow)?.role === role;
  } catch { return false; }
}
function validResponse(res,headers) {
  const one = key=>headers[key]?.length === 1 ? headers[key][0] : '';
  const json = /^application\/json(?:;|$)/i;
  return res.status === 200 && json.test(one('content-type')) &&
    (!res.content?.mimeType || json.test(res.content.mimeType)) &&
    headers['cache-control']?.some(value=>value.split(',').some(token=>/^no-store$/i.test(token.trim()))) &&
    one('x-floky-projection') === '1' && (!headers['content-length'] ||
      (/^\d+$/.test(one('content-length')) && Number(one('content-length')) <= maxBody));
}
function audit({entries,origin,endpoint,flow,role,markers}) {
  const target = origin+endpoint+'/'+flow;
  const report = {
    entries:entries.length, exact:0, verified:0, wrongTarget:0, unrelatedSameOrigin:0, external:0, otherScheme:0,
    badRequest:0, redirected:0, badResponse:0, badProjection:0, unsanitized:0,
    missingBodies:{target:0,sameOrigin:0,external:0},
    markerHits:{targetRequest:0,targetResponse:0,sameOriginRequest:0,sameOriginResponse:0,externalRequest:0,externalResponse:0}
  };
  for (const {request:req,response:res} of entries) {
    check(typeof req?.url === 'string' && typeof req.method === 'string' && Number.isInteger(res?.status));
    const url = new URL(req.url);
    if (!['https:','http:','ws:','wss:'].includes(url.protocol)) { report.otherScheme++; continue; }
    const same = url.origin === origin;
    const exact = req.url === target;
    const sent = headerMap(req.headers), received = headerMap(res.headers);
    const pathname = url.pathname.replace(/%([a-f\d]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
    const related = received['x-floky-projection'] || pathname === endpoint || pathname.startsWith(endpoint+'/') ||
      /^\/api\/[^/]+\/[^/]+\/security(?:\/|$)/i.test(pathname);
    if (exact) report.exact++;
    if (!exact && related) report.wrongTarget++;
    if (!same) report.external++;
    if (same && !related) report.unrelatedSameOrigin++;
    const group = !same ? 'external' : related ? 'target' : 'sameOrigin';
    if (sent.authorization || sent['proxy-authorization'] || sent.cookie || received['set-cookie'] ||
        req.cookies?.length || res.cookies?.length || url.username || url.password) report.unsanitized++;
    const body = bodyText(res.content);
    if (body === null) report.missingBodies[group]++;
    if (marked(JSON.stringify(req),markers)) report.markerHits[group+'Request']++;
    if (marked(JSON.stringify([res.headers,res.redirectURL,body]),markers)) report.markerHits[group+'Response']++;
    const destinations = [...(received.location || []),res.redirectURL].filter(Boolean);
    if (!exact) {
      if (destinations.some(value=>new URL(value,req.url).href === target)) report.redirected++;
      continue;
    }
    const requestOK = req.method === 'GET' && req.bodySize === 0 && !Object.hasOwn(req,'postData') &&
      Array.isArray(req.queryString) && !req.queryString.length && !sent.referer && !sent.referrer &&
      !sent['transfer-encoding'] && (!sent['content-length'] || sent['content-length'].join(',') === '0');
    const redirect = (res.status >= 300 && res.status < 400) || destinations.length > 0;
    const responseOK = validResponse(res,received);
    const valid = projection(body,res.content,flow,role);
    if (!requestOK) report.badRequest++;
    if (redirect) report.redirected++;
    if (!responseOK) report.badResponse++;
    if (body !== null && !valid) report.badProjection++;
    if (requestOK && !redirect && responseOK && valid) report.verified++;
  }
  const review = !report.verified || report.verified !== report.exact || report.wrongTarget || report.external ||
    report.redirected || report.unsanitized || report.markerHits.targetRequest || report.markerHits.targetResponse ||
    report.markerHits.sameOriginRequest;
  return {outcome:review ? 'review' : 'observed',...report,limits};
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') console.log(usage);
  else try {
    const report = audit(input(args));
    console.log(JSON.stringify(report));
    process.exitCode = report.outcome === 'observed' ? 0 : 1;
  } catch {
    // Parser and file errors can embed the original path or excerpts of untrusted data.
    console.log(JSON.stringify({outcome:'invalid-input',limits}));
    process.exitCode = 2;
  }
}
