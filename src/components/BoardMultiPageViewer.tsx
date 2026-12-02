import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, PenTool, Plus, Send, Trash2, ZoomIn } from 'lucide-react';
import type { BoardDrawingStroke, BoardExercise, BoardPage } from '../types/classroom';
import { BoardDrawingOverlay } from './BoardDrawingOverlay';

export const getNormalizedBoardPages = (exercise: BoardExercise): BoardPage[] => {
  if (Array.isArray(exercise.pages) && exercise.pages.length > 0) {
    return exercise.pages;
  }
  return [
    {
      id: exercise.id,
      title: exercise.title,
      imageData: exercise.imageData,
      postedAt: exercise.postedAt,
    },
  ];
};

interface BoardMultiPageViewerProps {
  exercise: BoardExercise;
  isTeacher: boolean;
  maxImageHeightClass?: string;
  accentTextClass?: string;
  imageBorderClass?: string;
  captionPrefix?: string;
  onTeacherSelectPage?: (pageIndex: number) => void;
  onTeacherRemovePage?: (pageIndex: number) => void;
  onTeacherAddPage?: () => void;
  canAnnotateFullscreen?: boolean;
  studentDrawingsByPage?: Record<string, BoardDrawingStroke[]>;
  onStudentSubmitAnnotatedPage?: (
    page: BoardPage,
    pageIndex: number,
    mergedDrawings: BoardDrawingStroke[]
  ) => void;
  submittingAnnotatedPage?: boolean;
  onZoomPage: (
    pages: BoardPage[],
    pageIndex: number,
    captionPrefix?: string,
    startInDrawMode?: boolean
  ) => void;
}

export const BoardMultiPageViewer: React.FC<BoardMultiPageViewerProps> = ({
  exercise,
  isTeacher,
  maxImageHeightClass = 'max-h-72 sm:max-h-80',
  accentTextClass = 'text-[#38BDF8]',
  imageBorderClass = 'border-[#26334D] hover:border-[#38BDF8]/70',
  captionPrefix,
  onTeacherSelectPage,
  onTeacherRemovePage,
  onTeacherAddPage,
  canAnnotateFullscreen = false,
  studentDrawingsByPage,
  onStudentSubmitAnnotatedPage,
  submittingAnnotatedPage = false,
  onZoomPage,
}) => {
  const pages = useMemo(() => getNormalizedBoardPages(exercise), [exercise]);
  const teacherPageIdx = Math.max(
    0,
    Math.min(
      pages.length - 1,
      typeof exercise.activePageIndex === 'number' ? exercise.activePageIndex : 0
    )
  );

  const [studentPageIdx, setStudentPageIdx] = useState<number>(teacherPageIdx);

  // Keep student synchronized whenever the teacher switches page, adds a page, or replaces the board
  useEffect(() => {
    setStudentPageIdx(teacherPageIdx);
  }, [teacherPageIdx, exercise.id, pages.length]);

  const displayedIdx = isTeacher
    ? teacherPageIdx
    : Math.max(0, Math.min(pages.length - 1, studentPageIdx));
  const currentPage = pages[displayedIdx] || pages[0];
  const hasMultiplePages = pages.length > 1;
  const studentOutOfSync = !isTeacher && hasMultiplePages && displayedIdx !== teacherPageIdx;
  const currentDrawings = currentPage?.drawings ?? [];
  const studentOwnDrawings =
    !isTeacher && currentPage && studentDrawingsByPage
      ? (studentDrawingsByPage[`${currentPage.id}-${displayedIdx}`] ?? [])
      : [];
  const combinedDrawings =
    studentOwnDrawings.length > 0
      ? [...currentDrawings, ...studentOwnDrawings]
      : currentDrawings;

  const goToPage = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(pages.length - 1, nextIdx));
    if (isTeacher) {
      onTeacherSelectPage?.(clamped);
    } else {
      setStudentPageIdx(clamped);
    }
  };

  if (!currentPage) return null;

  const zoomCaption = captionPrefix
    ? `${captionPrefix} · ${currentPage.title}`
    : currentPage.title;

  return (
    <div className="space-y-2">
      {/* Page Title & Quick Navigation Row */}
      <div
        data-no-board-swipe="true"
        className="flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {hasMultiplePages && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#0284C7]/20 border border-[#38BDF8]/40 text-[11px] font-bold text-[#BAE6FD] shrink-0 tabular-nums">
              Page {displayedIdx + 1}/{pages.length}
            </span>
          )}
          <span className={`font-semibold truncate ${accentTextClass}`}>
            {currentPage.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {studentOutOfSync && (
            <button
              type="button"
              onClick={() => setStudentPageIdx(teacherPageIdx)}
              className="px-2 py-1 rounded-lg bg-[#0284C7]/25 hover:bg-[#0284C7]/40 border border-[#38BDF8]/50 text-[11px] font-bold text-[#E0F2FE] cursor-pointer"
              title="Revenir sur la page affichée par le professeur"
            >
              Prof : p.{teacherPageIdx + 1}
            </button>
          )}

          {hasMultiplePages && (
            <div className="inline-flex items-center rounded-lg bg-[#0B1120] border border-[#334155] p-0.5">
              <button
                type="button"
                onClick={() => goToPage(displayedIdx - 1)}
                disabled={displayedIdx <= 0}
                aria-label="Page précédente"
                className="p-1 rounded-md text-[#CBD5E1] hover:bg-[#1E293B] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-[11px] font-mono font-bold text-[#E2E8F0] tabular-nums">
                {displayedIdx + 1}/{pages.length}
              </span>
              <button
                type="button"
                onClick={() => goToPage(displayedIdx + 1)}
                disabled={displayedIdx >= pages.length - 1}
                aria-label="Page suivante"
                className="p-1 rounded-md text-[#CBD5E1] hover:bg-[#1E293B] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {canAnnotateFullscreen && (
            <button
              type="button"
              onClick={() => onZoomPage(pages, displayedIdx, captionPrefix, true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#059669]/20 hover:bg-[#059669]/35 border border-[#34D399]/50 text-[#A7F3D0] font-bold cursor-pointer"
              title="Ouvrir en plein écran pour dessiner des flèches ou annotations à main levée"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>
                Annoter{combinedDrawings.length > 0 ? ` (${combinedDrawings.length})` : ''}
              </span>
            </button>
          )}

          {!isTeacher && studentOwnDrawings.length > 0 && onStudentSubmitAnnotatedPage && (
            <button
              type="button"
              disabled={submittingAnnotatedPage}
              onClick={() =>
                onStudentSubmitAnnotatedPage(currentPage, displayedIdx, combinedDrawings)
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-bold shadow cursor-pointer"
              title="Envoyer cette page annotée au professeur"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {submittingAnnotatedPage
                  ? 'Envoi…'
                  : `Envoyer au prof (${studentOwnDrawings.length})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onZoomPage(pages, displayedIdx, captionPrefix, false)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] hover:border-[#38BDF8] text-[#CBD5E1] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
            <span>Agrandir</span>
          </button>
        </div>
      </div>

      {/* Active Page Image */}
      <div className="relative group">
        <button
          type="button"
          onClick={() => onZoomPage(pages, displayedIdx, captionPrefix, false)}
          aria-label={`Agrandir ${zoomCaption}`}
          className={`w-full rounded-xl overflow-hidden bg-[#0B1120] border transition-colors cursor-zoom-in flex items-center justify-center ${imageBorderClass} ${maxImageHeightClass}`}
        >
          <BoardDrawingOverlay
            drawings={combinedDrawings}
            interactive={false}
            className="inline-block max-w-full"
          >
            <img
              src={currentPage.imageData}
              alt={currentPage.title}
              className={`${maxImageHeightClass} max-w-full w-auto object-contain block`}
            />
          </BoardDrawingOverlay>
        </button>

        {hasMultiplePages && (
          <>
            <button
              type="button"
              data-no-board-swipe="true"
              onClick={(e) => {
                e.stopPropagation();
                goToPage(displayedIdx - 1);
              }}
              disabled={displayedIdx <= 0}
              aria-label="Image précédente"
              className="absolute left-2 top-1/2 -translate-y-1/2 z-30 p-1.5 rounded-full bg-[#0B1120]/80 hover:bg-[#0284C7] border border-[#334155] text-white shadow-lg opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 disabled:opacity-0 transition-opacity cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-no-board-swipe="true"
              onClick={(e) => {
                e.stopPropagation();
                goToPage(displayedIdx + 1);
              }}
              disabled={displayedIdx >= pages.length - 1}
              aria-label="Image suivante"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-30 p-1.5 rounded-full bg-[#0B1120]/80 hover:bg-[#0284C7] border border-[#334155] text-white shadow-lg opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 disabled:opacity-0 transition-opacity cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* Visual Thumbnail / Page Switcher Strip */}
      {(hasMultiplePages || (isTeacher && onTeacherAddPage)) && (
        <div
          data-no-board-swipe="true"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5"
        >
          {pages.map((pg, idx) => {
            const active = idx === displayedIdx;
            const isTeachersCurrent = !isTeacher && idx === teacherPageIdx && hasMultiplePages;
            return (
              <div
                key={pg.id}
                className={`relative inline-flex items-center gap-1.5 rounded-lg border p-1 pr-2 shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0C4A6E]/60 border-[#38BDF8] text-white'
                    : 'bg-[#0B1120] border-[#26334D] hover:border-[#475569] text-[#CBD5E1]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => goToPage(idx)}
                  className="inline-flex items-center gap-1.5 text-left cursor-pointer"
                  title={pg.title}
                >
                  <img
                    src={pg.imageData}
                    alt={pg.title}
                    className="w-8 h-8 rounded object-cover bg-[#060B18] border border-[#334155] shrink-0"
                  />
                  <div className="leading-tight max-w-[92px]">
                    <div className="text-[11px] font-bold flex items-center gap-1">
                      <span>p.{idx + 1}</span>
                      {isTeachersCurrent && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#38BDF8]"
                          title="Page affichée par le professeur"
                        />
                      )}
                    </div>
                    <div className="text-[10px] text-[#94A3B8] truncate">{pg.title}</div>
                  </div>
                </button>
                {isTeacher && onTeacherRemovePage && hasMultiplePages && (
                  <button
                    type="button"
                    onClick={() => onTeacherRemovePage(idx)}
                    title={`Retirer la page ${idx + 1}`}
                    aria-label={`Retirer la page ${idx + 1}`}
                    className="p-1 rounded hover:bg-[#7F1D1D]/70 text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {isTeacher && onTeacherAddPage && pages.length < 15 && (
            <button
              type="button"
              onClick={onTeacherAddPage}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-dashed border-[#38BDF8]/50 bg-[#0B1120] hover:bg-[#0C4A6E]/35 text-[11px] font-bold text-[#BAE6FD] shrink-0 cursor-pointer"
              title="Ajouter une nouvelle image ou page au tableau"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Page</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
