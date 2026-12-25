import { StackItemState } from './stack-item-state.type';
import { StackOperationState } from './stack-operation-state.type';

export type StackState = {
  name: string;
  items: StackItemState[];
  lastOperation: StackOperationState;
};
