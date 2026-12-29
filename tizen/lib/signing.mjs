// Tizen widget signing (W3C XML Digital Signatures for Widgets, as Tizen Studio writes them):
// author-signature.xml over the app's files, then signature1.xml over those plus the author
// signature. Both use RSA-SHA512 with SHA-512 digests.
//
// Certificates (all under tizen/.signing/, gitignored, owner-only):
// - Author: a key made on this machine, certified by the public Tizen Developers CA. It is the app's
//   identity: the TV only accepts an update signed by the same author key, so keep a backup.
// - Distributor: Tizen's public SDK distributor certificate (the "legacy" sdk-public chain, which
//   this TV's developer mode accepts; it's the chain TizenBrew installed with). Public test material
//   from Tizen's certificate generator, downloaded and checked against a pinned SHA-256.
import { createHash, createPrivateKey, randomBytes, sign, verify, X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CERT_ZIP = 'https://download.tizen.org/sdk/tizenstudio/official/binary/certificate-generator_0.1.4_ubuntu-64.zip';
const CERT_ZIP_SHA256 = '446aa52f249205f4ad573173b02c9c38aa5de0316028b77dd189e44fd5f75964';
const IN_ZIP = 'data/tools/certificate-generator/certificates/';
// Passwords published with the Tizen SDK's test certificates (not secrets).
const DEV_CA_PASS = 'tizencertificatefordevelopercaroqkfwk';
const DIST_P12_PASS = 'tizenpkcs12passfordsigner';

const openssl = (args, input) => execFileSync('openssl', args, { input, stdio: ['pipe', 'pipe', 'pipe'] });

export async function signingMaterial(dir, authorName) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const sdk = join(dir, 'sdk');
  if (!existsSync(join(sdk, 'developer-ca.pem'))) {
    mkdirSync(sdk, { recursive: true });
    const res = await fetch(CERT_ZIP);
    if (!res.ok) throw new Error('Couldn’t download the Tizen certificate generator: HTTP ' + res.status);
    const bytes = Buffer.from(await res.arrayBuffer());
    const sum = createHash('sha256').update(bytes).digest('hex');
    if (sum !== CERT_ZIP_SHA256) throw new Error('Tizen certificate generator checksum mismatch: ' + sum);
    const zipFile = join(sdk, 'certificate-generator.zip');
    writeFileSync(zipFile, bytes);
    const take = (inner) => execFileSync('unzip', ['-p', zipFile, IN_ZIP + inner]);
    writeFileSync(join(sdk, 'developer-ca.pem'), pem(take('developer/tizen-developer-ca.cer')));
    // Stored decrypted (it's public test material) for `openssl x509 -CAkey`.
    const caKey = createPrivateKey({ key: take('developer/tizen-developer-ca-privatekey.pem'), passphrase: DEV_CA_PASS });
    writeFileSync(join(sdk, 'developer-ca-key.pem'), caKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    const p12 = join(sdk, 'distributor.p12');
    writeFileSync(p12, take('distributor/sdk-public/tizen-distributor-signer.p12'));
    const bundle = openssl(['pkcs12', '-in', p12, '-nodes', '-legacy', '-passin', 'pass:' + DIST_P12_PASS]).toString();
    writeFileSync(join(sdk, 'distributor-key.pem'), bundle.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----\n/)[0], { mode: 0o600 });
    writeFileSync(join(sdk, 'distributor-chain.pem'), certsIn(bundle).join(''));
  }

  const authorKey = join(dir, 'author-key.pem'), authorCert = join(dir, 'author-cert.pem');
  if (!existsSync(authorKey)) {
    openssl(['genrsa', '-out', authorKey, '2048']);
    chmodSync(authorKey, 0o600);
  }
  if (!existsSync(authorCert)) {
    const csr = join(dir, 'author.csr');
    openssl(['req', '-new', '-key', authorKey, '-subj', '/CN=' + authorName, '-out', csr]);
    const ext = join(dir, 'author-ext.cnf');
    writeFileSync(ext, 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=codeSigning\n');
    const caEnd = new X509Certificate(readFileSync(join(sdk, 'developer-ca.pem'))).validTo;
    const days = Math.max(1, Math.floor((Date.parse(caEnd) - Date.now()) / 864e5));
    writeFileSync(authorCert, openssl(['x509', '-req', '-CA', join(sdk, 'developer-ca.pem'), '-CAkey', join(sdk, 'developer-ca-key.pem'),
      '-set_serial', '0x' + randomBytes(15).toString('hex'), '-days', String(days),
      '-sha256', '-extfile', ext, '-in', csr]));
  }

  const distChain = certsIn(readFileSync(join(sdk, 'distributor-chain.pem'), 'utf8'));
  // Signer first, then its CA (pkcs12 output order varies).
  distChain.sort((a, b) => (new X509Certificate(a).ca ? 1 : 0) - (new X509Certificate(b).ca ? 1 : 0));
  return {
    author: { key: createPrivateKey(readFileSync(authorKey)), chain: [readFileSync(authorCert, 'utf8'), readFileSync(join(sdk, 'developer-ca.pem'), 'utf8')] },
    distributor: { key: createPrivateKey(readFileSync(join(sdk, 'distributor-key.pem'))), chain: distChain },
    authorExpires: new X509Certificate(readFileSync(authorCert)).validTo,
  };
}

function pem(bytes) {
  const text = bytes.toString('latin1');
  if (text.includes('-----BEGIN CERTIFICATE-----')) return certsIn(text).join('');
  return new X509Certificate(bytes).toString();
}
function certsIn(text) {
  return text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----\n?/g).map((c) => c.trim() + '\n');
}
const der64 = (certPem) => certPem.replace(/-----[^-]+-----|\s/g, '');

const DS = 'http://www.w3.org/2000/09/xmldsig#';
const ROLE = { AuthorSignature: 'role-author', DistributorSignature: 'role-distributor' };
// Digests Tizen Studio's fixed <Object> blocks always have; checked so a format slip fails here
// instead of on the TV.
const KNOWN_PROP_DIGEST = {
  AuthorSignature: 'aXbSAVgmAz0GsBUeZ1UmNDRrxkWhDUVGb45dZcNRq429wX3X+x6kaXT3NdNDTSNVTU+ypkysPMGvQY10fG1EWQ==',
  DistributorSignature: '/r5npk2VVA46QFJnejgONBEh4BWtjrtu9x/IFeLksjWyGmB/cMWKSJWQl7aU3YRQRZ3AesG8gF7qGyvKX9Snig==',
};

function propObject(id) {
  const prop = (name, el, uri) => `<SignatureProperty Id="${name}" Target="#${id}"><dsp:${el}${uri ? ` URI="${uri}"` : ''}></dsp:${el}></SignatureProperty>`;
  return '<Object Id="prop"><SignatureProperties xmlns:dsp="http://www.w3.org/2009/xmldsig-properties">'
    + prop('profile', 'Profile', 'http://www.w3.org/ns/widgets-digsig#profile')
    + prop('role', 'Role', 'http://www.w3.org/ns/widgets-digsig#' + ROLE[id])
    + prop('identifier', 'Identifier')
    + '</SignatureProperties></Object>';
}

const sha512 = (data) => createHash('sha512').update(data).digest('base64');
const uriOf = (path) => path.split('/').map(encodeURIComponent).join('/');

// files: [{ path, data }]. Returns the signature file's XML.
export function signatureXml(id, files, { key, chain }) {
  const object = propObject(id);
  // Inclusive C14N 1.1 of the <Object> as a document subset: it gains the in-scope default namespace.
  const propDigest = sha512(object.replace('<Object Id="prop">', `<Object xmlns="${DS}" Id="prop">`));
  if (propDigest !== KNOWN_PROP_DIGEST[id]) throw new Error('Signature properties block is not in Tizen’s format');
  const refs = files.map((f) => `<Reference URI="${uriOf(f.path)}">\n<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod>\n<DigestValue>${wrap(sha512(f.data))}</DigestValue>\n</Reference>\n`).join('')
    + '<Reference URI="#prop">\n<Transforms>\n<Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></Transform>\n</Transforms>\n'
    + `<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod>\n<DigestValue>${wrap(propDigest)}</DigestValue>\n</Reference>\n`;
  const inner = '\n<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></CanonicalizationMethod>\n'
    + '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha512"></SignatureMethod>\n' + refs;
  // Exclusive C14N of <SignedInfo>: the same text with the default namespace it visibly uses.
  const canonical = `<SignedInfo xmlns="${DS}">${inner}</SignedInfo>`;
  const value = sign('sha512', Buffer.from(canonical, 'utf8'), key).toString('base64');
  return `<Signature xmlns="${DS}" Id="${id}">\n<SignedInfo>${inner}</SignedInfo>\n<SignatureValue>\n${wrap(value)}\n</SignatureValue>\n`
    + '<KeyInfo>\n<X509Data>\n' + chain.map((c) => `<X509Certificate>\n${wrap(der64(c))}\n</X509Certificate>\n`).join('') + '</X509Data>\n</KeyInfo>\n'
    + object + '\n</Signature>';
}
const wrap = (b64) => b64.replace(/(.{76})/g, '$1\n').trim();

// Re-checks a signature file the way the TV does: content digests and the RSA signature over the
// canonical SignedInfo, using the certificate embedded in it.
export function verifySignature(xml, files) {
  const inner = xml.match(/<SignedInfo>([\s\S]*?)<\/SignedInfo>/)[1];
  const canonical = `<SignedInfo xmlns="${DS}">${inner}</SignedInfo>`;
  const value = Buffer.from(xml.match(/<SignatureValue>([\s\S]*?)<\/SignatureValue>/)[1].replace(/\s/g, ''), 'base64');
  const cert = new X509Certificate(Buffer.from(xml.match(/<X509Certificate>([\s\S]*?)<\/X509Certificate>/)[1].replace(/\s/g, ''), 'base64'));
  if (!verify('sha512', Buffer.from(canonical, 'utf8'), cert.publicKey, value)) throw new Error('signature does not verify');
  const byUri = new Map(files.map((f) => [uriOf(f.path), f.data]));
  const refs = [...inner.matchAll(/<Reference URI="([^"]+)">[\s\S]*?<DigestValue>([^<]+)<\/DigestValue>/g)];
  for (const [, uri, digest] of refs) {
    if (uri === '#prop') continue;
    if (!byUri.has(uri) || sha512(byUri.get(uri)) !== digest.replace(/\s/g, '')) throw new Error('digest mismatch: ' + uri);
  }
  if (refs.length - 1 !== files.length) throw new Error('signature does not cover every file');
}
