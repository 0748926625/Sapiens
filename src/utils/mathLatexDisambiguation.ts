/**
 * Normalisation et désambiguïsation rigoureuse entre la variable littérale 'x'
 * et le signe de multiplication ('\times', '\cdot', '×') en notation LaTeX KaTeX.
 *
 * Résout la confusion typique de l'OCR manuscrit et typographique :
 * - Variable algébrique x prise à tort pour le symbole de multiplication (ex: 2\times + 3 -> 2x + 3, \times^2 -> x^2, f(\times) -> f(x))
 * - Écriture cursive française adossée ")(" ou croix manuscrite reconnue comme une opération binaire au lieu de l'inconnue x
 * - Multiplication arithmétique explicite transcrite avec la lettre x au lieu de \times (ex: 3 x 4 -> 3 \times 4)
 */

const TIMES_TOKEN = '(?:\\\\times|×)';

export const normalizeMathLatex = (raw: string): string => {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim();

  // 1. Suppression des balises markdown ```latex / ```
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:latex|tex|math)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }

  // 2. Correction des cas où \times ou × a été produit à la place de la variable 'x' :

  // A. \times / × en début de texte ou de ligne
  s = s.replace(new RegExp(`(^|[\\n;])\\s*${TIMES_TOKEN}(?![a-zA-Z])`, 'g'), '$1x');

  // B. \times / × avec exposant ou puissance : \times^2, \times^{3}, \times**2
  s = s.replace(
    new RegExp(`${TIMES_TOKEN}\\s*(?:\\^|\\*\\*)\\s*(\\{?[0-9a-zA-Z+\\-]+}?)`, 'g'),
    'x^$1'
  );

  // B2. Exposant contenant uniquement \times / × : e^{\times}, 2^\times
  s = s.replace(new RegExp(`\\^\\{\\s*${TIMES_TOKEN}\\s*\\}`, 'g'), '^{x}');
  s = s.replace(new RegExp(`\\^\\s*${TIMES_TOKEN}(?![a-zA-Z])`, 'g'), '^x');

  // C. \times / × avec indice : \times_0, \times_n, \times_{n+1}
  s = s.replace(
    new RegExp(`${TIMES_TOKEN}\\s*_\\s*(\\{?[0-9a-zA-Z+\\-]+}?)`, 'g'),
    'x_$1'
  );
  s = s.replace(new RegExp(`_\\{\\s*${TIMES_TOKEN}\\s*\\}`, 'g'), '_{x}');

  // D. Coefficient collé ou espacé devant \times suivi d'un opérateur de calcul ou comparaison :
  // ex: "2 \times + 3" -> "2x + 3", "\times = 4" -> "x = 4", "\times < 0" -> "x < 0"
  s = s.replace(
    new RegExp(`(\\d)\\s*${TIMES_TOKEN}\\s*([+=<>≤≥≠\\-/|])`, 'g'),
    '$1x $2'
  );
  s = s.replace(
    new RegExp(`${TIMES_TOKEN}\\s*([+=<>≤≥≠\\-/|])`, 'g'),
    'x $1'
  );

  // E. Opérateur de calcul ou de comparaison suivi de \times (et pas suivi d'un nombre seul sans variable):
  // ex: "+ \times" -> "+ x", "= \times" -> "= x", "< \times" -> "< x"
  s = s.replace(
    new RegExp(`([+=<>≤≥≠\\-/|])\\s*${TIMES_TOKEN}(?![a-zA-Z])`, 'g'),
    '$1 x'
  );

  // F. \times après délimiteur ouvrant ou avant délimiteur fermant :
  // ex: "(\times + 1)" -> "(x + 1)", "f(\times)" -> "f(x)", "[\times, 2]" -> "[x, 2]"
  s = s.replace(
    new RegExp(`([(\\[{]|\\\\left\\(|\\\\left\\[|\\\\left\\\\{)\\s*${TIMES_TOKEN}(?![a-zA-Z])`, 'g'),
    '$1x'
  );
  s = s.replace(
    new RegExp(`${TIMES_TOKEN}\\s*([)\\]}]|\\\\right\\)|\\\\right\\]|\\\\right\\\\})`, 'g'),
    'x$1'
  );

  // G. Fonctions et racines avec \times comme argument :
  // ex: f(\times), g(\times), \sqrt{\times}, \sin(\times)
  s = s.replace(
    new RegExp(
      `\\b(f|g|h|P|Q|R|u|v|w|sin|cos|tan|ln|log|exp|sqrt|det|dim|deg|lim)\\s*\\(\\s*${TIMES_TOKEN}\\s*\\)`,
      'gi'
    ),
    '$1(x)'
  );
  s = s.replace(new RegExp(`\\\\sqrt\\{\\s*${TIMES_TOKEN}\\s*\\}`, 'g'), '\\sqrt{x}');

  // H. Limite quand variable tend vers : \lim_{\times \to 0} -> \lim_{x \to 0}
  s = s.replace(
    new RegExp(`\\\\lim_\\{?\\s*${TIMES_TOKEN}\\s*(\\\\to|\\\\rightarrow)`, 'g'),
    '\\lim_{x $1'
  );

  // I. Différentielles et dérivées : d\times -> dx, \frac{d}{d\times} -> \frac{d}{dx}
  s = s.replace(new RegExp(`\\bd\\s*${TIMES_TOKEN}(?![a-zA-Z])`, 'g'), 'dx');
  s = s.replace(new RegExp(`\\\\frac\\{d\\}\\{d\\s*${TIMES_TOKEN}\\}`, 'g'), '\\frac{d}{dx}');
  s = s.replace(new RegExp(`\\\\frac\\{\\s*${TIMES_TOKEN}\\s*\\}`, 'g'), '\\frac{x}');
  s = s.replace(
    new RegExp(`\\\\frac\\{([^}]+)\\}\\{\\s*${TIMES_TOKEN}\\s*\\}`, 'g'),
    '\\frac{$1}{x}'
  );

  // J. Appartenance ou inclusion ensembliste : \times \in R -> x \in R
  s = s.replace(new RegExp(`${TIMES_TOKEN}\\s*\\\\in\\b`, 'g'), 'x \\in');
  s = s.replace(new RegExp(`\\\\in\\s*${TIMES_TOKEN}(?![a-zA-Z])`, 'g'), '\\in x');

  // K. Coefficient numérique suivi de \times en fin d'expression ou avant ponctuation :
  // ex: "3 \times" -> "3x", "4\times," -> "4x,"
  s = s.replace(new RegExp(`(\\d+)\\s*${TIMES_TOKEN}\\s*([,;.]|$)`, 'g'), '$1x$2');

  // L. Terme quadratique ou polynomial : "3 \times^2" -> "3x^2"
  s = s.replace(new RegExp(`([a-zA-Z0-9])\\s*${TIMES_TOKEN}\\^`, 'g'), '$1x^');

  // M. Multiplication explicite restante écrite avec × unicode -> \times
  s = s.replace(/×/g, '\\times');

  // 3. Correction des cas inverses : multiplication arithmétique explicite entre deux nombres
  // où la lettre 'x' a été insérée à la place du symbole de multiplication :
  // ex: "3 x 4" -> "3 \times 4", "12 x 5" -> "12 \times 5", "2.5 x 10" -> "2.5 \times 10"
  s = s.replace(/(\d+(?:[.,]\d+)?)\s+x\s+(\d+(?:[.,]\d+)?)/g, '$1 \\times $2');

  // 4. Asterisk '*' entre nombres transformé en \times propre pour KaTeX :
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*\*\s*(\d+(?:[.,]\d+)?)/g, '$1 \\times $2');

  return s.trim();
};

/**
 * Permute / remplace les occurrences de \times en x ou inversement
 */
export const toggleVariableOrTimes = (latex: string): string => {
  if (!latex) return '';
  if (latex.includes('\\times')) {
    return latex.replace(/\\times/g, 'x');
  }
  return latex.replace(/\bx\b/g, '\\times');
};

/**
 * Symboles mathématiques utiles pour l'insertion rapide au tableau
 */
export const QUICK_MATH_SYMBOLS = [
  { label: 'x', insert: 'x', title: 'Variable algébrique x (inconnue)', kind: 'var' },
  { label: '×', insert: ' \\times ', title: 'Signe de multiplication \\times', kind: 'op' },
  { label: '·', insert: ' \\cdot ', title: 'Point de multiplication \\cdot', kind: 'op' },
  { label: 'x²', insert: 'x^2', title: 'Variable x au carré', kind: 'var' },
  { label: 'f(x)', insert: 'f(x)', title: 'Fonction f(x)', kind: 'var' },
  { label: 'a/b', insert: '\\frac{a}{b}', title: 'Fraction \\frac{a}{b}', kind: 'op' },
  { label: '√x', insert: '\\sqrt{x}', title: 'Racine carrée \\sqrt{x}', kind: 'var' },
  { label: '±', insert: ' \\pm ', title: 'Plus ou moins \\pm', kind: 'op' },
  { label: '=', insert: ' = ', title: 'Égalité =', kind: 'op' },
] as const;
