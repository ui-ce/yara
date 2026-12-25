import type { Language } from '../services/language.service';
import type {
  AlgorithmRecord,
  AlgorithmTagDefinition,
} from '../models/algorithm-catalog.model';

export const ALGORITHM_TAGS: readonly AlgorithmTagDefinition[] = [
  { id: 'sorting', labelEn: 'Sorting', labelFa: 'مرتب‌سازی' },
  { id: 'searching', labelEn: 'Searching', labelFa: 'جستجو' },
  { id: 'graph', labelEn: 'Graph', labelFa: 'گراف' },
  { id: 'bfs', labelEn: 'BFS', labelFa: 'جستجوی سطح اول' },
  { id: 'dfs', labelEn: 'DFS', labelFa: 'جستجوی عمق اول' },
  { id: 'dp', labelEn: 'Dynamic Programming', labelFa: 'برنامه‌نویسی پویا' },
  { id: 'recursion', labelEn: 'Recursion', labelFa: 'بازگشتی' },
  { id: 'stack', labelEn: 'Stack', labelFa: 'پشته' },
  { id: 'queue', labelEn: 'Queue', labelFa: 'صف' },
  { id: 'hash-map', labelEn: 'Hash Map', labelFa: 'جدول درهم‌سازی' },
  { id: 'array', labelEn: 'Array', labelFa: 'آرایه' },
] as const;

const TAG_LOOKUP = new Map<string, AlgorithmTagDefinition>(
  ALGORITHM_TAGS.map((tag) => [tag.id, tag]),
);

export function getTagLabel(tagId: string, language: Language): string {
  const found = TAG_LOOKUP.get(tagId.toLowerCase());
  if (!found) {
    return tagId;
  }
  return language === 'fa' ? found.labelFa : found.labelEn;
}

export function normalizeTagList(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of rawTags) {
    const clean = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06ff-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      normalized.push(clean);
    }
  }

  return normalized.slice(0, 8);
}

const BUILTIN_TIMESTAMP = '2026-12-25T00:00:00.000Z';

function builtin(
  item: Pick<
    AlgorithmRecord,
    | 'slug'
    | 'titleEn'
    | 'titleFa'
    | 'descriptionEn'
    | 'descriptionFa'
    | 'engineMode'
    | 'visualizationKind'
    | 'sourceCode'
    | 'tags'
    | 'difficulty'
  >,
): AlgorithmRecord {
  return {
    id: `builtin:${item.slug}`,
    slug: item.slug,
    titleEn: item.titleEn,
    titleFa: item.titleFa,
    descriptionEn: item.descriptionEn,
    descriptionFa: item.descriptionFa,
    engineMode: item.engineMode,
    visualizationKind: item.visualizationKind,
    sourceCode: item.sourceCode,
    tags: item.tags,
    difficulty: item.difficulty,
    status: 'approved',
    isBuiltin: true,
    submittedBy: null,
    authorName: 'YARA Core',
    reviewedBy: null,
    reviewedAt: BUILTIN_TIMESTAMP,
    reviewNote: null,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    source: 'builtin',
  };
}

export const BUILTIN_ALGORITHMS: readonly AlgorithmRecord[] = [
  builtin({
    slug: 'nl-bubble-sort',
    titleEn: 'Bubble Sort',
    titleFa: 'مرتب‌سازی حبابی',
    descriptionEn: 'Adjacent element swaps bubbling the largest values to the end.',
    descriptionFa: 'جابه‌جایی عناصر مجاور برای انتقال مقادیر بزرگ‌تر به انتهای آرایه.',
    engineMode: 'nl',
    visualizationKind: 'chart',
    tags: ['sorting', 'array'],
    difficulty: 'beginner',
    sourceCode: `arr = [42, 17, 31, 8, 25, 14, 39, 5]

for i = 0 to len(arr) - 2:
    for j = 0 to len(arr) - 2 - i:
        if arr[j] > arr[j + 1]:
            swap arr[j], arr[j + 1]
`,
  }),
  builtin({
    slug: 'nl-insertion-sort',
    titleEn: 'Insertion Sort',
    titleFa: 'مرتب‌سازی درجی',
    descriptionEn: 'Builds the sorted prefix one element at a time via backward swaps.',
    descriptionFa: 'ساخت تدریجی بخش مرتب‌شده با درج هر عنصر در جایگاه صحیح.',
    engineMode: 'nl',
    visualizationKind: 'chart',
    tags: ['sorting', 'array'],
    difficulty: 'beginner',
    sourceCode: `arr = [29, 10, 14, 37, 13, 5]
n = len(arr)

for i = 1 to n - 1:
    j = i
    while j > 0:
        if arr[j - 1] > arr[j]:
            swap arr[j - 1], arr[j]
            j -= 1
        else:
            break

print arr
`,
  }),
  builtin({
    slug: 'nl-binary-search',
    titleEn: 'Binary Search',
    titleFa: 'جستجوی دودویی',
    descriptionEn: 'Halves the search interval on a sorted array to locate target.',
    descriptionFa: 'نصف کردن بازه‌ی جستجو در آرایه‌ی مرتب برای یافتن مقدار هدف.',
    engineMode: 'nl',
    visualizationKind: 'chart',
    tags: ['searching', 'array'],
    difficulty: 'beginner',
    sourceCode: `arr = [3, 8, 15, 23, 42, 56, 71, 89]
target = 42
low = 0
high = len(arr) - 1
found = -1

while low <= high:
    mid = (low + high) // 2
    if arr[mid] == target:
        found = mid
        break
    elif arr[mid] < target:
        low = mid + 1
    else:
        high = mid - 1

print found
return found
`,
  }),
  builtin({
    slug: 'nl-two-sum',
    titleEn: 'Two Sum (Hash Map)',
    titleFa: 'مجموع دو عدد (جدول درهم‌سازی)',
    descriptionEn: 'Finds two indices summing to target while visualizing array and lookup map.',
    descriptionFa: 'یافتن دو اندیس با مجموع هدف همراه با نمایش هم‌زمان آرایه و مپ کمکی.',
    engineMode: 'nl',
    visualizationKind: 'chart',
    tags: ['array', 'hash-map', 'searching'],
    difficulty: 'intermediate',
    sourceCode: `arr = [2, 11, 7, 15, 3]
target = 9
seen = {arr[0]: 0}
ans = []

for i = 1 to len(arr) - 1:
    need = target - arr[i]
    if need in seen:
        push seen[need] to ans
        push i to ans
        break
    seen[arr[i]] = i

print ans
return ans
`,
  }),
  builtin({
    slug: 'nl-fibonacci-dp',
    titleEn: 'Fibonacci (Bottom-Up DP)',
    titleFa: 'فیبوناچی (برنامه‌نویسی پویا)',
    descriptionEn: 'Tabulates Fibonacci numbers step by step as a growing bar chart.',
    descriptionFa: 'محاسبه‌ی جدول اعداد فیبوناچی به‌صورت گام‌به‌گام روی نمودار میله‌ای.',
    engineMode: 'nl',
    visualizationKind: 'chart',
    tags: ['dp', 'array'],
    difficulty: 'beginner',
    sourceCode: `dp = [0, 1]
n = 10

for i = 2 to n:
    next_val = dp[i - 1] + dp[i - 2]
    push next_val to dp

print dp
return dp[n]
`,
  }),
  builtin({
    slug: 'nl-bfs-graph',
    titleEn: 'Breadth-First Search (BFS)',
    titleFa: 'جستجوی اول سطح (BFS)',
    descriptionEn: 'Level-by-level graph traversal using a FIFO queue.',
    descriptionFa: 'پیمایش سطح‌به‌سطح گراف با استفاده از صف.',
    engineMode: 'nl',
    visualizationKind: 'graph',
    tags: ['graph', 'bfs', 'queue'],
    difficulty: 'intermediate',
    sourceCode: `graph = {0: [1, 2], 1: [3, 4], 2: [5], 3: [], 4: [5], 5: []}
visited = {0: true}
q = [0]
order = []

while len(q) > 0:
    u = pop_front q
    push u to order
    for v in graph[u]:
        if v not in visited:
            visited[v] = true
            push v to q

print order
return order
`,
  }),
  builtin({
    slug: 'nl-dfs-graph',
    titleEn: 'Depth-First Search (DFS)',
    titleFa: 'جستجوی اول عمق (DFS)',
    descriptionEn: 'Iterative graph traversal exploring deepest branches with a stack.',
    descriptionFa: 'پیمایش عمقی گراف به‌صورت تکراری با استفاده از پشته.',
    engineMode: 'nl',
    visualizationKind: 'graph',
    tags: ['graph', 'dfs', 'stack'],
    difficulty: 'intermediate',
    sourceCode: `graph = {0: [1, 2], 1: [3, 4], 2: [5], 3: [], 4: [5], 5: []}
visited = {0: true}
stack = [0]
order = []

while len(stack) > 0:
    u = pop stack
    push u to order
    for v in graph[u]:
        if v not in visited:
            visited[v] = true
            push v to stack

print order
return order
`,
  }),
  builtin({
    slug: 'nl-tower-of-hanoi',
    titleEn: 'Tower of Hanoi (Call Stack)',
    titleFa: 'برج هانوی (پشته فراخوانی)',
    descriptionEn: 'Visualizes recursive call stack push/pop frames alongside move output.',
    descriptionFa: 'نمایش واقعی پشته فراخوانی بازگشتی و خروجی حرکت دیسک‌ها.',
    engineMode: 'nl',
    visualizationKind: 'stack',
    tags: ['recursion', 'stack'],
    difficulty: 'intermediate',
    sourceCode: `def hanoi(n, src, aux, dst):
    if n == 1:
        print src + " -> " + dst
        return
    hanoi(n - 1, src, dst, aux)
    print src + " -> " + dst
    hanoi(n - 1, aux, src, dst)

hanoi(3, "A", "B", "C")
`,
  }),
  builtin({
    slug: 'py-quick-sort',
    titleEn: 'Quick Sort (Python)',
    titleFa: 'مرتب‌سازی سریع (پایتون)',
    descriptionEn: 'In-place Lomuto partition Quick Sort traced via Pyodide.',
    descriptionFa: 'مرتب‌سازی سریع درجا با پارتیشن لوموتو در محیط پایتون.',
    engineMode: 'python',
    visualizationKind: 'chart',
    tags: ['sorting', 'recursion', 'array'],
    difficulty: 'intermediate',
    sourceCode: `arr = [35, 12, 48, 7, 29, 19, 41, 15]

def quicksort(lo, hi):
    if lo >= hi:
        return
    pivot = arr[hi]
    i = lo
    for j in range(lo, hi):
        if arr[j] <= pivot:
            arr[i], arr[j] = arr[j], arr[i]
            i += 1
    arr[i], arr[hi] = arr[hi], arr[i]
    quicksort(lo, i - 1)
    quicksort(i + 1, hi)

quicksort(0, len(arr) - 1)
`,
  }),
  builtin({
    slug: 'py-stack-lifo',
    titleEn: 'Stack Operations (Python)',
    titleFa: 'عملیات پشته (پایتون)',
    descriptionEn: 'LIFO push and pop operations visualized in a vertical stack container.',
    descriptionFa: 'نمایش عمودی عملیات افزودن و برداشتن در ساختار داده‌ی پشته.',
    engineMode: 'python',
    visualizationKind: 'stack',
    tags: ['stack'],
    difficulty: 'beginner',
    sourceCode: `stack = []
for x in [10, 20, 30, 40, 50]:
    stack.append(x)

top1 = stack.pop()
top2 = stack.pop()
stack.append(99)
top3 = stack.pop()
`,
  }),
] as const;