import React from 'react';
import { X } from 'lucide-react';
import { formatMathLabel } from '../utils/mathFormat';

interface FormulaMemoModalProps {
  open: boolean;
  onClose: () => void;
}

export const FormulaMemoModal: React.FC<FormulaMemoModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020617]/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="memo-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#131C31] rounded-2xl border border-[#26334D] shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#26334D] flex items-center justify-between bg-[#162038]">
          <h2 id="memo-title" className="text-lg font-display font-bold text-[#F8FAFC]">
            Fiche mémo : les formules du calcul littéral
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] transition-colors cursor-pointer"
            aria-label="Fermer la fiche mémo"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-sm text-[#CBD5E1]">
          <section className="space-y-2.5">
            <h3 className="text-base font-display font-bold text-[#F8FAFC]">
              1. Lois des puissances et exposants
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Produit</span>
                <span className="font-mono font-semibold text-[#38BDF8]">
                  {formatMathLabel('a^{m} × a^{n} = a^{m + n}')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Puissance de puissance</span>
                <span className="font-mono font-semibold text-[#38BDF8]">
                  {formatMathLabel('(a^{m})^{n} = a^{m × n}')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Quotient</span>
                <span className="font-mono font-semibold text-[#38BDF8]">
                  {formatMathLabel('[[a^{m}|a^{n}]] = a^{m − n}')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Exposant négatif</span>
                <span className="font-mono font-semibold text-[#38BDF8]">
                  {formatMathLabel('a^{-n} = [[1|a^{n}]]')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Puissance d’un produit</span>
                <span className="font-mono font-semibold text-[#38BDF8]">
                  {formatMathLabel('(a × b)^{n} = a^{n} × b^{n}')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Exposant zéro</span>
                <span className="font-mono font-semibold text-[#38BDF8]">
                  {formatMathLabel('a^{0} = 1')}
                </span>
              </div>
            </div>
          </section>

          <section className="space-y-2.5 pt-4 border-t border-[#26334D]">
            <h3 className="text-base font-display font-bold text-[#F8FAFC]">
              2. Réduction et distributivité
            </h3>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0F172A] border border-[#26334D]">
                <span className="text-xs text-[#94A3B8]">Addition vs multiplication</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('x + x = 2x  ·  x × x = x^{2}')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0F172A] border border-[#26334D]">
                <span className="text-xs text-[#94A3B8]">Distributivité simple</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('k(a + b) = ka + kb')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0F172A] border border-[#26334D]">
                <span className="text-xs text-[#94A3B8]">Double distributivité</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('(a+b)(c+d) = ac + ad + bc + bd')}
                </span>
              </div>
            </div>
          </section>

          <section className="space-y-2.5 pt-4 border-t border-[#26334D]">
            <h3 className="text-base font-display font-bold text-[#F8FAFC]">
              3. Les 3 identités remarquables
            </h3>
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#0F172A] border border-[#26334D]">
                <span className="font-medium text-[#F8FAFC]">Carré d’une somme</span>
                <span className="font-mono font-semibold text-[#FBBF24]">
                  {formatMathLabel('(a + b)^{2} = a^{2} + 2ab + b^{2}')}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#0F172A] border border-[#26334D]">
                <span className="font-medium text-[#F8FAFC]">Carré d’une différence</span>
                <span className="font-mono font-semibold text-[#FBBF24]">
                  {formatMathLabel('(a − b)^{2} = a^{2} − 2ab + b^{2}')}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#0F172A] border border-[#26334D]">
                <span className="font-medium text-[#F8FAFC]">Différence de deux carrés</span>
                <span className="font-mono font-semibold text-[#FBBF24]">
                  {formatMathLabel('(a − b)(a + b) = a^{2} − b^{2}')}
                </span>
              </div>
            </div>
          </section>

          <section className="space-y-2.5 pt-4 border-t border-[#26334D]">
            <h3 className="text-base font-display font-bold text-[#F8FAFC]">
              4. Racines carrées et fractions
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Carré d’une racine</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('(√{a})^{2} = a')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Produit de racines</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('√{a × b} = √{a} × √{b}')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Quotient de racines</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('√{[[a|b]]} = [[√{a}|√{b}]]')}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0F172A] border border-[#26334D] flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">Division de fractions</span>
                <span className="font-mono font-semibold text-[#34D399]">
                  {formatMathLabel('[[a|b]] ÷ [[c|d]] = [[a|b]] × [[d|c]]')}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
