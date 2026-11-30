import supabase, { ensureSession } from "@/utils/supabase";

export const PROFILE_UPDATED_EVENT = "reversex:profile-updated";

export interface ProfileUpdatedDetail {
  userId: string;
  avatar_url?: string | null;
  display_name?: string | null;
}

export function notifyProfileUpdated(detail: ProfileUpdatedDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ProfileUpdatedDetail>(PROFILE_UPDATED_EVENT, { detail }));
}

const AVATAR_BUCKETS = ["profile-media", "avatars", "backgrounds", "recommendations"] as const;
const MAX_UPLOAD_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_STORAGE_BYTES = 5 * 1024 * 1024;
const MAX_DATA_URL_GIF_BYTES = 350 * 1024;

function isGifFile(file: File): boolean {
  return file.type === "image/gif" || /\.gif$/i.test(file.name);
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Не удалось прочитать изображение"));
      }
    };
    reader.onerror = () => reject(reader.error || new Error("Ошибка чтения файла"));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Не удалось декодировать изображение"));
    img.src = src;
  });
}

async function renderResizedJpeg(
  file: Blob,
  maxDimension: number,
  quality: number
): Promise<{ blob: Blob; dataUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const width = img.naturalWidth || img.width || maxDimension;
    const height = img.naturalHeight || img.height || maxDimension;
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas недоступен");
    }
    // Белая/тёмная подложка не нужна для фото, но сглаживание при уменьшении улучшает резкость
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("Ошибка сжатия изображения"))),
        "image/jpeg",
        quality
      );
    });

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    return { blob, dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function prepareAvatarPayload(file: File): Promise<{
  uploadBlob: Blob;
  ext: string;
  contentType: string;
  fallbackDataUrl: () => Promise<string>;
}> {
  if (file.size > MAX_UPLOAD_INPUT_BYTES) {
    throw new Error("Файл слишком большой (максимум 20 МБ)");
  }

  if (isGifFile(file)) {
    return {
      uploadBlob: file,
      ext: "gif",
      contentType: "image/gif",
      fallbackDataUrl: async () => {
        if (file.size <= MAX_DATA_URL_GIF_BYTES) {
          return readAsDataUrl(file);
        }
        // Крупный GIF нельзя положить в text-колонку целиком без Storage — сохраняем первый кадр как JPEG
        const { dataUrl } = await renderResizedJpeg(file, 256, 0.82);
        return dataUrl;
      },
    };
  }

  try {
    const { blob } = await renderResizedJpeg(file, 512, 0.88);
    return {
      uploadBlob: blob,
      ext: "jpg",
      contentType: "image/jpeg",
      fallbackDataUrl: async () => {
        const { dataUrl } = await renderResizedJpeg(file, 256, 0.8);
        return dataUrl;
      },
    };
  } catch {
    // Например SVG/редкий формат без canvas-рендера — пробуем загрузить исходный файл
    if (file.size > MAX_STORAGE_BYTES) {
      throw new Error("Неподдерживаемый или слишком большой файл (максимум 5 МБ)");
    }
    const rawExt = file.name.includes(".") ? file.name.split(".").pop() : "png";
    const ext = (rawExt || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
    return {
      uploadBlob: file,
      ext,
      contentType: file.type || `image/${ext === "jpg" ? "jpeg" : ext}`,
      fallbackDataUrl: () => readAsDataUrl(file),
    };
  }
}

export interface UploadAvatarResult {
  url: string;
  usedFallbackDataUrl: boolean;
}

/**
 * Надёжная загрузка аватара:
 * 1) Поддерживает любые форматы (JPG/PNG/WebP/HEIC/AVIF/GIF) за счёт авто-сжатия до 512px JPEG.
 * 2) Проверяет/поднимает сессию через ensureSession().
 * 3) Перебирает доступные Storage-бакеты Supabase.
 * 4) Если ни один Storage-бакет не принял файл (напр. RLS), сохраняет компактный JPEG Data URL,
 *    чтобы аватар всё равно загрузился и отображался на сайте.
 */
export async function uploadAvatarResilient(userId: string, file: File): Promise<UploadAvatarResult> {
  await ensureSession();
  const payload = await prepareAvatarPayload(file);
  const rand = Math.random().toString(36).slice(2, 8);
  const uniqueName = `avatar-${Date.now()}-${rand}.${payload.ext}`;

  let lastError: unknown = null;

  for (const bucket of AVATAR_BUCKETS) {
    // В bucket `recommendations` папка первого уровня не обязательна, но `${userId}/...` работает везде,
    // где политика проверяет `(storage.foldername(name))[1] = auth.uid()::text`.
    const path = `${userId}/${uniqueName}`;
    try {
      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(path, payload.uploadBlob, {
          cacheControl: "3600",
          contentType: payload.contentType,
          upsert: false,
        });

      if (uploadError) {
        lastError = uploadError;
        continue;
      }

      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      if (data?.publicUrl) {
        return { url: data.publicUrl, usedFallbackDataUrl: false };
      }
    } catch (err) {
      lastError = err;
    }
  }

  console.warn("Supabase Storage buckets rejected avatar upload, falling back to inline data URL:", lastError);
  const dataUrl = await payload.fallbackDataUrl();
  return { url: dataUrl, usedFallbackDataUrl: true };
}
