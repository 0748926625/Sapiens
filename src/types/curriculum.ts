export type LevelId = 'match' | 0 | 1 | 2 | 3 | 4 | 5;

export interface LevelMeta {
  id: LevelId;
  shortLabel: string;
  title: string;
  description: string;
}

export interface MatchingCard {
  id: string;
  pairId: string;
  label: string;
  equalityText: string;
}

export interface MathFact {
  title: string;
  text: string;
  spokenText: string;
}

export interface MatchingBoard {
  id: string;
  title: string;
  instruction: string;
  hint: string;
  fact: MathFact;
  cards: MatchingCard[];
}

export type AnimalKey =
  | 'renard'
  | 'hibou'
  | 'panda'
  | 'tortue'
  | 'chat'
  | 'grenouille'
  | 'abeille';

export type TokenKind = 'name' | 'animal' | 'number' | 'variable' | 'group' | 'operator';

export interface ExpressionToken {
  id: string;
  kind: TokenKind;
  label: string;
  animalKey?: AnimalKey;
  /** For Level 0: which structural term group this token belongs to */
  termIndex?: number;
  /** For Level 0: whether this token is a factor inside a multiplication */
  isFactorTarget?: boolean;
  /** For Level 0: whether this token represents a grouped expression like (a + 2) */
  isGroupTarget?: boolean;
  /** For Level 0: whether this operator is the main operation defining sum vs product */
  isMainOperator?: boolean;
}

export interface Level0Exercise {
  id: string;
  kind: 'select-terms' | 'select-factors' | 'select-group' | 'identify-nature';
  prompt: string;
  instruction: string;
  hint: string;
  tokens: ExpressionToken[];
  /** For select-terms: array of valid termIndex values to select */
  targetTermIndices?: number[];
  /** For select-factors: array of token ids to underline/select */
  targetTokenIds?: string[];
  /** For identify-nature: correct choice */
  natureAnswer?: 'somme' | 'produit';
  explanation: string;
}

export type FactorizationMethod =
  | 'common-factor'
  | 'identity-sum'
  | 'identity-diff'
  | 'identity-squares';

export interface FactorItem {
  id: string;
  kind: Exclude<TokenKind, 'operator'>;
  label: string;
  animalKey?: AnimalKey;
  isCommon?: boolean;
}

export interface DecomposeChoice {
  id: string;
  label: string;
  factors: FactorItem[];
  isCorrect: boolean;
}

export interface TermGroup {
  id: string;
  signBefore: '+' | '-' | null;
  rawLabel: string;
  /** If term needs decomposition first (e.g. 6x -> 3 × 2x), starts collapsed until decomposed */
  decomposed: boolean;
  factors: FactorItem[];
  decomposeChoices?: DecomposeChoice[];
}

export interface IdentityConfig {
  aTermId: string;
  bTermId: string;
  middleTermId?: string;
  aValue: string;
  bValue: string;
  aChoices: string[];
  bChoices: string[];
  doubleProductLabel?: string;
  signChoices: { id: string; label: string; isCorrect: boolean }[];
}

export interface FactorizationExercise {
  id: string;
  level: 1 | 2 | 3 | 4 | 5;
  title: string;
  expressionText: string;
  method: FactorizationMethod;
  needsMethodChoice: boolean;
  needsDecompose: boolean;
  termGroups: TermGroup[];
  commonFactor?: {
    label: string;
    kind: Exclude<TokenKind, 'operator'>;
    animalKey?: AnimalKey;
  };
  /** Remaining pieces inside parentheses for common-factor builder */
  expectedInsideTerms?: {
    id: string;
    sign: '+' | '-' | '';
    label: string;
    animalKey?: AnimalKey;
    kind: Exclude<TokenKind, 'operator'>;
  }[];
  /** Distractor items for the parenthesis builder */
  builderDistractors?: {
    id: string;
    label: string;
    kind: Exclude<TokenKind, 'operator'>;
    animalKey?: AnimalKey;
  }[];
  identityConfig?: IdentityConfig;
  expectedResult: string;
  expandedVerification: string;
  hint: string;
}
