import React, { useState } from 'react';
import { ImagePlus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import {
  buildCustomCharacterProfile,
  CHARACTER_POSES,
  deriveThemeColors,
  POSE_LABELS,
} from '../../shared/characters';
import { CharacterPose, CustomCharacterMeta } from '../../shared/types';

const THEME_PRESETS: { hex: string; label: string }[] = [
  { hex: '#F4A261', label: '暖橘' },
  { hex: '#F4845F', label: '珊瑚' },
  { hex: '#D99B26', label: '琥珀' },
  { hex: '#6BBF7A', label: '薄荷' },
  { hex: '#48A9A6', label: '青绿' },
  { hex: '#6EB5FF', label: '天蓝' },
  { hex: '#7A89E8', label: '靛蓝' },
  { hex: '#E882B4', label: '莓粉' },
  { hex: '#A882DD', label: '香芋' },
];

function isLightColor(hex: string): boolean {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 200;
}

interface CustomCharacterSectionProps {
  customCharacters?: CustomCharacterMeta[];
}

export const CustomCharacterSection: React.FC<CustomCharacterSectionProps> = ({
  customCharacters = [],
}) => {
  const [showImport, setShowImport] = useState(false);
  const [zhName, setZhName] = useState('');
  const [bg, setBg] = useState('#F4A261');
  const [hexDraft, setHexDraft] = useState('#F4A261');
  const [includeInAuto, setIncludeInAuto] = useState(true);
  const [poseFiles, setPoseFiles] = useState<Partial<Record<CharacterPose, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState<{
    char: CustomCharacterMeta;
    referencedEvents: { id: string; name: string }[];
  } | null>(null);

  const pickPose = async (pose: CharacterPose) => {
    setError('');
    const res = await window.sipApi.pickCharacterImage();
    if (res.canceled) return;
    if (res.error || !res.filePath) {
      setError(res.error ?? '选择图片失败');
      return;
    }
    setPoseFiles((prev) => ({ ...prev, [pose]: res.filePath }));
  };

  const selectColor = (hex: string) => {
    const normalized = hex.toUpperCase();
    setBg(normalized);
    setHexDraft(normalized);
  };

  const resetForm = () => {
    setZhName('');
    setBg('#F4A261');
    setHexDraft('#F4A261');
    setIncludeInAuto(true);
    setPoseFiles({});
    setError('');
  };

  const handleImport = async () => {
    if (!zhName.trim()) {
      setError('请填写角色名称');
      return;
    }
    if (!poseFiles.idle) {
      setError('请至少选择一张待机图（idle）');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await window.sipApi.importCustomCharacter({
        zhName: zhName.trim(),
        bg,
        includeInAuto,
        poseFiles,
      });
      if (!res.ok) {
        setError(res.error ?? '导入失败');
        return;
      }
      resetForm();
      setShowImport(false);
    } finally {
      setBusy(false);
    }
  };

  const requestDelete = async (char: CustomCharacterMeta) => {
    const res = await window.sipApi.deleteCustomCharacter(char.id, false);
    if (res.ok) return;
    if (res.referencedEvents.length > 0) {
      setDeleteDialog({ char, referencedEvents: res.referencedEvents });
    }
  };

  const confirmDelete = async () => {
    if (!deleteDialog) return;
    await window.sipApi.deleteCustomCharacter(deleteDialog.char.id, true);
    setDeleteDialog(null);
  };

  return (
    <section className="lg:col-span-2 rounded-3xl bg-black/20 border border-white/20 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-200" />
            自定义角色工坊（本机导入）
          </h3>
          <p className="mt-1 text-[11px] text-white/75">
            支持导入待机图（必选）与喝水/休息/庆祝/挥手动作图（可选，缺图自动回退待机图）。图片仅保存在本机用户目录，不随 JSON 导出。
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowImport(true);
          }}
          className="px-3.5 py-2 rounded-xl bg-white text-slate-900 hover:scale-[1.02] text-xs font-extrabold flex items-center gap-1.5 shadow transition"
        >
          <ImagePlus className="w-3.5 h-3.5" />
          导入新角色
        </button>
      </div>

      {customCharacters.length === 0 ? (
        <div className="rounded-2xl bg-black/15 border border-dashed border-white/20 py-6 text-center text-xs text-white/70">
          尚未导入自定义角色，点击右上角「导入新角色」添加你的专属陪伴搭档。
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {customCharacters.map((meta) => {
            const profile = buildCustomCharacterProfile(meta);
            const poseCount = Object.keys(meta.poses).length;
            return (
              <div
                key={meta.id}
                className="rounded-2xl p-3.5 border border-white/20 flex items-center justify-between gap-3"
                style={{
                  background: `linear-gradient(135deg, ${meta.bg}CC, ${meta.bgDeep}CC)`,
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={profile.src}
                    alt={meta.zhName}
                    className="h-12 w-12 object-contain shrink-0 drop-shadow"
                    draggable={false}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{meta.zhName}</div>
                    <div className="text-[10px] text-white/80">
                      {poseCount} 张姿势图 · {meta.includeInAuto ? '参与随机轮换' : '仅手动指定'}
                    </div>
                    <label className="mt-1 inline-flex items-center gap-1 text-[10px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={meta.includeInAuto}
                        onChange={(e) =>
                          window.sipApi.updateCustomCharacter(meta.id, {
                            includeInAuto: e.target.checked,
                          })
                        }
                        className="w-3 h-3 accent-white"
                      />
                      参与自动轮换
                    </label>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => requestDelete(meta)}
                  title={`删除角色「${meta.zhName}」`}
                  className="p-2 rounded-xl bg-black/25 hover:bg-rose-500/80 transition shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-white/20 text-white p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold">导入自定义角色</h4>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-semibold">
                角色名称
                <input
                  type="text"
                  maxLength={16}
                  value={zhName}
                  onChange={(e) => setZhName(e.target.value)}
                  placeholder="例如：橘座"
                  className="mt-1 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-xs text-white"
                />
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>主题底色</span>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white shadow-inner"
                    style={{
                      background: `linear-gradient(135deg, ${deriveThemeColors(bg).bg}, ${deriveThemeColors(bg).bgDeep})`,
                    }}
                  >
                    {zhName.trim() || '效果预览'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {THEME_PRESETS.map((preset) => {
                    const active = bg.toUpperCase() === preset.hex;
                    return (
                      <button
                        key={preset.hex}
                        type="button"
                        title={`${preset.label} ${preset.hex}`}
                        onClick={() => selectColor(preset.hex)}
                        className={`h-7 w-7 rounded-full border-2 transition hover:scale-110 ${
                          active ? 'border-white ring-2 ring-white/40 scale-105' : 'border-white/20'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      />
                    );
                  })}
                  <label
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-2 py-1 text-[11px] font-semibold cursor-pointer transition"
                    title="打开系统调色板"
                  >
                    <input
                      type="color"
                      value={bg}
                      onChange={(e) => selectColor(e.target.value)}
                      className="sr-only"
                    />
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-white/40"
                      style={{ backgroundColor: bg }}
                    />
                    <span>自定义</span>
                  </label>
                  <input
                    type="text"
                    maxLength={7}
                    value={hexDraft}
                    aria-label="十六进制色值"
                    onChange={(e) => {
                      const raw = e.target.value.toUpperCase();
                      setHexDraft(raw);
                      if (/^#[0-9A-F]{6}$/.test(raw)) setBg(raw);
                    }}
                    onBlur={() => setHexDraft(bg)}
                    className="w-[78px] rounded-xl bg-white/10 border border-white/20 px-2 py-1 text-[11px] font-mono text-white text-center"
                    placeholder="#F4A261"
                  />
                </div>
                {isLightColor(bg) && (
                  <p className="text-[11px] text-amber-200">
                    当前颜色较浅，白色文字可能看不清，建议选深一点的饱和色。
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold">姿势图片（单张 ≤ 2 MB，PNG / WebP / JPEG）</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {CHARACTER_POSES.map((pose) => {
                  const selected = poseFiles[pose];
                  return (
                    <button
                      key={pose}
                      type="button"
                      onClick={() => pickPose(pose)}
                      className={`rounded-xl px-2.5 py-2 border text-[11px] font-bold flex items-center justify-center gap-1 transition ${
                        selected
                          ? 'bg-emerald-400/20 border-emerald-300/60 text-emerald-100'
                          : 'bg-white/10 border-white/15 hover:bg-white/20 text-white/85'
                      }`}
                    >
                      <Upload className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {POSE_LABELS[pose]}
                        {pose === 'idle' ? '*' : ''}
                        {selected ? '（已选）' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={includeInAuto}
                onChange={(e) => setIncludeInAuto(e.target.checked)}
                className="w-4 h-4 accent-white"
              />
              允许该角色参与事件的「每次随机」轮换池
            </label>

            {error && <p role="alert" className="text-xs text-rose-300 font-semibold">{error}</p>}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleImport}
                className="px-4 py-2 rounded-xl bg-white text-slate-900 text-xs font-extrabold disabled:opacity-50"
              >
                {busy ? '导入中...' : '确认导入'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-white/20 text-white p-5 space-y-3 shadow-2xl">
            <h4 className="text-sm font-extrabold">删除自定义角色「{deleteDialog.char.zhName}」</h4>
            <p className="text-xs text-white/80">
              以下事件正在引用此角色，删除后将自动回退为「每次随机（auto）」：
            </p>
            <ul className="list-disc list-inside text-xs text-amber-200 space-y-1">
              {deleteDialog.referencedEvents.map((ev) => (
                <li key={ev.id}>{ev.name}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteDialog(null)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-extrabold"
              >
                回退为 auto 并删除
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
