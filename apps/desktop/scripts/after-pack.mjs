import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

function stripUnusedLproj(resourcesDir) {
  if (!existsSync(resourcesDir)) return;
  for (const entry of readdirSync(resourcesDir)) {
    if (
      entry.endsWith(".lproj") &&
      entry !== "en.lproj" &&
      entry !== "en_US.lproj" &&
      entry !== "Base.lproj"
    ) {
      rmSync(join(resourcesDir, entry), { recursive: true, force: true });
    }
  }
}

export default async function afterPack(context) {
  const localesDir = join(context.appOutDir, "locales");
  if (existsSync(localesDir)) {
    for (const file of readdirSync(localesDir)) {
      if (file !== "en-US.pak") {
        rmSync(join(localesDir, file), { force: true });
      }
    }
  }

  if (context.electronPlatformName === "darwin") {
    const appName = `${context.packager.appInfo.productFilename}.app`;
    const contents = join(context.appOutDir, appName, "Contents");
    stripUnusedLproj(join(contents, "Resources"));
    stripUnusedLproj(
      join(contents, "Frameworks/Electron Framework.framework/Versions/A/Resources"),
    );
  }
}
