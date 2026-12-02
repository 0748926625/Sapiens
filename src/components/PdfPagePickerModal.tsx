import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { Check, FileText, Loader2, Plus, RefreshCw, X } from 'lucide-react';

export interface RenderedPdfBoardPage {
  pageNumber: number;
  title: string;
  imageData: string;
}

interface PdfPagePickerModalProps {
  open: boolean;
  file: File | null;
  baseTitle: string;
  existingBoardPageCount: number;
  defaultAppend: boolean;
  maxBoardPages?: number;
  onClose: () => void;
  onConfirmPages: (pages: RenderedPdfBoardPage[], append: boolean) => void;
}

const parsePageRangeInput = (
  input: string,
  totalPages: number,
  maxSelect: number
): number[] => {
  const chosen = new Set<number>();
  const parts = input.split(/[,;]+/);
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const rangeMatch = /^(\d+)\s*[-–]\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const a = Math.max(1, Math.min(totalPages, Number(rangeMatch[1])));
      const b = Math.max(1, Math.min(totalPages, Number(rangeMatch[2])));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let p = start; p <= end; p += 1) {
        chosen.add(p);
        if (chosen.size >= maxSelect) break;
      }
    } else {
      const n = Number(part);
      if (Number.isInteger(n) && n >= 1 && n <= totalPages) {
        chosen.add(n);
      }
    }
    if (chosen.size >= maxSelect) break;
  }
  return Array.from(chosen).sort((a, b) => a - b);
};

export const PdfPagePickerModal: React.FC<PdfPagePickerModalProps> = ({
  open,
  file,
  baseTitle,
  existingBoardPageCount,
  defaultAppend,
  maxBoardPages = 15,
  onClose,
  onConfirmPages,
}) => {
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [rangeText, setRangeText] = useState('1');
  const [appendMode, setAppendMode] = useState(defaultAppend);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [renderingSelection, setRenderingSelection] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const maxAllowedForChoice = appendMode
    ? Math.max(1, maxBoardPages - existingBoardPageCount)
    : maxBoardPages;

  useEffect(() => {
    setAppendMode(defaultAppend && existingBoardPageCount > 0 && existingBoardPageCount < maxBoardPages);
  }, [defaultAppend, existingBoardPageCount, maxBoardPages, open]);

  useEffect(() => {
    if (!open || !file) {
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
      setTotalPages(0);
      setThumbnails({});
      setSelectedPages([]);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    setLoadingPdf(true);
    setErrorMsg(null);
    setThumbnails({});
    setTotalPages(0);
    setSelectedPages([1]);
    setRangeText('1');

    const load = async () => {
      try {
        const [pdfjsLib, workerMod, buffer] = await Promise.all([
          import('pdfjs-dist/legacy/build/pdf.mjs'),
          import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
          file.arrayBuffer(),
        ]);
        if (cancelled) return;
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
        const task = pdfjsLib.getDocument({ data: buffer });
        loadingTaskRef.current = task;
        const doc = await task.promise;
        if (cancelled) {
          void task.destroy();
          return;
        }
        pdfDocRef.current = doc;
        setTotalPages(doc.numPages);
        setSelectedPages(doc.numPages >= 1 ? [1] : []);
        setLoadingPdf(false);

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Render preview thumbnails progressively (up to 60 pages directly; remaining on demand)
        const previewLimit = Math.min(doc.numPages, 60);
        for (let pageNum = 1; pageNum <= previewLimit; pageNum += 1) {
          if (cancelled) break;
          const page = await doc.getPage(pageNum);
          if (cancelled) break;
          const baseVp = page.getViewport({ scale: 1 });
          const targetW = 220;
          const scale = Math.min(1.2, targetW / Math.max(1, baseVp.width));
          const vp = page.getViewport({ scale });
          canvas.width = Math.max(1, Math.round(vp.width));
          canvas.height = Math.max(1, Math.round(vp.height));
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          if (cancelled) break;
          const thumbUrl = canvas.toDataURL('image/jpeg', 0.72);
          setThumbnails((prev) => ({ ...prev, [pageNum]: thumbUrl }));
        }
      } catch (err) {
        if (!cancelled) {
          setLoadingPdf(false);
          setErrorMsg(
            err instanceof Error
              ? `Impossible d’ouvrir ce PDF : ${err.message}`
              : 'Impossible de lire ce fichier PDF.'
          );
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
    };
  }, [open, file]);

  if (!open || !file) return null;

  const togglePage = (pageNum: number) => {
    setErrorMsg(null);
    setSelectedPages((prev) => {
      if (prev.includes(pageNum)) {
        return prev.filter((p) => p !== pageNum);
      }
      if (prev.length >= maxAllowedForChoice) {
        setErrorMsg(
          `Maximum ${maxAllowedForChoice} page(s) possible(s) avec le mode choisi (limite ${maxBoardPages} pages au tableau).`
        );
        return prev;
      }
      return [...prev, pageNum].sort((a, b) => a - b);
    });
  };

  const applyRangeSelection = () => {
    setErrorMsg(null);
    const parsed = parsePageRangeInput(rangeText, totalPages, maxAllowedForChoice);
    if (parsed.length === 0) {
      setErrorMsg(`Indiquez des numéros entre 1 et ${totalPages} (ex. : 1, 3-5).`);
      return;
    }
    setSelectedPages(parsed);
  };

  const selectFirstPages = () => {
    setErrorMsg(null);
    const count = Math.min(totalPages, maxAllowedForChoice);
    const list = Array.from({ length: count }, (_, i) => i + 1);
    setSelectedPages(list);
    setRangeText(count > 1 ? `1-${count}` : '1');
  };

  const handleConfirm = async () => {
    const doc = pdfDocRef.current;
    if (!doc || selectedPages.length === 0) return;

    const ordered = [...selectedPages].sort((a, b) => a - b).slice(0, maxAllowedForChoice);
    setRenderingSelection(true);
    setErrorMsg(null);

    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponible');

      const out: RenderedPdfBoardPage[] = [];
      const cleanBase = baseTitle.trim() || file.name.replace(/\.pdf$/i, '').slice(0, 60);

      for (const pageNum of ordered) {
        const page = await doc.getPage(pageNum);
        const baseVp = page.getViewport({ scale: 1 });
        const maxSide = 1450;
        const scale = Math.min(
          2.2,
          maxSide / Math.max(1, baseVp.width, baseVp.height)
        );
        const vp = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;

        let imageData = canvas.toDataURL('image/jpeg', 0.85);
        if (imageData.length > 1_100_000) {
          imageData = canvas.toDataURL('image/jpeg', 0.72);
        }
        out.push({
          pageNumber: pageNum,
          title: ordered.length > 1 ? `${cleanBase} · p.${pageNum}` : `${cleanBase} (p.${pageNum})`,
          imageData,
        });
      }

      onConfirmPages(out, appendMode);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erreur lors du rendu des pages PDF.'
      );
    } finally {
      setRenderingSelection(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sélectionner des pages du PDF pour le tableau"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0F172A] border border-[#334155] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#26334D] bg-[#0B1120]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0284C7]/20 border border-[#38BDF8]/40 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-[#F8FAFC] truncate">
                Charger des pages du PDF au tableau
              </h3>
              <p className="text-[11px] text-[#94A3B8] truncate">
                {file.name}
                {totalPages > 0 ? ` · ${totalPages} page${totalPages > 1 ? 's' : ''}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selection & Mode Bar */}
        <div className="px-4 py-2.5 border-b border-[#26334D] bg-[#111A2E] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={rangeText}
              onChange={(e) => setRangeText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyRangeSelection();
                }
              }}
              placeholder="Ex. 1, 3-5"
              className="w-32 px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-white"
            />
            <button
              type="button"
              disabled={totalPages === 0}
              onClick={applyRangeSelection}
              className="px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#BAE6FD] font-semibold cursor-pointer"
            >
              Appliquer
            </button>
            <button
              type="button"
              disabled={totalPages === 0}
              onClick={selectFirstPages}
              className="px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] text-[#CBD5E1] font-medium cursor-pointer"
            >
              Tout ({Math.min(totalPages, maxAllowedForChoice)})
            </button>
            <button
              type="button"
              onClick={() => setSelectedPages([])}
              className="px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] text-[#94A3B8] font-medium cursor-pointer"
            >
              Aucune
            </button>
          </div>

          {existingBoardPageCount > 0 && (
            <div className="inline-flex items-center rounded-lg bg-[#0B1120] border border-[#334155] p-0.5 text-[11px]">
              <button
                type="button"
                disabled={existingBoardPageCount >= maxBoardPages}
                onClick={() => setAppendMode(true)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-bold cursor-pointer disabled:opacity-40 ${
                  appendMode ? 'bg-[#0284C7] text-white' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>Ajouter (p.{existingBoardPageCount + 1}+)</span>
              </button>
              <button
                type="button"
                onClick={() => setAppendMode(false)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-bold cursor-pointer ${
                  !appendMode ? 'bg-[#1E293B] text-white' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <RefreshCw className="w-3 h-3" />
                <span>Remplacer</span>
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mx-4 mt-2.5 px-3 py-2 rounded-xl bg-[#7F1D1D]/40 border border-[#EF4444]/50 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        {/* Pages Thumbnail Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {loadingPdf ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#94A3B8]">
              <Loader2 className="w-6 h-6 animate-spin text-[#38BDF8]" />
              <span>Lecture du PDF en cours…</span>
            </div>
          ) : totalPages === 0 ? (
            <p className="py-12 text-center text-xs text-[#94A3B8]">
              Aucune page détectée dans ce document PDF.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
                const isSelected = selectedPages.includes(pageNum);
                const thumb = thumbnails[pageNum];
                return (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => togglePage(pageNum)}
                    className={`group relative rounded-xl border p-2 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#0C4A6E]/45 border-[#38BDF8] ring-2 ring-[#38BDF8]/40'
                        : 'bg-[#0B1120] border-[#26334D] hover:border-[#475569]'
                    }`}
                  >
                    <div className="aspect-[3/4] w-full rounded-lg overflow-hidden bg-[#1E293B] flex items-center justify-center mb-1.5">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={`Page ${pageNum}`}
                          className="w-full h-full object-contain bg-white"
                        />
                      ) : (
                        <span className="text-[11px] font-mono text-[#94A3B8]">
                          Page {pageNum}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#E2E8F0]">Page {pageNum}</span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                          isSelected
                            ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                            : 'bg-[#111A2E] border-[#334155] text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#26334D] bg-[#0B1120] flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[#94A3B8]">
            {selectedPages.length} page{selectedPages.length > 1 ? 's' : ''} sélectionnée
            {selectedPages.length > 1 ? 's' : ''} (max {maxAllowedForChoice})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={selectedPages.length === 0 || renderingSelection}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-45 text-xs font-bold text-white cursor-pointer disabled:cursor-not-allowed"
            >
              {renderingSelection ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Préparation…</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    Publier {selectedPages.length} page{selectedPages.length > 1 ? 's' : ''} au
                    tableau
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
