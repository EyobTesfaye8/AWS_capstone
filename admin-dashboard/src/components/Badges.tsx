import { STATUS_META, getCropMeta, getDocumentTypeMeta } from '../constants/domain';
import type { CropCategory, DocumentType, ProcessingStatus } from '../types/rag';

export function StatusBadge({ status }: { status: ProcessingStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

export function CropBadge({ crop }: { crop: CropCategory }) {
  const meta = getCropMeta(crop);
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${meta.badgeBg} ${meta.badgeText}`}
    >
      {meta.label}
    </span>
  );
}

export function DocTypeBadge({ type }: { type: DocumentType }) {
  const meta = getDocumentTypeMeta(type);
  return (
    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
      {meta.label}
    </span>
  );
}
