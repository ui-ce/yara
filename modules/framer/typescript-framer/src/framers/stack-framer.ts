import { IFramer } from '../models/framer/i-framer.interface';
import { FrameState } from '../models/framer/frame-state.type';
import { Stack } from '../models/framer/stack/stack.type';
import { StackState } from '../models/framer/stack/stack-state.type';
import { StackAction } from '../models/recorder/stack/stack-action.enum';
import { StackInitParams } from '../models/recorder/stack/stack-init-params.type';
import { StackPushParams } from '../models/recorder/stack/stack-push-params.type';
import { StackPopParams } from '../models/recorder/stack/stack-pop-params.type';
import { StackSetItemHighlightParams } from '../models/recorder/stack/stack-set-item-highlight-params.type';
import { StackClearItemHighlightParams } from '../models/recorder/stack/stack-clear-item-highlight-params.type';
import { StackSetOperationParams } from '../models/recorder/stack/stack-set-operation-params.type';

export class StackFramer implements IFramer {
  private _id = '';
  private _nextItemSeq = 0;
  private _opSeq = 0;
  private _stack: Stack = {
    name: '',
    items: [],
    lastOperation: { id: 0, kind: 'init' },
  };

  public initialize(id: string, param: StackInitParams): void {
    this._id = id;
    this._nextItemSeq = 0;
    this._opSeq = 0;
    this._stack = {
      name: param.name,
      items: (param.items ?? []).map((entry) => ({
        id: entry.id ?? `item-${++this._nextItemSeq}`,
        label: entry.label,
        highlightTags: new Set<string>(entry.highlightTags ?? []),
      })),
      lastOperation: { id: 0, kind: 'init' },
    };
  }

  public applyAction(action: string, param: unknown): void {
    switch (action) {
      case StackAction.PUSH:
        this.push(param as StackPushParams);
        break;
      case StackAction.POP:
        this.pop((param ?? {}) as StackPopParams);
        break;
      case StackAction.CLEAR:
        this.clear();
        break;
      case StackAction.SET_ITEM_HIGHLIGHT:
        this.setItemHighlight(param as StackSetItemHighlightParams);
        break;
      case StackAction.CLEAR_ITEM_HIGHLIGHT:
        this.clearItemHighlight(param as StackClearItemHighlightParams);
        break;
      case StackAction.CLEAR_ALL_ITEMS_HIGHLIGHT:
        this.clearAllItemsHighlight();
        break;
      case StackAction.SET_OPERATION:
        this.setOperation(param as StackSetOperationParams);
        break;
      default:
        throw new Error(`Unknown StackAction: ${action}`);
    }
  }

  private push(param: StackPushParams): void {
    this._stack.items.push({
      id: param.id ?? `item-${++this._nextItemSeq}`,
      label: param.label,
      highlightTags: new Set<string>(param.highlightTags ?? []),
    });
    this._stack.lastOperation = {
      id: ++this._opSeq,
      kind: 'push',
      label: param.label,
    };
  }

  private pop(param: StackPopParams): void {
    const count = Math.max(1, param.count ?? 1);
    let lastPoppedLabel: string | undefined;
    for (let i = 0; i < count; i++) {
      const removed = this._stack.items.pop();
      if (removed) {
        lastPoppedLabel = removed.label;
      }
    }
    this._stack.lastOperation = {
      id: ++this._opSeq,
      kind: 'pop',
      label: param.label ?? lastPoppedLabel,
    };
  }

  private clear(): void {
    this._stack.items = [];
    this._stack.lastOperation = {
      id: ++this._opSeq,
      kind: 'idle',
    };
  }

  private setItemHighlight({ index, highlightTags }: StackSetItemHighlightParams): void {
    const item = this._stack.items[index];
    if (!item) {
      return;
    }
    highlightTags.forEach((tag) => item.highlightTags.add(tag));
  }

  private clearItemHighlight({ index }: StackClearItemHighlightParams): void {
    const item = this._stack.items[index];
    if (!item) {
      return;
    }
    item.highlightTags.clear();
  }

  private clearAllItemsHighlight(): void {
    this._stack.items.forEach((item) => item.highlightTags.clear());
  }

  private setOperation({ kind, label }: StackSetOperationParams): void {
    this._stack.lastOperation = {
      id: ++this._opSeq,
      kind,
      label,
    };
  }

  public getFrameState(): FrameState<StackState> {
    return {
      id: this._id,
      type: 'Stack',
      state: {
        name: this._stack.name,
        items: this._stack.items.map((item) => ({
          id: item.id,
          label: item.label,
          highlightTags: Array.from(item.highlightTags),
        })),
        lastOperation: { ...this._stack.lastOperation },
      },
    };
  }
}
