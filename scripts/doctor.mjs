// Usage: npm run doctor            (quick)
//        npm run doctor -- --deep  (also loads the voice model)
import { existsSync } from "node:fs";
if (!existsSync(new URL("../dist/doctor.js", import.meta.url))) {
  console.error("FIX  Project is not built yet. Run: npm install   (it builds automatically)");
  process.exit(1);
}
const { runDoctor } = await import("../dist/doctor.js");
const r = await runDoctor(process.argv.includes("--deep"));
console.log(r.lines.join("\n"));
process.exit(r.ok ? 0 : 1);
