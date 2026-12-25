import { Recorder } from './recorder';
import { RecorderEngine } from './recorder-engine';
import { StackAction } from '../models/stack/stack-action.enum';
import { StackInitParams } from '../models/stack/stack-init-params.type';
import { StackPushParams } from '../models/stack/stack-push-params.type';
import { StackPopParams } from '../models/stack/stack-pop-params.type';
import { StackClearParams } from '../models/stack/stack-clear-params.type';
import { StackSetItemHighlightParams } from '../models/stack/stack-set-item-highlight-params.type';
import { StackClearItemHighlightParams } from '../models/stack/stack-clear-item-highlight-params.type';
import { StackClearAllItemsHighlightParams } from '../models/stack/stack-clear-all-items-highlight-params.type';
import { StackSetOperationParams } from '../models/stack/stack-set-operation-params.type';

export class StackRecorder extends Recorder {
  public constructor(recorderEngine: RecorderEngine, param: StackInitParams, id?: string) {
    super(recorderEngine, param, 'Stack', id);
  }

  public push(param: StackPushParams): void {
    this.record(StackAction.PUSH, param);
  }

  public pop(param: StackPopParams = {}): void {
    this.record(StackAction.POP, param);
  }

  public clear(param: StackClearParams = {}): void {
    this.record(StackAction.CLEAR, param);
  }

  public setItemHighlight(param: StackSetItemHighlightParams): void {
    this.record(StackAction.SET_ITEM_HIGHLIGHT, param);
  }

  public clearItemHighlight(param: StackClearItemHighlightParams): void {
    this.record(StackAction.CLEAR_ITEM_HIGHLIGHT, param);
  }

  public clearAllItemsHighlight(param: StackClearAllItemsHighlightParams = {}): void {
    this.record(StackAction.CLEAR_ALL_ITEMS_HIGHLIGHT, param);
  }

  public setOperation(param: StackSetOperationParams): void {
    this.record(StackAction.SET_OPERATION, param);
  }
}
