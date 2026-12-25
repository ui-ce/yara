import { IRenderer } from '../models/renderer/i-renderer.interface';
import { StackState } from '../models/framer/stack/stack-state.type';
import { StackMetaData } from '../models/renderer/stack/stack-metadata.type';

function escapeTex(text: string): string {
  return text
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&#%$_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

export class StackRenderer implements IRenderer {
  public render(state: StackState, metadata?: StackMetaData): string {
    const lines: string[] = [];
    const defaultFill = metadata?.defaultColor ?? 'gray!15';
    const topFill = metadata?.topColor ?? 'blue!25';
    const boxWidth = 5.4;
    const boxHeight = 0.72;
    const gap = 0.14;
    const stepY = boxHeight + gap;
    const count = state.items.length;
    const bucketHeight = Math.max(2.2, count * stepY + 0.5);

    lines.push(`\\textbf{${escapeTex(state.name)}} (Size: ${count})\\\\[2mm]`);
    lines.push('\\begin{tikzpicture}');

    // Open-top U-shaped stack bucket
    lines.push(
      `  \\draw[thick, rounded corners=4pt] (0, ${bucketHeight.toFixed(2)}) -- (0, 0) -- (${(boxWidth + 0.6).toFixed(2)}, 0) -- (${(boxWidth + 0.6).toFixed(2)}, ${bucketHeight.toFixed(2)});`
    );

    if (count === 0) {
      const emptyText = escapeTex(metadata?.emptyLabel ?? 'Stack is empty');
      lines.push(
        `  \\node[text=gray] at (${((boxWidth + 0.6) / 2).toFixed(2)}, ${(bucketHeight / 2).toFixed(2)}) {\\texttt{${emptyText}}};`
      );
    } else {
      state.items.forEach((item, idx) => {
        const isTop = idx === count - 1;
        let fill = isTop ? topFill : defaultFill;
        if (metadata?.highlightTags && item.highlightTags.length > 0) {
          for (let i = item.highlightTags.length - 1; i >= 0; i--) {
            const match = metadata.highlightTags.find((h) => h.tag === item.highlightTags[i]);
            if (match?.color) {
              fill = match.color;
              break;
            }
          }
        }
        const y = 0.22 + idx * stepY + boxHeight / 2;
        const cx = (boxWidth + 0.6) / 2;
        const label = escapeTex(item.label);
        lines.push(
          `  \\node[draw, rounded corners=3pt, fill=${fill}, minimum width=${boxWidth}cm, minimum height=${boxHeight}cm, font=\\ttfamily\\small] at (${cx.toFixed(2)}, ${y.toFixed(2)}) {${label}};`
        );
        if (isTop) {
          lines.push(
            `  \\node[anchor=west, font=\\ttfamily\\scriptsize\\bfseries] at (${(boxWidth + 0.78).toFixed(2)}, ${y.toFixed(2)}) {\\leftarrow{} TOP};`
          );
        }
      });
    }

    // Operation callout above open mouth
    const op = state.lastOperation;
    if (op && (op.kind === 'push' || op.kind === 'pop') && op.label) {
      const symbol = op.kind === 'push' ? '\\downarrow{} push' : '\\uparrow{} pop';
      const opColor = op.kind === 'push' ? 'blue!70!black' : 'red!70!black';
      lines.push(
        `  \\node[anchor=south, text=${opColor}, font=\\ttfamily\\scriptsize] at (${((boxWidth + 0.6) / 2).toFixed(2)}, ${(bucketHeight + 0.15).toFixed(2)}) {$${symbol}$ ${escapeTex(op.label)}};`
      );
    }

    lines.push('\\end{tikzpicture}');
    return lines.join('\n');
  }
}
