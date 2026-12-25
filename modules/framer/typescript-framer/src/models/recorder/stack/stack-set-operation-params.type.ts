export type StackOperationKind = 'init' | 'push' | 'pop' | 'idle';

export type StackSetOperationParams = {
  kind: StackOperationKind;
  label?: string;
};
