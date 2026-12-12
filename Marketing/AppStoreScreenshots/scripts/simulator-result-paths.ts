import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resultInventories, sameInventory } from "./simulator-result-inventory";

// The installed pool uses the standard temporary volume, independent of the user's home.
export const APPROVED_SIMULATOR_RESULTS_ROOT = path.join(
  path.sep, "tmp", "codex-ios-simulator-pool", "results",
);

// Durable originals: the installed pool allocates one exclusive container per run,
// <root>/<run token>/original.xcresult beside original.log, and writes an immutable
// producer completion receipt <receipts>/<run token>.completion.json. Both fixed
// roots come from the account database, so a changed HOME cannot redirect them.
const ACCOUNT_HOME = os.userInfo().homedir;
export const DURABLE_SIMULATOR_ORIGINALS_ROOT = path.join(
  ACCOUNT_HOME, "Library", "Developer", "CodexSimulatorPool", "originals",
);
export const SIMULATOR_PRODUCER_RECEIPTS_ROOT = path.join(
  ACCOUNT_HOME, ".codex", "state", "developer-storage-cache", "pool-completions",
);
export const DURABLE_SIMULATOR_STATE_ROOT = path.dirname(SIMULATOR_PRODUCER_RECEIPTS_ROOT);
const DURABLE_ORIGINAL_NAME = "original.xcresult";
const DURABLE_LOG_NAME = "original.log";
const DURABLE_KEEP_MARKER_NAME = ".storage-keep";
const DURABLE_REGISTRY_NAME = "durable-originals.json";
const DURABLE_RUN_TOKEN = /^\d{8}T\d{6}Z-\d+-[0-9a-f]{10}$/;
const PRODUCER_RECEIPT_LIMIT_BYTES = 4096;
const DURABLE_KEEP_MARKER_LIMIT_BYTES = 4096;
const DURABLE_REGISTRY_LIMIT_BYTES = 8 * 1024 * 1024;

export type SimulatorPoolRoots = {
  temporaryRoot: string;
  originalsRoot: string;
  receiptsRoot: string;
  durableStateRoot: string;
};

export const INSTALLED_SIMULATOR_POOL_ROOTS: SimulatorPoolRoots = {
  temporaryRoot: APPROVED_SIMULATOR_RESULTS_ROOT,
  originalsRoot: DURABLE_SIMULATOR_ORIGINALS_ROOT,
  receiptsRoot: SIMULATOR_PRODUCER_RECEIPTS_ROOT,
  durableStateRoot: DURABLE_SIMULATOR_STATE_ROOT,
};

export type DurableProducerReceipt = {
  result: string;
  device: number;
  inode: number;
  ctime_ns?: number;
  inventory_sha256?: string;
  producer: {
    container: string;
    container_device: number;
    container_inode: number;
    owner: string;
    head: string;
    udid: string;
    device_family: "iPhone" | "iPad";
    tool_sha256?: string;
    config_sha256?: string;
    command_sha256?: string;
    xctestrun_sha256?: string | null;
  };
};

export type SimulatorPoolResult =
  | { layout: "temporary"; result: string }
  | { layout: "durable"; result: string; receipt: DurableProducerReceipt };

export function assertTrustedSimulatorResultsRoot(candidate: string, trusted: string): void {
  if (path.resolve(candidate) !== path.resolve(trusted)) {
    throw new Error("configured xcresult root is not the installed simulator-pool result directory");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdentity(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  return JSON.stringify(actual) === JSON.stringify([...expected].sort());
}

async function assertOwnedDirectory(directory: string, label: string): Promise<{ dev: number; ino: number; mode: number }> {
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error(`${label} is not a user-owned directory`);
  }
  return stat;
}

/** The fixed root itself must be canonical: no symbolic link anywhere on its path. */
async function canonicalRoot(root: string, label: string): Promise<string | null> {
  let real: string;
  try {
    real = await realpath(root);
  } catch {
    return null;
  }
  if (real !== path.resolve(root)) throw new Error(`${label} must not be reached through a symbolic link`);
  return real;
}

function parseProducerReceipt(raw: string): DurableProducerReceipt {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("producer completion receipt is malformed");
  }
  if (!isRecord(value) || !isRecord(value.producer)) throw new Error("producer completion receipt is malformed");
  const producer = value.producer;
  if (
    value.schema_version !== 3 || value.durable !== true || value.deletion_authority !== false
    || value.status !== "passed" || value.exit_code !== 0 || value.result_present !== true
    || typeof value.result !== "string" || !isIdentity(value.device) || !isIdentity(value.inode)
    || typeof producer.container !== "string" || !isIdentity(producer.container_device) || !isIdentity(producer.container_inode)
    || typeof producer.owner !== "string" || typeof producer.head !== "string" || !/^[a-f0-9]{40}$/.test(producer.head)
    || typeof producer.udid !== "string" || !/^[A-F0-9]{8}(?:-[A-F0-9]{4}){3}-[A-F0-9]{12}$/.test(producer.udid)
    || (producer.device_family !== "iPhone" && producer.device_family !== "iPad")
  ) throw new Error("producer completion receipt is not a passed durable original");
  return value as unknown as DurableProducerReceipt;
}

async function readProducerReceipt(receiptsRoot: string, token: string): Promise<DurableProducerReceipt> {
  const root = await canonicalRoot(receiptsRoot, "simulator producer receipts root");
  if (!root) throw new Error("producer completion receipt is missing");
  await assertOwnedDirectory(root, "simulator producer receipts root");
  let handle;
  try {
    handle = await open(path.join(root, `${token}.completion.json`), constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    throw new Error("producer completion receipt is missing or not a regular file");
  }
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() || stat.size > PRODUCER_RECEIPT_LIMIT_BYTES || stat.nlink !== 1 || (stat.mode & 0o077) !== 0
      || (process.getuid && stat.uid !== process.getuid())
    ) throw new Error("producer completion receipt is not an exclusive private producer file");
    return parseProducerReceipt(await handle.readFile("utf8"));
  } finally {
    await handle.close();
  }
}

async function readPrivateOwnedFile(file: string, label: string, limitBytes: number): Promise<string> {
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    throw new Error(`${label} is missing or not a regular file`);
  }
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() || stat.size > limitBytes || stat.nlink !== 1 || (stat.mode & 0o077) !== 0
      || (process.getuid && stat.uid !== process.getuid())
    ) throw new Error(`${label} is not an exclusive private producer file`);
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

const CANONICAL_REGISTRY_DIGEST_SCRIPT = [
  "import hashlib, json, sys",
  "def unique_pairs(pairs):",
  "    result = {}",
  "    for key, value in pairs:",
  "        if key in result:",
  "            raise ValueError('duplicate JSON object key')",
  "        result[key] = value",
  "    return result",
  "try:",
  "    document = json.loads(sys.stdin.read(), object_pairs_hook=unique_pairs)",
  "    record = document['records'][sys.argv[1]]",
  "    if not isinstance(record, dict):",
  "        raise ValueError('record is not an object')",
  "    canonical = json.dumps(record, sort_keys=True, separators=(',', ':')).encode('utf-8')",
  "    sys.stdout.write(hashlib.sha256(canonical).hexdigest())",
  "except Exception as error:",
  "    sys.stderr.write(str(error))",
  "    sys.exit(2)",
].join("\n");

function canonicalRegistryRecordDigest(raw: string, container: string): string {
  try {
    const digest = execFileSync("python3", ["-c", CANONICAL_REGISTRY_DIGEST_SCRIPT, container], {
      input: raw,
      encoding: "utf8",
      maxBuffer: 64 * 1024,
    }).trim();
    if (isSha256(digest)) return digest;
  } catch {
    // Fail closed below; do not reinterpret malformed or duplicate-key state.
  }
  throw new Error("durable simulator registry cannot be canonically hashed");
}

async function readDurableRegistryRecord(
  stateRoot: string,
  container: string,
): Promise<{ row: Record<string, unknown>; recordDigest: string }> {
  const root = await canonicalRoot(stateRoot, "durable simulator state root");
  if (!root) throw new Error("durable simulator registry is missing");
  await assertOwnedDirectory(root, "durable simulator state root");
  const registryPath = path.join(root, DURABLE_REGISTRY_NAME);
  const raw = await readPrivateOwnedFile(registryPath, "durable simulator registry", DURABLE_REGISTRY_LIMIT_BYTES);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("durable simulator registry is malformed");
  }
  if (!isRecord(parsed) || !isRecord(parsed.records)) throw new Error("durable simulator registry is malformed");
  const row = parsed.records[container];
  if (!isRecord(row)) throw new Error("durable simulator keep marker has no exact registry record");
  return { row, recordDigest: canonicalRegistryRecordDigest(raw, container) };
}

async function verifyDurableKeepMarker(
  container: string,
  token: string,
  containerStat: { dev: number; ino: number },
  logStat: { dev: number; ino: number; size: number },
  resultStat: { dev: number; ino: number },
  receipt: DurableProducerReceipt,
  owner: string,
  roots: SimulatorPoolRoots,
): Promise<void> {
  const markerRaw = await readPrivateOwnedFile(
    path.join(container, DURABLE_KEEP_MARKER_NAME),
    "durable simulator keep marker",
    DURABLE_KEEP_MARKER_LIMIT_BYTES,
  );
  let marker: unknown;
  try {
    marker = JSON.parse(markerRaw);
  } catch {
    throw new Error("durable simulator keep marker is malformed");
  }
  if (
    !isRecord(marker)
    || !hasExactKeys(marker, ["schema_version", "kind", "path", "owner", "record_sha256", "reason", "current_original_inventory", "matches_producer_inventory"])
    || marker.schema_version !== 1 || marker.kind !== "durable_original_keep"
    || marker.path !== container || marker.owner !== owner
    || typeof marker.record_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(marker.record_sha256)
    || typeof marker.reason !== "string" || marker.reason.length === 0
    || typeof marker.matches_producer_inventory !== "boolean"
    || !isRecord(marker.current_original_inventory)
    || !hasExactKeys(marker.current_original_inventory, ["bytes", "entries", "sha256"])
    || !isIdentity(marker.current_original_inventory.bytes) || !isIdentity(marker.current_original_inventory.entries)
    || typeof marker.current_original_inventory.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(marker.current_original_inventory.sha256)
  ) throw new Error("durable simulator keep marker does not match the original path or schema");

  const receiptCtime = receipt.ctime_ns;
  const receiptInventory = receipt.inventory_sha256;
  const producerTool = receipt.producer.tool_sha256;
  const producerConfig = receipt.producer.config_sha256;
  const producerCommand = receipt.producer.command_sha256;
  const producerXctestrun = receipt.producer.xctestrun_sha256;
  if (
    !isFiniteNumber(receiptCtime) || !isSha256(receiptInventory)
    || !isSha256(producerTool) || !isSha256(producerConfig) || !isSha256(producerCommand)
    || (producerXctestrun !== null && !isSha256(producerXctestrun))
  ) throw new Error("durable simulator keep marker requires complete producer inventory evidence");

  const { row, recordDigest } = await readDurableRegistryRecord(roots.durableStateRoot, container);
  if (recordDigest !== marker.record_sha256) throw new Error("durable simulator keep marker record digest does not match its registry row");
  if (!hasExactKeys(row, [
    "schema_version", "kind", "token", "owner", "device", "inode", "ctime_ns", "completed_at", "outcome",
    "eligible", "hold_overflow", "holds", "keep", "group", "udid", "log", "original", "producer",
  ])) throw new Error("durable simulator registry record has an unexpected schema");
  if (
    row.schema_version !== 1 || row.kind !== "durable_test_original" || row.token !== token || row.owner !== owner
    || row.device !== containerStat.dev || row.inode !== containerStat.ino
    || !isFiniteNumber(row.ctime_ns) || !isFiniteNumber(row.completed_at)
    || row.outcome !== "passed" || !Array.isArray(row.holds)
    || row.group !== receipt.producer.device_family || row.udid !== receipt.producer.udid
    || !isRecord(row.log) || !hasExactKeys(row.log, ["bytes", "device", "inode"])
    || row.log.bytes !== logStat.size || row.log.device !== logStat.dev || row.log.inode !== logStat.ino
    || !isRecord(row.original) || !hasExactKeys(row.original, ["ctime_ns", "device", "inode", "inventory", "inventory_error"])
    || row.original.ctime_ns !== receiptCtime || row.original.device !== resultStat.dev || row.original.inode !== resultStat.ino
    || row.original.inventory_error !== null || !isRecord(row.original.inventory)
    || !hasExactKeys(row.original.inventory, ["bytes", "entries", "sha256"])
    || !isIdentity(row.original.inventory.bytes) || !isIdentity(row.original.inventory.entries)
    || typeof row.original.inventory.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.original.inventory.sha256)
    || !isRecord(row.producer) || !hasExactKeys(row.producer, [
      "head", "tool_sha256", "config_sha256", "command_sha256", "exit_code", "resource_locks", "xctestrun", "xctestrun_sha256",
    ])
    || row.producer.head !== receipt.producer.head
    || row.producer.tool_sha256 !== producerTool
    || row.producer.config_sha256 !== producerConfig
    || row.producer.command_sha256 !== producerCommand
    || row.producer.exit_code !== 0
    || row.producer.xctestrun_sha256 !== producerXctestrun
    || !Array.isArray(row.producer.resource_locks)
    || row.original.inventory.sha256 !== receiptInventory
  ) throw new Error("durable simulator keep marker registry record does not match producer receipt or original identities");
  const inventory = await resultInventories(receipt.result);
  if (
    !sameInventory(inventory.original, row.original.inventory)
    || !sameInventory(inventory.current, marker.current_original_inventory)
    || marker.matches_producer_inventory !== !inventory.hasIndex
  ) throw new Error("durable simulator producer or retained inventory changed");
}

async function durableOriginal(
  absolute: string,
  result: string,
  projectRoot: string,
  roots: SimulatorPoolRoots,
): Promise<SimulatorPoolResult | null> {
  const lexicalRoot = path.resolve(roots.originalsRoot);
  let root: string | null = null;
  try {
    root = await realpath(lexicalRoot);
  } catch {
    root = null;
  }
  const insideLexical = absolute.startsWith(`${lexicalRoot}${path.sep}`);
  const insideRoot = root !== null && result.startsWith(`${root}${path.sep}`);
  if (!insideLexical && !insideRoot) return null;
  if (root !== lexicalRoot) throw new Error("durable simulator originals root must not be reached through a symbolic link");
  if (absolute !== result) {
    throw new Error("durable simulator original must be addressed by its canonical path without symbolic links");
  }

  const parts = path.relative(root, result).split(path.sep);
  if (parts.length !== 2 || !DURABLE_RUN_TOKEN.test(parts[0]!) || parts[1] !== DURABLE_ORIGINAL_NAME) {
    throw new Error("durable simulator original must be <originals root>/<run token>/original.xcresult");
  }
  const token = parts[0]!;
  const container = path.join(root, token);
  await assertOwnedDirectory(root, "durable simulator originals root");
  const containerStat = await assertOwnedDirectory(container, "durable simulator original container");
  if ((containerStat.mode & 0o077) !== 0) throw new Error("durable simulator original container is not private to its producer");
  const children = (await readdir(container)).sort();
  const ordinaryChildren = [DURABLE_LOG_NAME, DURABLE_ORIGINAL_NAME].sort();
  const keptChildren = [DURABLE_KEEP_MARKER_NAME, DURABLE_LOG_NAME, DURABLE_ORIGINAL_NAME].sort();
  const hasKeepMarker = JSON.stringify(children) === JSON.stringify(keptChildren);
  if (!hasKeepMarker && JSON.stringify(children) !== JSON.stringify(ordinaryChildren)) {
    throw new Error("durable simulator original container must contain only the original bundle, log, and optional authenticated keep marker");
  }
  const logStat = await lstat(path.join(container, DURABLE_LOG_NAME));
  if (!logStat.isFile() || logStat.isSymbolicLink()) throw new Error("durable simulator original log is not a regular file");
  const resultStat = await assertOwnedDirectory(result, "durable simulator original bundle");

  // Identity is the producer's device/inode binding. xcresulttool adds its own
  // database on first read, so content timestamps are not original identity.
  const receipt = await readProducerReceipt(roots.receiptsRoot, token);
  if (
    receipt.result !== result || receipt.device !== resultStat.dev || receipt.inode !== resultStat.ino
    || receipt.producer.container !== container
    || receipt.producer.container_device !== containerStat.dev || receipt.producer.container_inode !== containerStat.ino
  ) throw new Error("durable simulator original does not match its producer completion receipt");
  const owner = await realpath(projectRoot);
  if (receipt.producer.owner !== owner) {
    throw new Error("durable simulator original was produced by another checkout");
  }
  if (hasKeepMarker) {
    await verifyDurableKeepMarker(container, token, containerStat, logStat, resultStat, receipt, owner, roots);
  }
  return { layout: "durable", result, receipt };
}

/**
 * Resolve one ingestion input to an original pool result: a durable original with
 * matching producer evidence, or a bundle under the older temporary results root.
 * The durable layout rejects copies, renamed bundles and symbolic links through
 * producer identity checks. The temporary layout retains its existing root checks.
 */
export async function resolveSimulatorPoolResult(
  input: string,
  projectRoot: string,
  roots: SimulatorPoolRoots = INSTALLED_SIMULATOR_POOL_ROOTS,
  configuredTemporaryRoot: string | undefined = process.env.ARRIVE_WITHIN_SIMULATOR_RESULTS_ROOT,
): Promise<SimulatorPoolResult> {
  if (configuredTemporaryRoot !== undefined) {
    assertTrustedSimulatorResultsRoot(await realpath(configuredTemporaryRoot), await realpath(roots.temporaryRoot));
  }
  const absolute = path.resolve(projectRoot, input);
  const inputStat = await lstat(absolute);
  if (!inputStat.isDirectory() || inputStat.isSymbolicLink()) throw new Error(`xcresult is not a regular directory: ${input}`);
  const result = await realpath(absolute);

  const durable = await durableOriginal(absolute, result, projectRoot, roots);
  if (durable) return durable;

  let temporaryRoot: string | null = null;
  try {
    temporaryRoot = await realpath(roots.temporaryRoot);
  } catch {
    temporaryRoot = null;
  }
  if (temporaryRoot && result.startsWith(`${temporaryRoot}${path.sep}`) && result.endsWith(".xcresult")) {
    const rootStat = await lstat(temporaryRoot);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("simulator-pool result root is not a regular directory");
    return { layout: "temporary", result };
  }
  throw new Error(`xcresult must be an original under a supported simulator-pool root: ${input}`);
}

/** A durable original's producer must have used the result's own simulator and device family. */
export function assertDurableProducerDevice(
  receipt: DurableProducerReceipt,
  deviceFamily: "iPhone" | "iPad",
  deviceId: string,
): void {
  if (receipt.producer.device_family !== deviceFamily || receipt.producer.udid !== deviceId) {
    throw new Error("durable simulator original producer does not match the result's simulator");
  }
}
