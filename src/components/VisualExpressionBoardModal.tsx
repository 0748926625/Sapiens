import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  FilePlus2,
  Home,
  Monitor,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  VisualBoardTheme,
  VisualExpressionFactor,
  VisualExpressionTerm,
  VisualSymbolId,
} from '../types/classroom';
import {
  ALL_VISUAL_SYMBOL_IDS,
  ChalkVisualIcon,
  VISUAL_SYMBOL_META,
} from './ChalkVisualIcon';
import {
  buildVisualPresets,
  mathTok,
  nextVisualId,
  renderVisualExpressionToDataUrl,
  symTok,
} from '../utils/visualExpressionRenderer';

interface VisualExpressionBoardModalProps {
  open: boolean;
  targetSummaryLabel: string;
  hasExistingBoard: boolean;
  onClose: () => void;
  onPublishToBoard: (imageDataUrl: string, title: string, append: boolean) => void;
}

const MATH_CHIPS = ['x', 'y', 'a', 'b', '2', '3', '4', '5'];

export const VisualExpressionBoardModal: React.FC<VisualExpressionBoardModalProps> = ({
  open,
  targetSummaryLabel,
  hasExistingBoard,
  onClose,
  onPublishToBoard,
}) => {
  const presets = useMemo(() => buildVisualPresets(), []);
  const [title, setTitle] = useState(presets[0].title);
  const [subtitle, setSubtitle] = useState(presets[0].subtitle);
  const [theme, setTheme] = useState<VisualBoardTheme>('slate');
  const [terms, setTerms] = useState<VisualExpressionTerm[]>(() => presets[0].terms);
  const [selectedTarget, setSelectedTarget] = useState<{
    termId: string;
    factorId: string;
  } | null>(null);
  const [customMathDraft, setCustomMathDraft] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');

  // Keep selectedTarget pointing at a valid factor
  useEffect(() => {
    if (terms.length === 0) {
      setSelectedTarget(null);
      return;
    }
    const foundTerm = selectedTarget
      ? terms.find((t) => t.id === selectedTarget.termId)
      : undefined;
    const foundFactor = foundTerm?.factors.find((f) => f.id === selectedTarget?.factorId);
    if (!foundTerm || !foundFactor) {
      const firstTerm = terms[0];
      const firstFactor = firstTerm.factors[0];
      if (firstFactor) {
        setSelectedTarget({ termId: firstTerm.id, factorId: firstFactor.id });
      }
    }
  }, [terms, selectedTarget]);

  // Live canvas preview
  useEffect(() => {
    if (!open) return;
    const dataUrl = renderVisualExpressionToDataUrl({
      title,
      subtitle,
      terms,
      theme,
    });
    setPreviewDataUrl(dataUrl);
  }, [open, title, subtitle, terms, theme]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const applyPreset = (presetId: string) => {
    const freshPresets = buildVisualPresets();
    const chosen = freshPresets.find((p) => p.id === presetId);
    if (!chosen) return;
    setTitle(chosen.title);
    setSubtitle(chosen.subtitle);
    setTerms(chosen.terms);
    if (chosen.terms[0]?.factors[0]) {
      setSelectedTarget({
        termId: chosen.terms[0].id,
        factorId: chosen.terms[0].factors[0].id,
      });
    }
  };

  const addTerm = (sign: '+' | '-') => {
    const newFactor: VisualExpressionFactor = {
      id: nextVisualId('f'),
      wrappedInParens: false,
      showTimesBefore: false,
      innerOp: 'none',
      items: [symTok('house-blue')],
    };
    const newTerm: VisualExpressionTerm = {
      id: nextVisualId('t'),
      sign,
      factors: [newFactor],
    };
    setTerms((prev) => [...prev.slice(0, 5), newTerm]);
    setSelectedTarget({ termId: newTerm.id, factorId: newFactor.id });
  };

  const removeTerm = (termId: string) => {
    setTerms((prev) => (prev.length <= 1 ? prev : prev.filter((t) => t.id !== termId)));
  };

  const toggleTermSign = (termId: string) => {
    setTerms((prev) =>
      prev.map((t) => (t.id === termId ? { ...t, sign: t.sign === '+' ? '-' : '+' } : t))
    );
  };

  const addFactorToTerm = (termId: string) => {
    const newFactor: VisualExpressionFactor = {
      id: nextVisualId('f'),
      wrappedInParens: true,
      showTimesBefore: true,
      innerOp: 'none',
      items: [symTok('house-yellow')],
    };
    setTerms((prev) =>
      prev.map((t) =>
        t.id === termId && t.factors.length < 6
          ? { ...t, factors: [...t.factors, newFactor] }
          : t
      )
    );
    setSelectedTarget({ termId, factorId: newFactor.id });
  };

  const removeFactor = (termId: string, factorId: string) => {
    setTerms((prev) =>
      prev.map((t) => {
        if (t.id !== termId || t.factors.length <= 1) return t;
        return { ...t, factors: t.factors.filter((f) => f.id !== factorId) };
      })
    );
  };

  const updateFactor = (
    termId: string,
    factorId: string,
    updater: (f: VisualExpressionFactor) => VisualExpressionFactor
  ) => {
    setTerms((prev) =>
      prev.map((t) =>
        t.id !== termId
          ? t
          : {
              ...t,
              factors: t.factors.map((f) => (f.id === factorId ? updater(f) : f)),
            }
      )
    );
  };

  const appendSymbolToSelected = (symbol: VisualSymbolId) => {
    if (!selectedTarget) return;
    updateFactor(selectedTarget.termId, selectedTarget.factorId, (f) => {
      if (f.items.length >= 8) return f;
      return { ...f, items: [...f.items, symTok(symbol)] };
    });
  };

  const appendMathToSelected = (text: string) => {
    const clean = text.trim().slice(0, 12);
    if (!clean || !selectedTarget) return;
    updateFactor(selectedTarget.termId, selectedTarget.factorId, (f) => {
      if (f.items.length >= 8) return f;
      return { ...f, items: [...f.items, mathTok(clean)] };
    });
  };

  const removeItemFromFactor = (termId: string, factorId: string, itemId: string) => {
    updateFactor(termId, factorId, (f) => {
      if (f.items.length <= 1) return f;
      return { ...f, items: f.items.filter((it) => it.id !== itemId) };
    });
  };

  const handlePublish = (append: boolean) => {
    const img = renderVisualExpressionToDataUrl({
      title,
      subtitle,
      terms,
      theme,
    });
    if (!img) return;
    onPublishToBoard(img, title.trim() || 'Expression visuelle au tableau', append);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Générateur d'expressions visuelles au tableau"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl max-h-[92dvh] rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl flex flex-col overflow-hidden text-[#F8FAFC]"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#162038] border-b border-[#26334D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/45 flex items-center justify-center shrink-0">
              <Home className="w-5 h-5 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-display font-bold text-[#F8FAFC] truncate">
                Tableau visuel · Maisons &amp; Objets
              </h2>
              <p className="text-xs text-[#94A3B8] truncate">
                Composez une expression avec des maisons, formes ou lettres et envoyez-la directement sur le tableau.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Presets + Term/Factor Builder */}
          <div className="lg:col-span-7 space-y-4">
            {/* Presets */}
            <div className="rounded-xl bg-[#0B1120] border border-[#38BDF8]/40 p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-[#38BDF8] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#38BDF8]" />
                <span>Choix rapide en 1 clic (Modèles d&apos;exercices types) :</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className="p-3 rounded-xl bg-[#131C31] hover:bg-[#1E293B] border border-[#334155] hover:border-[#38BDF8] text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 group"
                  >
                    <span className="text-xs font-bold text-[#F8FAFC] group-hover:text-[#38BDF8]">
                      {preset.label}
                    </span>
                    <span className="text-[11px] text-[#94A3B8] line-clamp-1">
                      {preset.title}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Palette of symbols + math tokens */}
            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#38BDF8]">
                  Ajouter dans le bloc sélectionné :
                </span>
                <span className="text-[11px] text-[#94A3B8]">
                  Cliquez d&apos;abord sur un facteur ci-dessous puis sur un objet.
                </span>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {ALL_VISUAL_SYMBOL_IDS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    title={VISUAL_SYMBOL_META[sym].label}
                    onClick={() => appendSymbolToSelected(sym)}
                    className="min-h-[44px] rounded-xl bg-[#131C31] hover:bg-[#1E293B] border border-[#26334D] hover:border-[#38BDF8] flex items-center justify-center p-1.5 transition-colors cursor-pointer"
                  >
                    <ChalkVisualIcon symbol={sym} className="w-7 h-7" />
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#1E293B]">
                {MATH_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => appendMathToSelected(chip)}
                    className="min-h-[36px] min-w-[36px] px-2.5 py-1 rounded-lg bg-[#131C31] hover:bg-[#1E293B] border border-[#334155] hover:border-[#38BDF8] font-mono text-sm font-bold text-[#BAE6FD] cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
                <div className="flex items-center gap-1.5 ml-auto">
                  <input
                    type="text"
                    maxLength={10}
                    value={customMathDraft}
                    onChange={(e) => setCustomMathDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        appendMathToSelected(customMathDraft);
                        setCustomMathDraft('');
                      }
                    }}
                    placeholder="Nombre/lettre…"
                    className="w-28 px-2.5 py-1.5 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      appendMathToSelected(customMathDraft);
                      setCustomMathDraft('');
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Terms & Factors Structure */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#E2E8F0]">
                  Structure de l&apos;expression ({terms.length} terme{terms.length > 1 ? 's' : ''})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={terms.length >= 6}
                    onClick={() => addTerm('+')}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#064E3B]/70 hover:bg-[#047857] disabled:opacity-45 border border-[#10B981]/50 text-xs font-bold text-[#A7F3D0] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Terme (+)</span>
                  </button>
                  <button
                    type="button"
                    disabled={terms.length >= 6}
                    onClick={() => addTerm('-')}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#451A03]/70 hover:bg-[#78350F] disabled:opacity-45 border border-[#F59E0B]/50 text-xs font-bold text-[#FDE68A] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Terme (−)</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {terms.map((term, tIdx) => (
                  <div
                    key={term.id}
                    className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#F8FAFC]">
                          Terme {tIdx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleTermSign(term.id)}
                          className="px-2 py-0.5 rounded-md bg-[#1E293B] border border-[#334155] font-mono text-xs font-bold text-[#FDE68A] cursor-pointer"
                        >
                          Signe : {term.sign === '-' ? '−' : '+'}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={term.factors.length >= 6}
                          onClick={() => addFactorToTerm(term.id)}
                          className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#131C31] hover:bg-[#1E293B] border border-[#38BDF8]/40 text-[11px] font-bold text-[#BAE6FD] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Facteur</span>
                        </button>
                        {terms.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeTerm(term.id)}
                            aria-label={`Supprimer le terme ${tIdx + 1}`}
                            className="p-1.5 rounded-lg bg-[#450A0A]/60 hover:bg-[#7F1D1D] text-[#FECACA] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {term.factors.map((factor, fIdx) => {
                        const isSelected =
                          selectedTarget?.termId === term.id &&
                          selectedTarget?.factorId === factor.id;
                        return (
                          <div
                            key={factor.id}
                            onClick={() =>
                              setSelectedTarget({ termId: term.id, factorId: factor.id })
                            }
                            className={`rounded-xl p-2.5 border transition-colors cursor-pointer space-y-2 ${
                              isSelected
                                ? 'bg-[#0C4A6E]/35 border-[#38BDF8]'
                                : 'bg-[#131C31] border-[#26334D] hover:border-[#475569]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold text-[#94A3B8]">
                                Facteur {fIdx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateFactor(term.id, factor.id, (f) => ({
                                      ...f,
                                      wrappedInParens: !f.wrappedInParens,
                                    }));
                                  }}
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold border cursor-pointer ${
                                    factor.wrappedInParens
                                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                                      : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                                  }`}
                                >
                                  ( )
                                </button>
                                {fIdx > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateFactor(term.id, factor.id, (f) => ({
                                        ...f,
                                        showTimesBefore: f.showTimesBefore === false,
                                      }));
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold border cursor-pointer ${
                                      factor.showTimesBefore !== false
                                        ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                                    }`}
                                  >
                                    ×
                                  </button>
                                )}
                                <select
                                  value={factor.innerOp ?? 'none'}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateFactor(term.id, factor.id, (f) => ({
                                      ...f,
                                      innerOp: e.target.value as VisualExpressionFactor['innerOp'],
                                    }))
                                  }
                                  aria-label="Opérateur entre éléments"
                                  className="px-1.5 py-0.5 rounded bg-[#0B1120] border border-[#334155] text-[11px] text-[#CBD5E1]"
                                >
                                  <option value="none">Côte à côte</option>
                                  <option value="+">Séparer par +</option>
                                  <option value="-">Séparer par −</option>
                                  <option value="×">Séparer par ×</option>
                                </select>
                                {term.factors.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeFactor(term.id, factor.id);
                                    }}
                                    aria-label="Retirer ce facteur"
                                    className="p-0.5 text-[#FCA5A5] hover:text-white cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {factor.items.map((item) => (
                                <span
                                  key={item.id}
                                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#0B1120] border border-[#334155]"
                                >
                                  {item.kind === 'symbol' && item.symbol ? (
                                    <ChalkVisualIcon symbol={item.symbol} className="w-6 h-6" />
                                  ) : (
                                    <span className="font-mono text-sm font-bold text-[#BAE6FD] px-1">
                                      {item.text}
                                    </span>
                                  )}
                                  {factor.items.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removeItemFromFactor(term.id, factor.id, item.id);
                                      }}
                                      aria-label="Retirer cet élément"
                                      className="text-[#64748B] hover:text-[#FCA5A5] cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Settings + Live Chalkboard Preview */}
          <div className="lg:col-span-5 flex flex-col gap-3.5">
            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3.5 space-y-3">
              <div className="space-y-1">
                <label htmlFor="ve-title" className="text-xs font-semibold text-[#CBD5E1]">
                  Titre sur le tableau
                </label>
                <input
                  id="ve-title"
                  type="text"
                  maxLength={72}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. : Identifier les termes et les facteurs"
                  className="w-full px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="ve-subtitle" className="text-xs font-semibold text-[#CBD5E1]">
                  Consigne orale / question affichée en bas (optionnel)
                </label>
                <input
                  id="ve-subtitle"
                  type="text"
                  maxLength={105}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Ex. : Quel est le facteur commun aux termes ?"
                  className="w-full px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC]"
                />
              </div>

              <div className="space-y-1">
                <span className="text-xs font-semibold text-[#CBD5E1] block">
                  Style du tableau
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'slate', label: 'Ardoise' },
                      { id: 'chalk-green', label: 'Craie verte' },
                      { id: 'light', label: 'Tableau blanc' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      className={`min-h-[36px] px-2 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        theme === opt.id
                          ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                          : 'bg-[#131C31] border-[#334155] text-[#CBD5E1]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#F8FAFC]">Aperçu en direct</span>
                <span className="text-[#38BDF8] font-medium truncate">
                  Cible : {targetSummaryLabel}
                </span>
              </div>
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt="Aperçu de l'expression au tableau"
                  className="w-full aspect-video object-contain rounded-lg border border-[#26334D]"
                />
              ) : (
                <div className="w-full aspect-video rounded-lg bg-[#131C31] flex items-center justify-center text-xs text-[#94A3B8]">
                  Génération de l&apos;aperçu…
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => handlePublish(false)}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Monitor className="w-4 h-4 shrink-0" />
                <span>Afficher au tableau</span>
              </button>

              {hasExistingBoard && (
                <button
                  type="button"
                  onClick={() => handlePublish(true)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4 shrink-0" />
                  <span>Ajouter en nouvelle page</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
              <Check className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span>
                Une fois au tableau, utilisez le stylo du tableau pour entourer ou souligner en direct avec les élèves.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
