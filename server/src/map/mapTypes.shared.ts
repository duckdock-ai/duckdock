export const NODE_TYPES = ['file', 'function', 'class', 'module', 'concept', 'config', 'document', 'service', 'table', 'endpoint', 'pipeline', 'schema', 'resource', 'domain', 'flow', 'step'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const EDGE_TYPES = [
  'imports', 'exports', 'contains', 'inherits', 'implements',
  'calls', 'subscribes', 'publishes', 'middleware',
  'reads_from', 'writes_to', 'transforms', 'validates',
  'depends_on', 'tested_by', 'configures',
  'related', 'similar_to',
  'deploys', 'serves', 'provisions', 'triggers',
  'migrates', 'documents', 'routes', 'defines_schema',
  'contains_flow', 'flow_step', 'cross_domain',
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

export const COMPLEXITY = { simple: 'simple', moderate: 'moderate', complex: 'complex' } as const;
export type Complexity = (typeof COMPLEXITY)[keyof typeof COMPLEXITY];
export const DIRECTION = { forward: 'forward', backward: 'backward', bidirectional: 'bidirectional' } as const;
export type EdgeDirection = (typeof DIRECTION)[keyof typeof DIRECTION];

export interface GraphNode {
  id: string;
  type: NodeType;
  name: string;
  filePath?: string;
  lineRange?: [number, number];
  summary: string;
  tags: string[];
  complexity: Complexity;
  languageNotes?: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: EdgeType;
  direction: EdgeDirection;
  description?: string;
  weight: number;
}

export interface Layer { id: string; name: string; description: string; nodeIds: string[] }
export interface TourStep { order: number; title: string; description: string; nodeIds: string[]; languageLesson?: string }

export interface SectionInfo { name: string; level: number; lineRange: [number, number] }
export interface DefinitionInfo { name: string; kind: string; lineRange: [number, number]; fields: string[] }
export interface ServiceInfo { name: string; image?: string; ports: number[]; lineRange?: [number, number] }
export interface EndpointInfo { method?: string; path: string; lineRange: [number, number] }
export interface StepInfo { name: string; lineRange: [number, number] }
export interface ResourceInfo { name: string; kind: string; lineRange: [number, number] }
export interface ReferenceResolution { source: string; target: string; referenceType: string; line?: number }
export interface TypedParameter { name: string; type: string }
export interface TypedField { name: string; type: string; isStatic?: boolean }

export interface FunctionInfo {
  name: string;
  lineRange: [number, number];
  params: string[];
  returnType?: string;
  owner?: string | null;
  typedParams?: TypedParameter[];
  localNames?: string[];
  isStatic?: boolean;
  kind?: 'method' | 'constructor';
}

export interface ClassInfo {
  name: string;
  lineRange: [number, number];
  methods: string[];
  properties: string[];
  kind?: 'class' | 'interface' | 'struct' | 'record' | 'enum' | 'delegate';
  isPartial?: boolean;
  typeParameters?: string[];
  namespace?: string;
  fullName?: string;
  baseTypes?: string[];
  primaryConstructorParams?: TypedParameter[];
  fields?: TypedField[];
}

export interface ImportInfo {
  source: string;
  specifiers: string[];
  lineNumber: number;
  kind?: 'namespace' | 'alias' | 'static';
  isRequire?: boolean;
  isDynamic?: boolean;
  isInclude?: boolean;
  alias?: string;
  isGlobal?: boolean;
  namespace?: string;
  scopeRange?: [number, number];
}

export interface ExportInfo { name: string; lineNumber: number; isDefault?: boolean }
export interface TypeReference { name: string; text?: string; namespace: string; scope: string; lineNumber: number; arity?: number; isAttribute?: boolean; isStaticReceiver?: boolean }

export interface StructuralAnalysis {
  functions: FunctionInfo[];
  classes: ClassInfo[];
  imports: ImportInfo[];
  exports: ExportInfo[];
  typeReferences?: TypeReference[];
  sections?: SectionInfo[];
  definitions?: DefinitionInfo[];
  services?: ServiceInfo[];
  endpoints?: EndpointInfo[];
  steps?: StepInfo[];
  resources?: ResourceInfo[];
}

export interface ImportResolution { source: string; resolvedPath: string; specifiers: string[] }
export interface CallGraphEntry { caller: string; callee: string; lineNumber: number }
