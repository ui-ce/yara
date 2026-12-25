export type StackOperationKind = 'init' | 'push' | 'pop' | 'idle';

export type StackOperationState = {
  id: number;
  kind: StackOperationKind;
  label?: string;
};
