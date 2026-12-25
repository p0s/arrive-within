import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ageStoreKitOnly, entitlementPath, gatePath, hasOnlyAgeRange } from "./lib/age-range-contract.mjs";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const project = read("project.yml");
const config = read("Config/Base.xcconfig");
const plist = read(entitlementPath);

test("the public target signs only for Declared Age Range", () => {
  assert.ok(hasOnlyAgeRange(project, config, plist));
  assert.ok(!hasOnlyAgeRange(project.replace(entitlementPath, "Other.entitlements"), config, plist));
  assert.ok(!hasOnlyAgeRange(project.replace("type: application", "type: app-extension"), config, plist));
  assert.ok(!hasOnlyAgeRange(project + "\nCODE_SIGN_ENTITLEMENTS: other", config, plist));
  assert.ok(!hasOnlyAgeRange(project, config + "\nDEVELOPMENT_TEAM = example", plist));
  assert.ok(!hasOnlyAgeRange(project, config, plist.replace("<true/>", "<false/>")));
  assert.ok(!hasOnlyAgeRange(project, config, plist.replace("</dict>", "<key>aps-environment</key><string>development</string></dict>")));
});

test("the age gate reads app metadata and has no commerce operations", () => {
  const gate = read(gatePath);
  assert.ok(ageStoreKitOnly(gate));
  for (const extra of ["AppStore.sync()", "Product.products(for: ids)", "Transaction.updates", "item.purchase()"]) {
    assert.ok(!ageStoreKitOnly(gate + "\n" + extra));
  }
});
