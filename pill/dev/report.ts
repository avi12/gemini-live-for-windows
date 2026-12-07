// What the dev tools say about themselves, on stderr so it stays out of a protocol on stdout
export function report(message: string) {
  process.stderr.write(`dev: ${message}\n`);
}
