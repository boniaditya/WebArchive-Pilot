import { decodeBplist } from './bplist_decoder.js';
import { buildStoredZip } from './zarc.js';

const encoder = new TextEncoder();
const WARC_FILENAME = 'data.warc';
const WACZ_VERSION = '1.2.0';

export async function createWarcExport(archives, { title = 'WebArchive Pilot export' } = {}) {
  const collection = await buildWarcCollection(archives, title);
  return collection.warcBytes;
}

export async function createWaczExport(archives, { title = 'WebArchive Pilot collection' } = {}) {
  const collection = await buildWarcCollection(archives, title);
  const created = new Date().toISOString();
  const indexBytes = encoder.encode(collection.cdxLines.sort().join('\n') + '\n');
  const pagesBytes = encoder.encode([
    JSON.stringify({ format: 'json-pages-1.0', id: 'pages', title: 'All Pages', hasText: true }),
    ...collection.pages.map((page) => JSON.stringify(page)),
  ].join('\n') + '\n');
  const resources = [
    await packageResource('data.warc', `archive/${WARC_FILENAME}`, collection.warcBytes, 'application/warc'),
    await packageResource('index.cdxj', 'indexes/index.cdxj', indexBytes, 'text/x-cdxj'),
    await packageResource('pages.jsonl', 'pages/pages.jsonl', pagesBytes, 'application/x-ndjson'),
  ];
  const firstPage = collection.pages[0];
  const dataPackage = {
    profile: 'wacz',
    title,
    description: `Web archive collection exported by WebArchive Pilot from ${collection.pages.length} saved webpage${collection.pages.length === 1 ? '' : 's'}.`,
    created,
    modified: created,
    software: 'WebArchive Pilot 40.0.1',
    resources: resources.map(({ data: _data, ...resource }) => resource),
    ...(firstPage ? { home: { url: firstPage.url, ts: firstPage.ts } } : {}),
  };
  const dataPackageBytes = encoder.encode(JSON.stringify(dataPackage, null, 2));
  const digestBytes = encoder.encode(JSON.stringify({
    path: 'datapackage.json',
    hash: `sha256:${await sha256Hex(dataPackageBytes)}`,
  }, null, 2));
  return buildStoredZip([
    ...resources.map((resource) => ({ path: resource.path, data: resource.data, modifiedAt: created })),
    { path: 'datapackage.json', data: dataPackageBytes, modifiedAt: created },
    { path: 'datapackage-digest.json', data: digestBytes, modifiedAt: created },
  ]);
}

async function buildWarcCollection(archives, title) {
  if (!Array.isArray(archives) || archives.length === 0) throw new Error('At least one saved webpage is required.');
  const created = new Date().toISOString();
  const chunks = [];
  const cdxLines = [];
  const pages = [];
  let offset = 0;

  const warcInfo = await makeWarcRecord({
    type: 'warcinfo',
    date: created,
    contentType: 'application/warc-fields',
    block: encoder.encode([
      'software: WebArchive Pilot 40.0.1',
      'format: WARC File Format 1.1',
      'conformsTo: https://iipc.github.io/warc-specifications/specifications/warc-format/warc-1.1/',
      `description: ${cleanHeaderValue(title)}`,
      '',
    ].join('\r\n')),
    filename: WARC_FILENAME,
  });
  chunks.push(warcInfo.bytes);
  offset += warcInfo.bytes.byteLength;

  for (let archiveIndex = 0; archiveIndex < archives.length; archiveIndex += 1) {
    const archive = archives[archiveIndex];
    const plist = decodeArchive(archive.bytes);
    const main = plist.WebMainResource;
    const resources = [main, ...(Array.isArray(plist.WebSubresources) ? plist.WebSubresources : [])]
      .filter((resource) => resource?.WebResourceData instanceof Uint8Array);
    if (!main || !(main.WebResourceData instanceof Uint8Array)) throw new Error('A saved webpage is missing its main resource.');
    const capturedAt = validIsoDate(archive.savedAt) || created;
    const pageUrl = main.WebResourceURL || archive.pageUrl || `urn:uuid:${crypto.randomUUID()}`;
    const pageTitle = archive.pageTitle || extractHtmlTitle(main) || archive.filename || `Saved webpage ${archiveIndex + 1}`;
    let pageSize = 0;

    for (const resource of resources) {
      const data = resource.WebResourceData;
      const targetUrl = resource.WebResourceURL || (resource === main ? pageUrl : `urn:uuid:${crypto.randomUUID()}`);
      const mime = resource.WebResourceMIMEType || 'application/octet-stream';
      const httpResource = /^https?:/i.test(targetUrl);
      const block = httpResource ? createHttpResponseBlock(data, mime, resource.WebResourceTextEncodingName) : data;
      const record = await makeWarcRecord({
        type: httpResource ? 'response' : 'resource',
        targetUrl,
        date: capturedAt,
        contentType: httpResource ? 'application/http; msgtype=response' : mime,
        block,
        payload: data,
      });
      chunks.push(record.bytes);
      pageSize += data.byteLength;
      if (httpResource) {
        cdxLines.push(createCdxLine({
          url: targetUrl,
          date: capturedAt,
          mime,
          digest: record.payloadDigest,
          offset,
          length: record.bytes.byteLength,
        }));
      }
      offset += record.bytes.byteLength;
    }

    pages.push({
      id: archive.id || crypto.randomUUID(),
      url: pageUrl,
      ts: capturedAt,
      title: pageTitle,
      text: extractPageText(main),
      size: pageSize,
    });
  }

  return { warcBytes: joinBytes(chunks), cdxLines, pages };
}

function decodeArchive(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  try {
    return decodeBplist(bytes);
  } catch (error) {
    throw new Error(`Not a valid .webarchive file: ${error.message}`);
  }
}

function createHttpResponseBlock(data, mime, charset = '') {
  const contentType = charset && /^text\//i.test(mime) ? `${mime}; charset=${cleanHeaderValue(charset)}` : mime;
  return joinBytes([
    encoder.encode([
      'HTTP/1.1 200 OK',
      `Content-Type: ${cleanHeaderValue(contentType)}`,
      `Content-Length: ${data.byteLength}`,
      'X-WebArchive-Pilot-Source: saved-webarchive',
      '',
      '',
    ].join('\r\n')),
    data,
  ]);
}

async function makeWarcRecord({ type, targetUrl = '', date, contentType, block, payload = block, filename = '' }) {
  const recordId = `<urn:uuid:${crypto.randomUUID()}>`;
  const blockDigest = `sha256:${await sha256Base32(block)}`;
  const payloadDigest = `sha256:${await sha256Base32(payload)}`;
  const headers = [
    'WARC/1.1',
    `WARC-Type: ${type}`,
    `WARC-Date: ${validIsoDate(date) || new Date().toISOString()}`,
    `WARC-Record-ID: ${recordId}`,
    ...(targetUrl ? [`WARC-Target-URI: ${cleanHeaderValue(targetUrl)}`] : []),
    ...(filename ? [`WARC-Filename: ${cleanHeaderValue(filename)}`] : []),
    `WARC-Block-Digest: ${blockDigest}`,
    ...(type === 'response' || type === 'resource' ? [`WARC-Payload-Digest: ${payloadDigest}`] : []),
    `Content-Type: ${contentType}`,
    `Content-Length: ${block.byteLength}`,
    '',
    '',
  ];
  return {
    bytes: joinBytes([encoder.encode(headers.join('\r\n')), block, encoder.encode('\r\n\r\n')]),
    payloadDigest,
    recordId,
  };
}

function createCdxLine({ url, date, mime, digest, offset, length }) {
  const timestamp = date.replace(/[-:TZ.]/g, '').slice(0, 14).padEnd(14, '0');
  const fields = {
    url,
    mime,
    status: '200',
    digest,
    length: String(length),
    offset: String(offset),
    filename: WARC_FILENAME,
  };
  return `${toSurt(url)} ${timestamp} ${JSON.stringify(fields)}`;
}

function toSurt(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').split('.').reverse().join(',');
    const port = parsed.port ? `:${parsed.port}` : '';
    return `${host}${port})${parsed.pathname || '/'}${parsed.search}`;
  } catch (_) {
    return url;
  }
}

function extractHtmlTitle(resource) {
  const html = decodeTextResource(resource);
  return decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
}

function extractPageText(resource) {
  const html = decodeTextResource(resource)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(html).replace(/\s+/g, ' ').trim();
}

function decodeTextResource(resource) {
  try { return new TextDecoder(resource.WebResourceTextEncodingName || 'UTF-8').decode(resource.WebResourceData); }
  catch (_) { return new TextDecoder('UTF-8').decode(resource.WebResourceData); }
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)));
}

async function packageResource(name, path, data, mime) {
  return { name, path, hash: `sha256:${await sha256Hex(data)}`, bytes: data.byteLength, mime, data };
}

async function sha256Bytes(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function sha256Hex(value) {
  return [...await sha256Bytes(value)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Base32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = await sha256Bytes(value);
  let bits = 0;
  let bitCount = 0;
  let output = '';
  for (const byte of bytes) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5) {
      output += alphabet[(bits >>> (bitCount - 5)) & 31];
      bitCount -= 5;
    }
  }
  if (bitCount > 0) output += alphabet[(bits << (5 - bitCount)) & 31];
  return output;
}

function validIsoDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function cleanHeaderValue(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

function joinBytes(chunks) {
  const normalized = chunks.map((chunk) => chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
  const output = new Uint8Array(normalized.reduce((total, chunk) => total + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of normalized) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export const PRESERVATION_FORMAT_VERSION = WACZ_VERSION;
