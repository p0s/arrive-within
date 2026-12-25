import { spawnSync } from "node:child_process";

export const entitlementPath = "Apps/ArriveWithin/ArriveWithin.entitlements";
export const gatePath = "Apps/ArriveWithin/Sources/RegionAgeGate.swift";

// Keep the app's one public entitlement separate from private signing settings.
export function hasOnlyAgeRange(project, config, plist) {
  const bindings = project.split("\n").filter(line => line.includes("CODE_SIGN_ENTITLEMENTS"));
  const target = project.split(/^targets:\n/m)[1]?.match(/^  ArriveWithin:\n((?:    .*\n|\n)*)/m)?.[1];
  if (bindings.length !== 1 || bindings[0].trim() !== "CODE_SIGN_ENTITLEMENTS: " + entitlementPath
      || !target?.includes("    settings:\n      base:\n" + bindings[0] + "\n")
      || !target.includes("    type: application\n")) return false;
  if (/\.entitlements\.local|DEVELOPMENT_TEAM|(?:^|\s)entitlements:/m.test(project)
      || /\.entitlements\.local/.test(config)) return false;
  for (const key of ["DEVELOPMENT_TEAM", "CODE_SIGN_ENTITLEMENTS", "ARRIVE_WITHIN_CODE_SIGN_ENTITLEMENTS"]) {
    const definitions = config.split("\n").filter(line => line.trimStart().startsWith(key));
    const expected = key === "CODE_SIGN_ENTITLEMENTS" ? [] : [key + " ="];
    if (definitions.length !== expected.length || definitions.some(line => line.trim() !== expected[0])) return false;
  }
  const parsed = spawnSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "--", "-"],
    { input: plist, encoding: "utf8" });
  if (parsed.status !== 0) return false;
  const values = JSON.parse(parsed.stdout);
  return values?.["com.apple.developer.declared-age-range"] === true
    && Object.keys(values).length === 1 && plist.match(/<key>/g)?.length === 1;
}

export function ageStoreKitOnly(source) {
  const reads = source.match(/\b(?:Product|Transaction|StoreKit|AppStore|AppTransaction)\s*\.\s*\w+/g) ?? [];
  return reads.length === 2 && reads.includes("AppTransaction.shared") && reads.includes("AppStore.ageRatingCode")
    && !/\.\s*purchase\s*\(/.test(source);
}
