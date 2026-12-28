// Whether two addresses lead to the same server: same protocol, name and port.
export function sameServer(a, b) {
  try {
    const [x, y] = [new URL(a), new URL(b)];
    const port = (u) => u.port || { 'http:': '80', 'https:': '443', 'ldap:': '389', 'ldaps:': '636' }[u.protocol] || '';
    return x.protocol === y.protocol && x.hostname.toLowerCase() === y.hostname.toLowerCase() && port(x) === port(y);
  } catch {
    return a === b;
  }
}
