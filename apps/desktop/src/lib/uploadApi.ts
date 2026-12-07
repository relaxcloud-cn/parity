import type { UploadedAttachment } from "../types/agui";
import { resolveBackendUrl } from "./backendUrl";

export const UPLOAD_ACCEPT = ".pdf,.ofd,.png,.jpg,.jpeg,.webp,.xml";

export async function uploadSingleFile(file: File): Promise<UploadedAttachment | null> {
  const resp = await fetch(`/api/uploads?filename=${encodeURIComponent(file.name)}`, {
    method: "POST",
    body: await file.arrayBuffer(),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as Partial<UploadedAttachment>;
  if (!data.path || !data.filename) return null;
  return {
    path: data.path,
    filename: data.filename,
    isImage: Boolean(data.isImage),
    url: resolveBackendUrl(data.url ?? `/api/artifacts/${data.path}`),
    ...(typeof data.sizeBytes === "number" ? { sizeBytes: data.sizeBytes } : {}),
  };
}

export async function uploadLocalFiles(files: File[] | FileList): Promise<UploadedAttachment[]> {
  const list = Array.from(files);
  if (list.length === 0) return [];
  const results = await Promise.all(list.map(uploadSingleFile));
  return results.filter((item): item is UploadedAttachment => item !== null);
}
