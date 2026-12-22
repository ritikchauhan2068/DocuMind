import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type { DocumentPage, DocumentRecord, KnowledgeBase } from '../../types/documents';
import { formatBytes, formatDateTime } from '../../utils/format';

interface DocumentLibraryProps {
  documents: DocumentRecord[];
  knowledgeBases: KnowledgeBase[];
  selectedKbId: string;
  onUpload: (file: File, kbId: string) => Promise<void>;
  onDelete: (docId: string) => Promise<void>;
  onPreview: (doc: DocumentRecord) => Promise<void>;
  uploadingStatus: Record<string, string>;
}

const ACCEPTED_EXTS = ['.pdf', '.docx', '.txt', '.md'];
const MAX_SIZE_BYTES = 50 * 1024 * 1024;

export const DocumentLibrary: React.FC<DocumentLibraryProps> = ({
  documents,
  knowledgeBases,
  selectedKbId,
  onUpload,
  onDelete,
  onPreview,
  uploadingStatus,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [targetKb, setTargetKb] = useState(selectedKbId || 'default');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    for (const file of Array.from(fileList)) {
      const lower = file.name.toLowerCase();
      const validExt = ACCEPTED_EXTS.some((ext) => lower.endsWith(ext));
      if (!validExt) {
        setUploadError(`Unsupported format: ${file.name}. Allowed: PDF, DOCX, TXT.`);
        continue;
      }
      if (file.size > MAX_SIZE_BYTES) {
        setUploadError(`File exceeds 50 MB limit: ${file.name}.`);
        continue;
      }
      try {
        await onUpload(file, targetKb);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Upload failed.');
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-text">Documents</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Upload PDF, DOCX, or TXT files for chunking, embedding, and FAISS vector indexing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-text-muted">Target KB</span>
          <select
            value={targetKb}
            onChange={(e) => setTargetKb(e.target.value)}
            className="bg-surface border border-border rounded-md px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-accent/60"
          >
            {knowledgeBases.map((kb) => (
              <option key={kb.id} value={kb.id}>
                {kb.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Drag-and-drop uploader */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileRef.current?.click()}
        className={clsx(
          'rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors',
          dragActive
            ? 'border-accent bg-accent-dim'
            : 'border-border-strong bg-surface hover:border-accent/50 hover:bg-surface-2/60',
        )}
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md"
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="w-10 h-10 rounded-lg bg-surface-2 border border-border flex items-center justify-center mx-auto mb-3 text-accent">
          <Upload className="w-5 h-5" />
        </div>
        <div className="text-sm font-medium text-text">
          Drop documents here, or click to browse
        </div>
        <div className="text-xs text-text-muted mt-1">
          Supports PDF, DOCX, TXT · Max 50 MB per file · Real server-side indexing
        </div>
      </div>

      {uploadError && (
        <div className="rounded-lg border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{uploadError}</span>
          <button onClick={() => setUploadError(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active upload queue */}
      {Object.keys(uploadingStatus).length > 0 && (
        <div className="space-y-2">
          {Object.entries(uploadingStatus).map(([name, stage]) => (
            <div
              key={name}
              className="rounded-lg border border-accent/35 bg-accent-dim px-3.5 py-2.5 flex items-center justify-between text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
                <span className="text-text font-medium truncate">{name}</span>
              </div>
              <span className="font-mono text-[10px] uppercase text-accent shrink-0">{stage}</span>
            </div>
          ))}
        </div>
      )}

      {/* Document table */}
      <div className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-2 border-b border-border text-[10px] font-mono uppercase tracking-wider text-text-muted">
              <tr>
                <th className="py-2.5 px-4">File</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Pages</th>
                <th className="py-2.5 px-3">Chunks</th>
                <th className="py-2.5 px-3">Embedding Model</th>
                <th className="py-2.5 px-3">Uploaded</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {documents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-text-muted">
                    No documents indexed yet. Upload a PDF, DOCX, or TXT file above.
                  </td>
                </tr>
              ) : (
                documents.map((doc) => {
                  const status = doc.status;
                  return (
                    <tr key={doc.id} className="hover:bg-surface-2/50 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-accent shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium text-text truncate max-w-[260px]">
                              {doc.filename}
                            </div>
                            <div className="text-[10px] font-mono text-text-muted">
                              {formatBytes(doc.size_bytes)} · {doc.id.slice(0, 8)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-text-muted">
                        {doc.file_type}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-text">{doc.pages}</td>
                      <td className="py-2.5 px-3 font-mono text-text">{doc.chunks}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-text-muted">
                        {doc.embedding_model || 'gemini-embedding-001'}
                      </td>
                      <td className="py-2.5 px-3 text-text-muted whitespace-nowrap">
                        {formatDateTime(doc.uploaded_at)}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusPill status={status} />
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => void onPreview(doc)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] text-text-muted hover:text-text hover:bg-surface-3 mr-1.5"
                          title="Preview document text"
                        >
                          <Eye className="w-3 h-3" /> Preview
                        </button>
                        <button
                          onClick={() => void onDelete(doc.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] text-text-muted hover:text-error hover:border-error/40"
                          title="Delete document and remove vectors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const StatusPill: React.FC<{ status: string }> = ({ status }) => {
  const s = status.toUpperCase();
  const isOk = s === 'READY';
  const isErr = s === 'FAILED';
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-medium',
        isOk && 'border-success/35 bg-success/10 text-success',
        isErr && 'border-error/35 bg-error/10 text-error',
        !isOk && !isErr && 'border-accent/35 bg-accent-dim text-accent',
      )}
    >
      {isOk ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : isErr ? (
        <XCircle className="w-3 h-3" />
      ) : (
        <Loader2 className="w-3 h-3 animate-spin" />
      )}
      {s}
    </span>
  );
};

interface DocumentPreviewModalProps {
  open: boolean;
  filename: string;
  pages: DocumentPage[];
  loading: boolean;
  highlightPage?: number | null;
  highlightExcerpt?: string | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  open,
  filename,
  pages,
  loading,
  highlightPage,
  highlightExcerpt,
  onClose,
}) => {
  if (!open) return null;

  const renderPageText = (text: string, pageNum: number) => {
    if (!highlightExcerpt || (highlightPage && pageNum !== highlightPage)) {
      return text;
    }
    const needle = highlightExcerpt.trim().slice(0, 120);
    if (!needle) return text;
    const idx = text.toLowerCase().indexOf(needle.toLowerCase().slice(0, 60));
    if (idx === -1) return text;
    const matchLen = Math.min(highlightExcerpt.length, text.length - idx);
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-accent/25 text-text rounded px-0.5 border border-accent/40">
          {text.slice(idx, idx + matchLen)}
        </mark>
        {text.slice(idx + matchLen)}
      </>
    );
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/70" onClick={onClose} />
      <div className="relative w-full max-w-3xl max-h-[85vh] rounded-xl border border-border-strong bg-surface shadow-2xl flex flex-col overflow-hidden">
        <div className="h-14 px-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-accent shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-text truncate">{filename}</div>
              {highlightPage != null && (
                <div className="text-[10px] font-mono text-accent">
                  Highlighting citation on Page {highlightPage}
                </div>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-2"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-text-muted font-mono">
              <Loader2 className="w-4 h-4 animate-spin text-accent" /> Loading document text...
            </div>
          ) : pages.length === 0 ? (
            <div className="py-12 text-center text-xs text-text-muted">No extractable text found.</div>
          ) : (
            pages.map((p) => {
              const isHighlighted = highlightPage === p.page;
              return (
                <div
                  key={p.page}
                  className={clsx(
                    'rounded-lg border p-4',
                    isHighlighted
                      ? 'border-accent/60 bg-accent-dim/30'
                      : 'border-border bg-bg/60',
                  )}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-text-muted mb-2 pb-1.5 border-b border-border/60">
                    <span>Page {p.page}</span>
                    {isHighlighted && <span className="text-accent">Referenced Source</span>}
                  </div>
                  <div className="text-xs text-text leading-relaxed whitespace-pre-wrap font-sans">
                    {renderPageText(p.text, p.page)}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
