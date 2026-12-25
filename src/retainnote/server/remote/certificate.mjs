import { randomBytes, generateKeyPair } from 'node:crypto';
import { promisify } from 'node:util';
import { isIP } from 'node:net';

export async function localCertificate(hosts, commonName, days) {
	// Node generates the key asynchronously. The certificate is stable for the
	// notebook so invitees can verify the SHA-256 fingerprint out of band.
	const { default: forge } = await import('node-forge');
	const { privateKey: key, publicKey } = await promisify(generateKeyPair)('rsa', {
		modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	});
	const cert = forge.pki.createCertificate();
	cert.publicKey = forge.pki.publicKeyFromPem(publicKey);
	cert.serialNumber = '01' + randomBytes(16).toString('hex');
	cert.validity.notBefore = new Date(Date.now() - 60000);
	cert.validity.notAfter = new Date(Date.now() + days * 86400000);
	const attrs = [{ name: 'commonName', value: commonName }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{ name: 'basicConstraints', cA: false },
		{ name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
		{ name: 'extKeyUsage', serverAuth: true },
		{ name: 'subjectAltName', altNames: hosts.map(host => isIP(host) ? { type: 7, ip: host } : { type: 2, value: host }) },
	]);
	cert.sign(forge.pki.privateKeyFromPem(key), forge.md.sha256.create());
	return { key, cert: forge.pki.certificateToPem(cert) };
}
