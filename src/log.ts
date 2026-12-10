// MCP over stdio uses stdout for protocol messages only. Send every console.log/info/debug to stderr.
function fmt(x: unknown): string {
  if (typeof x === "string") return x;
  if (x instanceof Error) return x.stack ?? x.message;
  try { return JSON.stringify(x); } catch { return String(x); }
}
const toStderr = (...args: unknown[]) => { process.stderr.write(args.map(fmt).join(" ") + "\n"); };
console.log = toStderr;
console.info = toStderr;
console.debug = toStderr;
export {};
