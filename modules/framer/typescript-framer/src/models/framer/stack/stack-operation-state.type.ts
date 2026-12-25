import { StackOperationKind } from '../../recorder/stack/stack-set-operation-params.type';

export type StackOperationState = {
  id: number;
  kind: StackOperationKind;
  label?: string;
};
