import type { PseudocodeLine } from '../practice/components/pseudocode-panel/pseudocode-panel.types';
import type { LegendItem } from '../practice/components/visualization-legend/visualization-legend.types';
import type { GraphExplorerAlgorithm } from '../../core/models/graph-engine.model';
import type { Language } from '../../core/services/language.service';
import { translate } from '../../core/i18n/translations';

export const SAMPLE_COMMUNITIES_GRAPH = `# Two dense clusters connected by a single bridge (low conductance)
A B 1
A C 1
A D 1
B C 1
B D 1
C D 1
D E 1
E F 1
E G 1
E H 1
F G 1
F H 1
G H 1
`;

export const SAMPLE_WEIGHTED_GRAPH = `# Weighted graph ideal for BFS, Dijkstra, Prim, and Kruskal
S A 2
S B 6
A B 3
A C 5
B D 1
C D 2
C T 4
D T 1
A E 1
E T 10
`;

export const SAMPLE_DISCONNECTED_GRAPH = `# Three disconnected components for Components & Kruskal Forest
A B 2
B C 3
C A 4
D E 1
E F 5
G H 2
H I 1
I J 3
`;

export const ALGORITHM_PSEUDOCODE: Record<GraphExplorerAlgorithm, PseudocodeLine[]> = {
  conductance: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'conductance(graph, subset):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [
        { text: 'subsetVol = ', kind: 'plain' },
        { text: '0', kind: 'number' },
        { text: ', cutWeight = ', kind: 'plain' },
        { text: '0', kind: 'number' },
      ],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: 'node ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'subset:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 4,
      indentLevel: 2,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: '(nbr, weight) ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'neighbors(node):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 5,
      indentLevel: 3,
      tokens: [{ text: 'subsetVol += weight', kind: 'plain' }],
    },
    {
      lineNumber: 6,
      indentLevel: 3,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'nbr not in subset: ', kind: 'plain' },
        { text: 'cutWeight += weight', kind: 'plain' },
      ],
    },
    {
      lineNumber: 7,
      indentLevel: 1,
      tokens: [{ text: 'minVol = min(subsetVol, totalVol - subsetVol)', kind: 'plain' }],
    },
    {
      lineNumber: 8,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'cutWeight / minVol', kind: 'plain' },
      ],
    },
  ],
  bfs: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'bfs(graph, start, target):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [{ text: 'queue = [start], visited = {start}', kind: 'plain' }],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [
        { text: 'while ', kind: 'keyword' },
        { text: 'queue is not empty:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 4,
      indentLevel: 2,
      tokens: [{ text: 'current = queue.popFront()', kind: 'plain' }],
    },
    {
      lineNumber: 5,
      indentLevel: 2,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'current == target: ', kind: 'plain' },
        { text: 'return ', kind: 'keyword' },
        { text: 'buildPath(current)', kind: 'plain' },
      ],
    },
    {
      lineNumber: 6,
      indentLevel: 2,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: 'nbr ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'neighbors(current):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 7,
      indentLevel: 3,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'nbr not in visited:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 8,
      indentLevel: 4,
      tokens: [{ text: 'visited.add(nbr); parent[nbr] = current; enqueue', kind: 'plain' }],
    },
    {
      lineNumber: 9,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'visited', kind: 'plain' },
      ],
    },
  ],
  dijkstra: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'dijkstra(graph, start, target):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [
        { text: 'dist[start] = ', kind: 'plain' },
        { text: '0', kind: 'number' },
        { text: ', pq = [(', kind: 'plain' },
        { text: '0', kind: 'number' },
        { text: ', start)]', kind: 'plain' },
      ],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [
        { text: 'while ', kind: 'keyword' },
        { text: 'pq is not empty:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 4,
      indentLevel: 2,
      tokens: [{ text: '(cost, current) = pq.popMin()', kind: 'plain' }],
    },
    {
      lineNumber: 5,
      indentLevel: 2,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'cost > dist[current]: ', kind: 'plain' },
        { text: 'continue', kind: 'keyword' },
      ],
    },
    {
      lineNumber: 6,
      indentLevel: 2,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'current == target: ', kind: 'plain' },
        { text: 'return ', kind: 'keyword' },
        { text: 'buildPath(current)', kind: 'plain' },
      ],
    },
    {
      lineNumber: 7,
      indentLevel: 2,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: '(nbr, weight) ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'neighbors(current):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 8,
      indentLevel: 3,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'cost + weight < dist[nbr]:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 9,
      indentLevel: 4,
      tokens: [{ text: 'dist[nbr] = cost + weight; pq.push(nbr)', kind: 'plain' }],
    },
    {
      lineNumber: 10,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'dist', kind: 'plain' },
      ],
    },
  ],
  dfs_cycle: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'detectCycle(graph, start):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [{ text: 'state[start] = VISITING, stack = [start]', kind: 'plain' }],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [
        { text: 'while ', kind: 'keyword' },
        { text: 'stack is not empty:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 4,
      indentLevel: 2,
      tokens: [{ text: 'current = stack.top()', kind: 'plain' }],
    },
    {
      lineNumber: 5,
      indentLevel: 2,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: 'nbr ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'neighbors(current):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 6,
      indentLevel: 3,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'isBackEdge(current, nbr): ', kind: 'plain' },
        { text: 'return ', kind: 'keyword' },
        { text: 'CYCLE', kind: 'plain' },
      ],
    },
    {
      lineNumber: 7,
      indentLevel: 3,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'state[nbr] == UNVISITED: stack.push(nbr)', kind: 'plain' },
      ],
    },
    {
      lineNumber: 8,
      indentLevel: 2,
      tokens: [{ text: 'state[current] = VISITED, stack.pop()', kind: 'plain' }],
    },
    {
      lineNumber: 9,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'NO_CYCLE', kind: 'plain' },
      ],
    },
  ],
  components: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'connectedComponents(graph):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [
        { text: 'visited = {}, components = ', kind: 'plain' },
        { text: '0', kind: 'number' },
      ],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: 'node ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'nodes(graph):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 4,
      indentLevel: 2,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'node in visited: ', kind: 'plain' },
        { text: 'continue', kind: 'keyword' },
      ],
    },
    {
      lineNumber: 5,
      indentLevel: 2,
      tokens: [
        { text: 'components += ', kind: 'plain' },
        { text: '1', kind: 'number' },
        { text: ', queue = [node]', kind: 'plain' },
      ],
    },
    {
      lineNumber: 6,
      indentLevel: 2,
      tokens: [
        { text: 'while ', kind: 'keyword' },
        { text: 'queue is not empty:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 7,
      indentLevel: 3,
      tokens: [{ text: 'current = queue.popFront()', kind: 'plain' }],
    },
    {
      lineNumber: 8,
      indentLevel: 3,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: 'unvisited nbr: ', kind: 'plain' },
        { text: 'label(nbr, components)', kind: 'plain' },
      ],
    },
    {
      lineNumber: 9,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'components', kind: 'plain' },
      ],
    },
  ],
  prim: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'primMST(graph, start):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [{ text: 'inTree = {start}, frontier = edges(start)', kind: 'plain' }],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [
        { text: 'while ', kind: 'keyword' },
        { text: 'frontier is not empty:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 4,
      indentLevel: 2,
      tokens: [{ text: '(from, to, weight) = frontier.popMin()', kind: 'plain' }],
    },
    {
      lineNumber: 5,
      indentLevel: 2,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'to in inTree: ', kind: 'plain' },
        { text: 'continue', kind: 'keyword' },
      ],
    },
    {
      lineNumber: 6,
      indentLevel: 2,
      tokens: [{ text: 'inTree.add(to); mst.add((from, to, weight))', kind: 'plain' }],
    },
    {
      lineNumber: 7,
      indentLevel: 2,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: '(next, w) ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'neighbors(to):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 8,
      indentLevel: 3,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'next not in inTree: frontier.push(to, next, w)', kind: 'plain' },
      ],
    },
    {
      lineNumber: 9,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'mst', kind: 'plain' },
      ],
    },
  ],
  kruskal: [
    {
      lineNumber: 1,
      indentLevel: 0,
      tokens: [
        { text: 'function ', kind: 'keyword' },
        { text: 'kruskalMST(graph):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 2,
      indentLevel: 1,
      tokens: [{ text: 'sortedEdges = sortByWeight(edges); initSets()', kind: 'plain' }],
    },
    {
      lineNumber: 3,
      indentLevel: 1,
      tokens: [{ text: 'mst = []', kind: 'plain' }],
    },
    {
      lineNumber: 4,
      indentLevel: 1,
      tokens: [
        { text: 'for ', kind: 'keyword' },
        { text: '(from, to, weight) ', kind: 'plain' },
        { text: 'in ', kind: 'keyword' },
        { text: 'sortedEdges:', kind: 'plain' },
      ],
    },
    {
      lineNumber: 5,
      indentLevel: 2,
      tokens: [
        { text: 'if ', kind: 'keyword' },
        { text: 'disjointSet.union(from, to):', kind: 'plain' },
      ],
    },
    {
      lineNumber: 6,
      indentLevel: 3,
      tokens: [{ text: 'mst.add((from, to, weight))', kind: 'plain' }],
    },
    {
      lineNumber: 7,
      indentLevel: 2,
      tokens: [
        { text: 'else', kind: 'keyword' },
        { text: ': reject (creates cycle)', kind: 'plain' },
      ],
    },
    {
      lineNumber: 8,
      indentLevel: 1,
      tokens: [
        { text: 'return ', kind: 'keyword' },
        { text: 'mst', kind: 'plain' },
      ],
    },
  ],
};

export function getLegendForAlgorithm(
  algorithm: GraphExplorerAlgorithm,
  lang: Language,
): LegendItem[] {
  switch (algorithm) {
    case 'conductance':
      return [
        { label: translate('graphExplorer.legend.subset', lang), colorToken: 'viz-sorted' },
        { label: translate('graphExplorer.legend.current', lang), colorToken: 'viz-active' },
        { label: translate('graphExplorer.legend.cut', lang), colorToken: 'viz-swapping' },
        { label: translate('graphExplorer.legend.internal', lang), colorToken: 'viz-explored' },
      ];
    case 'bfs':
      return [
        { label: translate('graphExplorer.legend.current', lang), colorToken: 'viz-active' },
        { label: translate('graphExplorer.legend.open', lang), colorToken: 'viz-comparing' },
        { label: translate('graphExplorer.legend.visited', lang), colorToken: 'viz-explored' },
        { label: translate('graphExplorer.legend.path', lang), colorToken: 'viz-sorted' },
      ];
    case 'dijkstra':
      return [
        { label: translate('graphExplorer.legend.current', lang), colorToken: 'viz-active' },
        { label: translate('graphExplorer.legend.open', lang), colorToken: 'viz-comparing' },
        { label: translate('graphExplorer.legend.relaxed', lang), colorToken: 'viz-updated' },
        { label: translate('graphExplorer.legend.visited', lang), colorToken: 'viz-explored' },
        { label: translate('graphExplorer.legend.path', lang), colorToken: 'viz-sorted' },
      ];
    case 'dfs_cycle':
      return [
        { label: translate('graphExplorer.legend.current', lang), colorToken: 'viz-active' },
        { label: translate('graphExplorer.legend.open', lang), colorToken: 'viz-comparing' },
        { label: translate('graphExplorer.legend.visited', lang), colorToken: 'viz-explored' },
        { label: translate('graphExplorer.legend.cycle', lang), colorToken: 'viz-swapping' },
      ];
    case 'components':
      return [
        { label: translate('graphExplorer.legend.comp0', lang), colorToken: 'viz-active' },
        { label: translate('graphExplorer.legend.comp1', lang), colorToken: 'viz-sorted' },
        { label: translate('graphExplorer.legend.comp2', lang), colorToken: 'viz-comparing' },
        { label: translate('graphExplorer.legend.comp3', lang), colorToken: 'viz-explored' },
      ];
    case 'prim':
      return [
        { label: translate('graphExplorer.legend.mst', lang), colorToken: 'viz-sorted' },
        { label: translate('graphExplorer.legend.frontier', lang), colorToken: 'viz-comparing' },
        { label: translate('graphExplorer.legend.rejected', lang), colorToken: 'viz-swapping' },
      ];
    case 'kruskal':
      return [
        { label: translate('graphExplorer.legend.mst', lang), colorToken: 'viz-sorted' },
        { label: translate('graphExplorer.legend.rejected', lang), colorToken: 'viz-swapping' },
      ];
  }
}
