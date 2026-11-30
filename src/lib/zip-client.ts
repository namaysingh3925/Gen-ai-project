/**
 * Browser side of a ZIP upload. A student project is often hundreds of MB because of node_modules, while
 * the server accepts 4 MB, so the ZIP is opened here and only source and documentation files are packed
 * again and sent. Files that may hold secrets (.env, keys) are left out before anything leaves the computer.
 */
import { scoreFile } from "./rank";
import { cleanPath, commonRoot, isNoise, isSecretFile, isWanted, MAX_ZIP_BYTES, projectName } from "./zip-rules";

const MAX_LOCAL_BYTES = 400_000_000;
const MAX_UNPACKED_BYTES = 60_000_000;

export interface PreparedZip {
  file: File;
  name: string;
  kept: number;
  skipped: number;
  secrets: number;
}

export class ZipError extends Error {}

export async function prepareZip(original: File): Promise<PreparedZip> {
  if (/\.(rar|7z|tar|gz|tgz)$/i.test(original.name)) throw new ZipError("Only .zip files work. Compress the project folder as a ZIP and try again.");
  if (original.size > MAX_LOCAL_BYTES) throw new ZipError("This ZIP is over 400 MB. Delete node_modules, build folders or datasets from the project and zip it again.");

  const bytes = new Uint8Array(await original.arrayBuffer());
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ZipError("That file is not a ZIP archive.");
  if (bytes[6] & 1) throw new ZipError("This ZIP is password protected. Upload one without a password.");

  const { unzipSync, zipSync } = await import("fflate");
  let total = 0;
  let unpacked = 0;
  let secrets = 0;
  let root = "";
  let files: Record<string, Uint8Array>;
  // Null for folders and for what macOS adds next to the project.
  const usable = (name: string) => {
    const path = cleanPath(name);
    return path && !path.startsWith("__MACOSX/") ? path : null;
  };
  try {
    // A first pass only lists the names: the rules apply to paths inside the project's own folder.
    const paths: string[] = [];
    unzipSync(bytes, {
      filter: (f) => {
        const path = usable(f.name);
        if (path) paths.push(path);
        return false;
      },
    });
    root = commonRoot(paths);
    total = paths.length;
    files = unzipSync(bytes, {
      filter: (f) => {
        const path = usable(f.name)?.slice(root.length);
        if (!path) return false;
        if (!isNoise(path) && isSecretFile(path)) secrets++;
        if (!isWanted(path, f.originalSize) || unpacked + f.originalSize > MAX_UNPACKED_BYTES) return false;
        unpacked += f.originalSize;
        return true;
      },
    });
  } catch {
    throw new ZipError("This ZIP could not be opened. It may be damaged; create it again and retry.");
  }

  const ranked = Object.entries(files)
    .map(([raw, data]) => ({ path: cleanPath(raw)!.slice(root.length), data }))
    .sort((a, b) => scoreFile(b.path, b.data.length) - scoreFile(a.path, a.data.length));
  if (!ranked.some((e) => scoreFile(e.path, e.data.length) > 0)) throw new ZipError("No source code or documentation was found in this ZIP.");

  const name = projectName(root.slice(0, -1), original.name);
  // Most projects fit straight away; otherwise the least informative files are dropped until it does.
  for (let budget = 16_000_000; budget > 100_000; budget *= 0.6) {
    const pack: Record<string, Uint8Array> = Object.create(null);
    let size = 0;
    let kept = 0;
    for (const e of ranked) {
      if (size + e.data.length > budget) continue;
      pack[`${name}/${e.path}`] = e.data;
      size += e.data.length;
      kept++;
    }
    const zip = zipSync(pack, { level: 6 });
    if (zip.length <= MAX_ZIP_BYTES) {
      return { file: new File([zip], `${name}.zip`, { type: "application/zip" }), name, kept, skipped: total - kept, secrets };
    }
  }
  throw new ZipError("The source files in this ZIP are too large to upload.");
}
