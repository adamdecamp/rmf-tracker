// Builds a throwaway CAC/PIV-style PKI with OpenSSL for tests and local trials.
// Usage: node tests/pki/make-test-pki.mjs <outDir>
// Produces: root.pem, ca.pem (intermediate), bundle.pem, bundle.p7b, ca.crl (DER, revokes "roe"),
// server.pem/server.key (localhost), and user certs jane.* (valid, PIV-style UPN) and roe.* (revoked).
// Everything is fictional test material; never trust it outside local testing.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function makeTestPki(out) {
  fs.mkdirSync(out, { recursive: true });
  const ossl = (...a) => execFileSync("openssl", a, { cwd: out, stdio: ["ignore", "pipe", "pipe"] });
  const w = (f, s) => fs.writeFileSync(path.join(out, f), s);
  w("index.txt", ""); w("crlnumber", "1000\n"); w("serial", "1000\n");
  w("ca.cnf", `
[ ca ]
default_ca = CA
[ CA ]
dir = .
database = index.txt
serial = serial
crlnumber = crlnumber
new_certs_dir = .
certificate = ca.pem
private_key = ca.key
default_md = sha256
default_days = 365
default_crl_days = 30
policy = any
unique_subject = no
copy_extensions = none
[ any ]
commonName = supplied
organizationalUnitName = optional
organizationName = optional
countryName = optional
[ root_ext ]
basicConstraints = critical, CA:true
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
[ int_ext ]
basicConstraints = critical, CA:true, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
crlDistributionPoints = URI:http://crl.test.invalid/TESTIDCA70.crl
[ user_ext ]
basicConstraints = CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = clientAuth, 1.3.6.1.4.1.311.20.2.2
subjectAltName = @user_san
crlDistributionPoints = URI:http://crl.test.invalid/TESTIDCA70.crl
[ user_san ]
otherName.0 = 1.3.6.1.4.1.311.20.2.3;UTF8:1234567890@mil
email.0 = jane.doe@example.test
[ roe_ext ]
basicConstraints = CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = clientAuth
[ email_only_ext ]
basicConstraints = CA:false
keyUsage = critical, digitalSignature, nonRepudiation
extendedKeyUsage = emailProtection
[ server_ext ]
basicConstraints = CA:false
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:localhost, IP:127.0.0.1
`);
  const key = (n) => ossl("genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256", "-out", `${n}.key`);
  key("root"); key("ca"); key("server"); key("jane"); key("roe"); key("email");
  ossl("req", "-x509", "-new", "-key", "root.key", "-subj", "/C=US/O=U.S. Government/OU=TEST/CN=TEST DoD Root CA 3", "-days", "3650", "-config", "ca.cnf", "-extensions", "root_ext", "-out", "root.pem");
  ossl("req", "-new", "-key", "ca.key", "-subj", "/C=US/O=U.S. Government/OU=TEST/OU=PKI/CN=TEST DOD ID CA-70", "-out", "ca.csr");
  ossl("x509", "-req", "-in", "ca.csr", "-CA", "root.pem", "-CAkey", "root.key", "-CAcreateserial", "-days", "1825", "-extfile", "ca.cnf", "-extensions", "int_ext", "-out", "ca.pem");
  const issue = (n, subj, ext, signer = "ca") => {
    ossl("req", "-new", "-key", `${n}.key`, "-subj", subj, "-out", `${n}.csr`);
    if (signer === "ca") ossl("ca", "-batch", "-config", "ca.cnf", "-extensions", ext, "-in", `${n}.csr`, "-out", `${n}.pem`, "-notext");
    else ossl("x509", "-req", "-in", `${n}.csr`, "-CA", "root.pem", "-CAkey", "root.key", "-CAcreateserial", "-days", "825", "-extfile", "ca.cnf", "-extensions", ext, "-out", `${n}.pem`);
  };
  issue("jane", "/C=US/O=U.S. Government/OU=DoD/OU=PKI/OU=CONTRACTOR/CN=DOE.JANE.Q.1234567890", "user_ext");
  issue("roe", "/C=US/O=U.S. Government/OU=DoD/OU=PKI/OU=USA/CN=ROE.RICHARD.1098765432", "roe_ext");
  issue("email", "/C=US/O=U.S. Government/OU=DoD/OU=PKI/OU=USA/CN=DOE.JANE.Q.1234567890", "email_only_ext");
  issue("server", "/CN=localhost", "server_ext", "root");
  ossl("ca", "-config", "ca.cnf", "-revoke", "roe.pem", "-crl_reason", "keyCompromise");
  ossl("ca", "-config", "ca.cnf", "-gencrl", "-out", "ca.crl.pem");
  ossl("crl", "-in", "ca.crl.pem", "-outform", "DER", "-out", "ca.crl");
  fs.writeFileSync(path.join(out, "bundle.pem"), fs.readFileSync(path.join(out, "root.pem"), "utf8") + fs.readFileSync(path.join(out, "ca.pem"), "utf8"));
  ossl("crl2pkcs7", "-nocrl", "-certfile", "bundle.pem", "-outform", "DER", "-out", "bundle.p7b");
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const out = path.resolve(process.argv[2] ?? "test-pki");
  makeTestPki(out);
  console.log(`Test PKI written to ${out}`);
}
