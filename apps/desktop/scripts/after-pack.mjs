import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

export default async function afterPack(context) {
  const localesDir = join(context.appOutDir, "locales");
  if (existsSync(localesDir)) {
    for (const file of readdirSync(localesDir)) {
      if (file !== "en-US.pak") {
        rmSync(join(localesDir, file), { force: true });
      }
    }
  }
}
