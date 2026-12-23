import { app, dialog, ipcMain, nativeImage, protocol } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CHARACTER_POSES, deriveThemeColors } from '../shared/characters';
import type {
  CharacterPose,
  CustomCharacterImportInput,
  CustomCharacterMeta,
  CustomCharacterUpdateInput,
  RuntimeState,
} from '../shared/types';
import { LocalStore } from './store';

export interface CustomCharactersDeps {
  getStore: () => LocalStore;
  getRuntimeState: () => RuntimeState;
  broadcastState: (countdownOnly?: boolean) => void;
  onCharacterDeleted: (characterId: string) => void;
}

export interface CustomCharactersController {
  registerProtocol(): void;
  registerIpcHandlers(): void;
}

const MAX_CHAR_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_CHAR_IMAGE_DIM = 1024;
const ALLOWED_IMAGE_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg']);

function getCharactersRootDir(): string {
  return path.join(app.getPath('userData'), 'characters');
}

function sniffImageExt(buf: Buffer): '.png' | '.webp' | '.jpg' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return '.png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

function parseWebpSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const riffSize = buf.readUInt32LE(4) + 8;
  if (riffSize > buf.length) return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

function saveValidatedCharacterImage(
  charId: string,
  pose: CharacterPose,
  srcPath: string
): { filename?: string; error?: string } {
  if (!srcPath || typeof srcPath !== 'string') return { error: '无效的图片路径' };
  const ext = path.extname(srcPath).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) return { error: '仅支持 PNG / WebP / JPEG 图片' };
  let raw: Buffer;
  try {
    const stat = fs.statSync(srcPath);
    if (!stat.isFile() || stat.size === 0) return { error: '文件为空或不存在' };
    if (stat.size > MAX_CHAR_IMAGE_BYTES) return { error: '单张图片不能超过 2 MB' };
    raw = fs.readFileSync(srcPath);
  } catch {
    return { error: '无法读取所选图片文件' };
  }
  const sniffed = sniffImageExt(raw);
  if (!sniffed) return { error: '文件内容不是有效的 PNG / WebP / JPEG 图片' };

  let outputBuf = raw;
  let outExt: string = sniffed;
  if (sniffed === '.webp') {
    // Electron's nativeImage only decodes PNG/JPEG, while Chromium renders WebP natively.
    const size = parseWebpSize(raw);
    if (!size) return { error: 'WebP 图片头无效或已损坏，请更换文件' };
    if (size.width > 4096 || size.height > 4096) return { error: 'WebP 图片分辨率过大（请 ≤ 4096px）' };
  } else {
    try {
      const img = nativeImage.createFromBuffer(raw);
      if (img.isEmpty()) return { error: '图片无法解码，请更换文件' };
      const size = img.getSize();
      if (size.width > MAX_CHAR_IMAGE_DIM || size.height > MAX_CHAR_IMAGE_DIM) {
        const resized =
          size.width >= size.height
            ? img.resize({ width: MAX_CHAR_IMAGE_DIM, quality: 'good' })
            : img.resize({ height: MAX_CHAR_IMAGE_DIM, quality: 'good' });
        outputBuf = resized.toPNG();
        outExt = '.png';
      }
    } catch {
      return { error: '图片解析失败，请更换文件' };
    }
  }

  const root = path.resolve(getCharactersRootDir());
  const dir = path.resolve(root, charId);
  if (!dir.startsWith(root + path.sep)) return { error: '非法角色目录' };
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${pose}${outExt}`;
  const dest = path.resolve(dir, filename);
  if (!dest.startsWith(dir + path.sep)) return { error: '非法目标路径' };
  fs.writeFileSync(dest, outputBuf);
  return { filename };
}

export function createCustomCharacters(deps: CustomCharactersDeps): CustomCharactersController {
  let protocolRegistered = false;
  let ipcRegistered = false;

  function registerProtocol(): void {
    if (protocolRegistered || !protocol?.handle) return;
    protocolRegistered = true;
    protocol.handle('sip-asset', (req) => {
      try {
        const url = new URL(req.url);
        if (url.hostname !== 'character') return new Response('Not Found', { status: 404 });
        const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
        if (parts.length !== 2) return new Response('Bad Request', { status: 400 });
        const [charId, filename] = parts;
        if (
          !/^[a-zA-Z0-9_-]{2,48}$/.test(charId) ||
          !/^[a-zA-Z0-9_.-]+\.(png|webp|jpg|jpeg)$/i.test(filename) ||
          filename.includes('..')
        ) {
          return new Response('Forbidden', { status: 403 });
        }
        const root = path.resolve(getCharactersRootDir());
        const target = path.resolve(root, charId, filename);
        if (!target.startsWith(root + path.sep) || !fs.existsSync(target)) {
          return new Response('Not Found', { status: 404 });
        }
        const ext = path.extname(target).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        const data = fs.readFileSync(target);
        return new Response(data, { headers: { 'Content-Type': mime } });
      } catch {
        return new Response('Internal Error', { status: 500 });
      }
    });
  }

  function registerIpcHandlers(): void {
    if (ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle('character:pick-image', async () => {
      const res = await dialog.showOpenDialog({
        title: '选择角色图片（PNG / WebP / JPEG，≤ 2 MB）',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'webp', 'jpg', 'jpeg'] }],
      });
      if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
      const fp = res.filePaths[0];
      try {
        const stat = fs.statSync(fp);
        if (stat.size > MAX_CHAR_IMAGE_BYTES) {
          return { canceled: false, error: '单张图片不能超过 2 MB' };
        }
        const raw = fs.readFileSync(fp);
        if (!sniffImageExt(raw)) {
          return { canceled: false, error: '文件内容不是有效的 PNG / WebP / JPEG 图片' };
        }
      } catch {
        return { canceled: false, error: '无法读取所选文件' };
      }
      return { canceled: false, filePath: fp };
    });

    ipcMain.handle('character:import', (_e, input: CustomCharacterImportInput) => {
      const zhName = (input?.zhName ?? '').trim().slice(0, 16);
      if (!zhName) return { ok: false, error: '请填写角色名称', state: deps.getRuntimeState() };
      const idlePath = input?.poseFiles?.idle;
      if (!idlePath) return { ok: false, error: '请先选择待机图（idle）', state: deps.getRuntimeState() };

      const id = 'custom-' + crypto.randomUUID().slice(0, 8);
      const savedPoses: Partial<Record<CharacterPose, string>> = {};
      const charDir = path.resolve(getCharactersRootDir(), id);
      try {
        for (const pose of CHARACTER_POSES) {
          const srcPath = input.poseFiles?.[pose];
          if (!srcPath) continue;
          const result = saveValidatedCharacterImage(id, pose, srcPath);
          if (result.error || !result.filename) {
            throw new Error(`${pose}: ${result.error ?? '保存失败'}`);
          }
          savedPoses[pose] = result.filename;
        }
        if (!savedPoses.idle) throw new Error('待机图保存失败');
        const colors = deriveThemeColors(input.bg);
        const meta: CustomCharacterMeta = {
          id,
          name: (input.name ?? '').trim().slice(0, 24) || zhName,
          zhName,
          ...colors,
          includeInAuto: input.includeInAuto !== false,
          poses: savedPoses,
          createdAt: Date.now(),
        };
        deps.getStore().addCustomCharacter(meta);
        deps.broadcastState();
        return { ok: true, state: deps.getRuntimeState() };
      } catch (err) {
        if (fs.existsSync(charDir)) {
          try {
            // Best-effort cleanup of partially imported assets after failure.
            fs.rmSync(charDir, { recursive: true, force: true });
          } catch {
            // ignore cleanup error
          }
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : '导入失败',
          state: deps.getRuntimeState(),
        };
      }
    });

    ipcMain.handle('character:update', (_e, id: string, patch: CustomCharacterUpdateInput) => {
      const store = deps.getStore();
      const existing = store.getCustomCharacterById(id);
      if (!existing) return { ok: false, error: '未找到该自定义角色', state: deps.getRuntimeState() };
      const poseUpdates: Partial<Record<CharacterPose, string>> = {};
      if (patch.poseFiles) {
        for (const pose of CHARACTER_POSES) {
          const srcPath = patch.poseFiles[pose];
          if (!srcPath) continue;
          const res = saveValidatedCharacterImage(id, pose, srcPath);
          if (res.error || !res.filename) {
            return { ok: false, error: res.error ?? '图片更新失败', state: deps.getRuntimeState() };
          }
          poseUpdates[pose] = res.filename;
        }
      }
      const colorPatch = patch.bg ? deriveThemeColors(patch.bg) : {};
      store.updateCustomCharacter(id, {
        zhName: patch.zhName ? patch.zhName.trim().slice(0, 16) : existing.zhName,
        name: patch.name ? patch.name.trim().slice(0, 24) : existing.name,
        includeInAuto: patch.includeInAuto !== undefined ? patch.includeInAuto : existing.includeInAuto,
        ...colorPatch,
        poses: Object.keys(poseUpdates).length ? poseUpdates : undefined,
      });
      deps.broadcastState();
      return { ok: true, state: deps.getRuntimeState() };
    });

    ipcMain.handle('character:delete', (_e, id: string, fallbackToAuto = false) => {
      const store = deps.getStore();
      const referenced = store.getEventsReferencingCharacter(id);
      if (referenced.length > 0 && !fallbackToAuto) {
        return { ok: false, referencedEvents: referenced, state: deps.getRuntimeState() };
      }
      const result = store.deleteCustomCharacter(id, fallbackToAuto);
      if (result.removed) {
        deps.onCharacterDeleted(id);
        const root = path.resolve(getCharactersRootDir());
        const charDir = path.resolve(root, id);
        if (charDir.startsWith(root + path.sep) && fs.existsSync(charDir)) {
          try {
            // Best-effort cleanup of deleted character directory after store removal.
            fs.rmSync(charDir, { recursive: true, force: true });
          } catch {
            // ignore cleanup error
          }
        }
        deps.broadcastState();
      }
      return {
        ok: result.removed,
        referencedEvents: result.referencedEvents,
        state: deps.getRuntimeState(),
      };
    });
  }

  return {
    registerProtocol,
    registerIpcHandlers,
  };
}
