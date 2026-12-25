import { StackItem } from './stack-item.type';
import { StackOperationState } from './stack-operation-state.type';

export type Stack = {
  name: string;
  items: StackItem[];
  lastOperation: StackOperationState;
};
