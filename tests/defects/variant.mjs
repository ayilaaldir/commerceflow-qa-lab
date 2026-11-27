// Loaded only in a dedicated test-server child. Neither the application nor its build imports this module.
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";
import { casePath } from "../fixtures/paths.ts";
const server = realpathSync(
  fileURLToPath(new URL("../fixtures/server.ts", import.meta.url)),
);
if (
  !process.send ||
  process.env.CF_SUITE !== "seeded" ||
  realpathSync(process.argv[1]) !== server
)
  throw Error("Fault variants require the owned test-server process.");
casePath(process.argv[2]);
const changes = {
  cap: [
    "Math.min(eligible, raw, coupon.cap ?? raw)",
    "Math.min(eligible, raw)",
  ],
  replay: [
    "return { id: previous.orderId as string | null, replay: true }",
    "return { id: null, replay: true }",
  ],
  stock: [
    "deduct.run(line.quantity, line.productId, line.quantity)",
    "deduct.run(1, line.productId, line.quantity)",
  ],
};
const pair = changes[process.env.CF_LAB_VARIANT];
if (!pair) throw Error("Unknown seeded laboratory variant.");
const target = new URL("../../apps/api/src/commerce.ts", import.meta.url).href;
registerHooks({
  load(url, ctx, next) {
    const result = next(url, ctx);
    if (url !== target) return result;
    const source = Buffer.from(result.source).toString("utf8");
    if (source.split(pair[0]).length !== 2)
      throw Error("Expected exactly one application mutation site.");
    return { ...result, source: source.replace(pair[0], pair[1]) };
  },
});
