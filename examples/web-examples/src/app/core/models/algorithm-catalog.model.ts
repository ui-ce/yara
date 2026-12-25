export type AlgorithmEngineMode = 'nl' | 'python';
export type AlgorithmVizKind = 'chart' | 'graph' | 'stack' | 'array2d';
export type AlgorithmStatus = 'pending' | 'approved' | 'rejected';
export type AlgorithmDifficulty = 'beginner' | 'intermediate' | 'advanced';

export interface AlgorithmTagDefinition {
  id: string;
  labelEn: string;
  labelFa: string;
}

export interface AlgorithmRecord {
  id: string;
  slug: string | null;
  titleEn: string;
  titleFa: string;
  descriptionEn: string;
  descriptionFa: string;
  engineMode: AlgorithmEngineMode;
  visualizationKind: AlgorithmVizKind;
  sourceCode: string;
  tags: string[];
  difficulty: AlgorithmDifficulty;
  status: AlgorithmStatus;
  isBuiltin: boolean;
  submittedBy: string | null;
  authorName: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  source: 'builtin' | 'database';
}

export interface AlgorithmSubmissionDraft {
  titleEn: string;
  titleFa: string;
  descriptionEn: string;
  descriptionFa: string;
  engineMode: AlgorithmEngineMode;
  sourceCode: string;
  tags: string[];
  difficulty: AlgorithmDifficulty;
  autoApprove?: boolean;
}

export interface AlgorithmFilter {
  engineMode?: AlgorithmEngineMode | 'all';
  tag?: string | null;
  difficulty?: AlgorithmDifficulty | 'all';
  search?: string;
}

export interface AlgorithmValidationResult {
  valid: boolean;
  visualizationKind: AlgorithmVizKind;
  error: string | null;
  line: number | null;
}