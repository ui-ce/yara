import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StackState } from '../../models/framer/stack/stack-state.type';
import { StackItemState } from '../../models/framer/stack/stack-item-state.type';
import { StackMetaData } from '../../models/renderer/stack/stack-metadata.type';

@Component({
  selector: 'stack-renderer',
  imports: [CommonModule],
  templateUrl: './stack-renderer.html',
  styleUrl: './stack-renderer.scss',
})
export class StackRenderer {
  @Input()
  public state!: StackState;

  @Input()
  public metadata?: StackMetaData;

  @Input()
  public compact = false;

  protected get emptyLabel(): string {
    return this.metadata?.emptyLabel ?? 'Stack is empty';
  }

  protected get sizeLabel(): string {
    return this.metadata?.sizeLabel ?? 'Size';
  }

  protected get pushEvents(): Array<{ id: number; label: string }> {
    const op = this.state?.lastOperation;
    if (op?.kind === 'push' && op.label) {
      return [{ id: op.id, label: op.label }];
    }
    return [];
  }

  protected get popEvents(): Array<{ id: number; label: string }> {
    const op = this.state?.lastOperation;
    if (op?.kind === 'pop' && op.label) {
      return [{ id: op.id, label: op.label }];
    }
    return [];
  }

  protected get idleBanner(): string {
    const op = this.state?.lastOperation;
    if (op?.kind === 'idle' && op.label) {
      return op.label;
    }
    return 'TOP (LIFO)';
  }

  protected get pushBadgeColor(): string | null {
    return this.metadata?.pushColor ?? null;
  }

  protected get popBadgeColor(): string | null {
    return this.metadata?.popColor ?? null;
  }

  protected resolveItemColor(item: StackItemState, isTop: boolean): string | null {
    const tags = this.metadata?.highlightTags;
    if (tags && item.highlightTags?.length) {
      for (let i = item.highlightTags.length - 1; i >= 0; i--) {
        const match = tags.find((entry) => entry.tag === item.highlightTags[i]);
        if (match?.color) {
          return match.color;
        }
      }
    }
    if (isTop && this.metadata?.topColor) {
      return this.metadata.topColor;
    }
    return this.metadata?.defaultColor ?? null;
  }
}
