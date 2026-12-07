// A problem the pill carries on from, said on stderr for the host's log
export function reportProblem(message: string) {
  process.stderr.write(`pill: ${message}\n`);
}
