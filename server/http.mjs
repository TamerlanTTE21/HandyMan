/** An expected "no" with a message that is safe to show to the visitor. */
export class Refusal extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/**
 * Reads the whole request body, keeping at most `limit` bytes.
 * A somewhat larger upload is read to its end and thrown away, because a browser only shows our answer
 * once it has finished sending. Anything far larger is cut off.
 */
export function readBody(req, limit) {
  const cutOffAt = limit * 6;
  const tooBig = (cutOff) => Object.assign(new Refusal(413, 'That is too large to send. Please use a photo under 8 MB.', { errors: { photo: 'Please use a photo under 8 MB.' } }), { cutOff });
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > cutOffAt) return reject(tooBig(true));
    let chunks = [], size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      else chunks = [];
      if (size > cutOffAt) reject(tooBig(true));
    });
    req.on('end', () => (size > limit ? reject(tooBig(false)) : resolve(Buffer.concat(chunks))));
    req.on('error', () => reject(new Refusal(400, 'The connection was interrupted. Please try again.')));
  });
}

/** Parses a form sent as multipart or urlencoded into FormData, using Node's own parser. */
export async function readForm(req, limit) {
  const type = req.headers['content-type'] ?? '';
  if (!/^(multipart\/form-data|application\/x-www-form-urlencoded)\b/i.test(type)) throw new Refusal(415, 'This form was sent in the wrong format.');
  const body = await readBody(req, limit);
  try {
    return await new Response(body, { headers: { 'content-type': type } }).formData();
  } catch {
    throw new Refusal(400, 'The form could not be read. Please try again.');
  }
}

export function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-length': Buffer.byteLength(body), ...headers });
  res.end(res.req.method === 'HEAD' ? undefined : body);
}

export const sendJson = (res, status, data) =>
  send(res, status, JSON.stringify(data), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });

export const redirect = (res, to, headers = {}) => send(res, 303, '', { location: to, 'cache-control': 'no-store', ...headers });

/** Forms may only be posted from our own pages. */
export function checkOrigin(req) {
  const origin = req.headers.origin;
  if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) throw new Refusal(403, 'This form can only be sent from our own website.');
  if (origin) {
    let host = null;
    try { host = new URL(origin).host; } catch {}
    if (host !== req.headers.host) throw new Refusal(403, 'This form can only be sent from our own website.');
  }
}
