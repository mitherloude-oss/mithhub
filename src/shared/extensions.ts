import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { L } from './messages';

export interface InstalledExtensionInfo {
  /** Local folder slug under <userData>/extensions/<slug> */
  slug: string;
  /** Extension name from manifest.json */
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  /** Relative path to popup/UI HTML from manifest action/browser_action/side_panel/home.html, if any */
  popupPath: string | null;
  /** Chrome-exclusive APIs declared in manifest.json that Electron does not implement (e.g. sidePanel, offscreen) */
  unsupportedApis: string[];
  /** Runtime Chrome extension ID once loaded in Electron (null if disabled or failed) */
  runtimeId: string | null;
  error: string | null;
}

export interface ParsedExtensionManifest {
  name: string;
  version: string;
  description: string;
  popupPath: string | null;
  unsupportedApis: string[];
}

export interface ZipEntry {
  name: string;
  data: Buffer;
}

export function sanitizeExtensionSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\.(crx|zip)$/i, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'extension';
}

export type ExtensionLocaleMessages = Record<string, { message?: string }>;

function resolveManifestMessage(
  raw: unknown,
  messages?: ExtensionLocaleMessages,
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const msgMatch = /^__MSG_([a-zA-Z0-9_@]+)__$/.exec(trimmed);
  if (!msgMatch) return trimmed;
  if (!messages) return null;

  const targetKey = msgMatch[1].toLowerCase();
  for (const [key, entry] of Object.entries(messages)) {
    if (key.toLowerCase() === targetKey && typeof entry?.message === 'string') {
      const resolved = entry.message.trim();
      if (resolved.length > 0) return resolved;
    }
  }
  return null;
}

const ELECTRON_UNSUPPORTED_PERMISSIONS = [
  'sidePanel',
  'offscreen',
  'identity',
  'notifications',
  'gcm',
] as const;

function sanitizeRelativeManifestPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const rel = raw.trim().replace(/^\/+/, '');
  if (!rel || rel.includes('..')) return null;
  return rel;
}

export function detectUnsupportedElectronApis(parsed: Record<string, unknown>): string[] {
  const found = new Set<string>();
  const perms = Array.isArray(parsed.permissions) ? parsed.permissions : [];

  for (const perm of perms) {
    if (typeof perm !== 'string') continue;
    for (const unsupported of ELECTRON_UNSUPPORTED_PERMISSIONS) {
      if (perm === unsupported) {
        found.add(unsupported);
      }
    }
  }

  if (parsed.side_panel && typeof parsed.side_panel === 'object') {
    found.add('sidePanel');
  }

  return ELECTRON_UNSUPPORTED_PERMISSIONS.filter((api) => found.has(api));
}

/** Stored in extension records, so it must not change with the language. */
export const UNNAMED_EXTENSION = 'Extensão Chrome';

export function parseExtensionManifest(
  rawJson: string,
  messages?: ExtensionLocaleMessages,
  availableRootFiles?: readonly string[],
): ParsedExtensionManifest {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  const resolvedName = resolveManifestMessage(parsed.name, messages);
  const name = resolvedName ?? UNNAMED_EXTENSION;
  const version =
    typeof parsed.version === 'string' && parsed.version.trim().length > 0
      ? parsed.version.trim()
      : '1.0.0';
  const resolvedDesc = resolveManifestMessage(parsed.description, messages);
  const description = resolvedDesc ? resolvedDesc.slice(0, 180) : '';

  const action = (parsed.action ?? parsed.browser_action) as Record<string, unknown> | undefined;
  const sidePanel = parsed.side_panel as Record<string, unknown> | undefined;

  let popupPath =
    sanitizeRelativeManifestPath(action?.default_popup) ??
    sanitizeRelativeManifestPath(sidePanel?.default_path);

  if (!popupPath && availableRootFiles && availableRootFiles.length > 0) {
    const fileSet = new Set(availableRootFiles);
    if (fileSet.has('home.html')) {
      popupPath = 'home.html';
    } else if (fileSet.has('popup.html')) {
      popupPath = 'popup.html';
    } else {
      // The page the extension opens from the Chrome bar, like cockpit.html.
      popupPath = availableRootFiles.find((file) => file.toLowerCase().endsWith('.html')) ?? null;
    }
  }

  const unsupportedApis = detectUnsupportedElectronApis(parsed);

  return { name, version, description, popupPath, unsupportedApis };
}

/**
 * Strips CRX2 / CRX3 binary header if present and returns the embedded ZIP buffer.
 * Throws if buffer is neither a valid ZIP nor CRX archive.
 */
export function unwrapCrxToZip(buffer: Buffer): Buffer {
  if (buffer.length < 22) {
    throw new Error(L`Arquivo de extensão inválido ou muito pequeno.`);
  }

  // Standard ZIP signature: PK\x03\x04
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    return buffer;
  }

  // Chrome CRX signature: "Cr24"
  if (buffer[0] === 0x43 && buffer[1] === 0x72 && buffer[2] === 0x32 && buffer[3] === 0x34) {
    const version = buffer.readUInt32LE(4);
    if (version === 3) {
      const headerSize = buffer.readUInt32LE(8);
      const zipOffset = 12 + headerSize;
      if (zipOffset >= buffer.length) {
        throw new Error(L`Cabeçalho CRX3 corrompido.`);
      }
      return buffer.subarray(zipOffset);
    }
    if (version === 2) {
      const pubKeyLen = buffer.readUInt32LE(8);
      const sigLen = buffer.readUInt32LE(12);
      const zipOffset = 16 + pubKeyLen + sigLen;
      if (zipOffset >= buffer.length) {
        throw new Error(L`Cabeçalho CRX2 corrompido.`);
      }
      return buffer.subarray(zipOffset);
    }
    throw new Error(L`Versão CRX não suportada: ${version}`);
  }

  throw new Error(L`Formato não reconhecido. Selecione um arquivo .crx ou .zip válido.`);
}

/**
 * Pure-Node ZIP reader supporting Store (0) and Deflate (8) entries with strict
 * path validation against Zip-Slip traversal.
 */
export function extractZipEntries(rawBuffer: Buffer, maxTotalBytes = 120 * 1024 * 1024): ZipEntry[] {
  const zip = unwrapCrxToZip(rawBuffer);

  // Locate End of Central Directory (EOCD) signature PK\x05\x06
  const minEocd = Math.max(0, zip.length - 65_557);
  let eocdOffset = -1;
  for (let i = zip.length - 22; i >= minEocd; i -= 1) {
    if (
      zip[i] === 0x50 &&
      zip[i + 1] === 0x4b &&
      zip[i + 2] === 0x05 &&
      zip[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(L`Arquivo ZIP/CRX inválido (EOCD não encontrado).`);
  }

  const totalEntries = zip.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zip.readUInt32LE(eocdOffset + 16);

  const entries: ZipEntry[] = [];
  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > zip.length) {
      throw new Error(L`Diretório central do ZIP truncado.`);
    }
    if (
      zip[cursor] !== 0x50 ||
      zip[cursor + 1] !== 0x4b ||
      zip[cursor + 2] !== 0x01 ||
      zip[cursor + 3] !== 0x02
    ) {
      throw new Error(L`Entrada inválida no diretório central do ZIP.`);
    }

    const compressionMethod = zip.readUInt16LE(cursor + 10);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const uncompressedSize = zip.readUInt32LE(cursor + 24);
    const fileNameLen = zip.readUInt16LE(cursor + 28);
    const extraLen = zip.readUInt16LE(cursor + 30);
    const commentLen = zip.readUInt16LE(cursor + 32);
    const localHeaderOffset = zip.readUInt32LE(cursor + 42);

    const fileName = zip.subarray(cursor + 46, cursor + 46 + fileNameLen).toString('utf8');
    cursor += 46 + fileNameLen + extraLen + commentLen;

    // Skip directories and unsafe paths
    if (!fileName || fileName.endsWith('/')) continue;
    const normalized = path.posix.normalize(fileName.replace(/\\/g, '/'));
    if (normalized.startsWith('/') || normalized.startsWith('..') || normalized.includes('/../')) {
      throw new Error(L`Caminho inseguro detectado no pacote: ${fileName}`);
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxTotalBytes) {
      throw new Error(L`O pacote da extensão excede o limite seguro de tamanho.`);
    }

    if (localHeaderOffset + 30 > zip.length) {
      throw new Error(L`Cabeçalho local do ZIP inválido.`);
    }
    const localNameLen = zip.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zip.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) {
      throw new Error(L`Dados truncados para ${fileName}.`);
    }

    const compressed = zip.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (compressionMethod === 0) {
      data = Buffer.from(compressed);
    } else if (compressionMethod === 8) {
      try {
        // Never more than the package declares: a small file could unpack to gigabytes.
        data = zlib.inflateRawSync(compressed, { maxOutputLength: Math.max(1, uncompressedSize) });
      } catch {
        throw new Error(L`O pacote da extensão excede o limite seguro de tamanho.`);
      }
    } else {
      throw new Error(L`Método de compressão ZIP não suportado (${compressionMethod}) em ${fileName}.`);
    }

    entries.push({ name: normalized, data });
  }

  return entries;
}
