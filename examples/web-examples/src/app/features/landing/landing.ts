import { Component, Injectable, OnInit, effect, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AlgoHeader, type HeaderNavLink } from '../../layout/header/header';
import { AlgoFooter } from '../../layout/footer/footer';
import { AlgoButton } from '../../design-system/button/button';
import { AlgoPickerCard } from './algo-picker-card/algo-picker-card';
import { MiniSortDemo } from './mini-sort-demo/mini-sort-demo';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { translate } from '../../core/i18n/translations';
import { ThemeService } from '../../core/services/theme.service';
import { LanguageService, type Language } from '../../core/services/language.service';
import { AuthService } from '../../core/services/auth.service';
import { AlgorithmCatalogService } from '../../core/services/algorithm-catalog.service';
import { getTagLabel } from '../../core/data/builtin-algorithms';
import type { AlgorithmRecord } from '../../core/models/algorithm-catalog.model';
import type { AlgorithmData } from '../../components/home/models/algorithm-data.type';

export type AlgorithmCategory = 'sorting' | 'searching' | 'graph';

export interface LandingAlgorithm extends AlgorithmData {
  readonly category: AlgorithmCategory;
}

// Built-in starter slugs that already exist in the fixed Sorting / Graph / Searching
// curriculum above. Hidden from the Landing page's Community showcase to avoid
// feeling repetitive, while remaining available in the /custom-algorithm playground.
const CURRICULUM_DUPLICATE_SLUGS = new Set([
  'nl-bubble-sort',
  'nl-insertion-sort',
  'nl-binary-search',
  'nl-bfs-graph',
  'nl-dfs-graph',
  'py-quick-sort',
]);

export const LANDING_ALGORITHMS: LandingAlgorithm[] = [
  {
    nameKey: 'home.algorithm.bubbleSort.name',
    classKey: 'home.algorithm.bubbleSort.class',
    descriptionKey: 'home.algorithm.bubbleSort.description',
    imgUrl: 'bubble-sort.jpg',
    route: 'algorithms/bubble-sort',
    category: 'sorting',
  },
  {
    nameKey: 'home.algorithm.mergeSort.name',
    classKey: 'home.algorithm.mergeSort.class',
    descriptionKey: 'home.algorithm.mergeSort.description',
    imgUrl: 'merge-sort.jpg',
    route: 'algorithms/merge-sort',
    category: 'sorting',
  },
  {
    nameKey: 'home.algorithm.quickSort.name',
    classKey: 'home.algorithm.quickSort.class',
    descriptionKey: 'home.algorithm.quickSort.description',
    imgUrl: 'quick-sort.jpg',
    route: 'algorithms/quick-sort',
    category: 'sorting',
  },
  {
    nameKey: 'home.algorithm.selectionSort.name',
    classKey: 'home.algorithm.selectionSort.class',
    descriptionKey: 'home.algorithm.selectionSort.description',
    imgUrl: 'selection-sort.jpg',
    route: 'algorithms/selection-sort',
    category: 'sorting',
  },
  {
    nameKey: 'home.algorithm.insertionSort.name',
    classKey: 'home.algorithm.insertionSort.class',
    descriptionKey: 'home.algorithm.insertionSort.description',
    imgUrl: 'insertion-sort.jpg',
    route: 'algorithms/insertion-sort',
    category: 'sorting',
  },
  {
    nameKey: 'home.algorithm.linearSearch.name',
    classKey: 'home.algorithm.linearSearch.class',
    descriptionKey: 'home.algorithm.linearSearch.description',
    imgUrl: 'linear-search.jpg',
    route: 'algorithms/linear-search',
    category: 'searching',
  },
  {
    nameKey: 'home.algorithm.binarySearch.name',
    classKey: 'home.algorithm.binarySearch.class',
    descriptionKey: 'home.algorithm.binarySearch.description',
    imgUrl: 'binary-search.jpg',
    route: 'algorithms/binary-search',
    category: 'searching',
  },
  {
    nameKey: 'home.algorithm.dfs.name',
    classKey: 'home.algorithm.dfs.class',
    descriptionKey: 'home.algorithm.dfs.description',
    imgUrl: 'dfs.png',
    route: 'algorithms/dfs',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.bfs.name',
    classKey: 'home.algorithm.bfs.class',
    descriptionKey: 'home.algorithm.bfs.description',
    imgUrl: 'bfs.png',
    route: 'algorithms/bfs',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.aStar.name',
    classKey: 'home.algorithm.aStar.class',
    descriptionKey: 'home.algorithm.aStar.description',
    imgUrl: 'a-star.png',
    route: 'algorithms/a-star',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.dijkstra.name',
    classKey: 'home.algorithm.dijkstra.class',
    descriptionKey: 'home.algorithm.dijkstra.description',
    imgUrl: 'dijkstra.png',
    route: 'algorithms/dijkstra',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.graphExplorer.name',
    classKey: 'home.algorithm.graphExplorer.class',
    descriptionKey: 'home.algorithm.graphExplorer.description',
    imgUrl: '',
    route: 'graph-explorer/conductance',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.graphBfs.name',
    classKey: 'home.algorithm.graphBfs.class',
    descriptionKey: 'home.algorithm.graphBfs.description',
    imgUrl: '',
    route: 'graph-explorer/bfs',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.dfsCycle.name',
    classKey: 'home.algorithm.dfsCycle.class',
    descriptionKey: 'home.algorithm.dfsCycle.description',
    imgUrl: '',
    route: 'graph-explorer/dfs-cycle',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.connectedComponents.name',
    classKey: 'home.algorithm.connectedComponents.class',
    descriptionKey: 'home.algorithm.connectedComponents.description',
    imgUrl: '',
    route: 'graph-explorer/components',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.primMst.name',
    classKey: 'home.algorithm.primMst.class',
    descriptionKey: 'home.algorithm.primMst.description',
    imgUrl: '',
    route: 'graph-explorer/prim',
    category: 'graph',
  },
  {
    nameKey: 'home.algorithm.kruskalMst.name',
    classKey: 'home.algorithm.kruskalMst.class',
    descriptionKey: 'home.algorithm.kruskalMst.description',
    imgUrl: '',
    route: 'graph-explorer/kruskal',
    category: 'graph',
  },
];

interface TourItem {
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly image: string;
  readonly ctaRoute: string;
}

const TOUR_ITEMS: TourItem[] = [
  {
    titleKey: 'landing.tour.learn.title',
    descriptionKey: 'landing.tour.learn.description',
    image: 'learn.webp',
    ctaRoute: 'algorithms/bubble-sort',
  },
  {
    titleKey: 'landing.tour.practice.title',
    descriptionKey: 'landing.tour.practice.description',
    image: 'practice.webp',
    ctaRoute: 'algorithms/bubble-sort',
  },
  {
    titleKey: 'landing.tour.test.title',
    descriptionKey: 'landing.tour.test.description',
    image: 'test.webp',
    ctaRoute: 'algorithms/bubble-sort/test',
  },
];

@Injectable()
class LandingLockedThemeService {
  public readonly themeMode = signal<'light' | 'dark'>('dark');
  public toggle(): void {}
}

@Injectable()
class LandingLockedLanguageService {
  public readonly currentLanguage = signal<Language>('en');
  public toggle(): void {}
  public set(): void {}
}

@Component({
  selector: 'algo-landing',
  imports: [AlgoHeader, AlgoFooter, AlgoButton, AlgoPickerCard, MiniSortDemo, TranslatePipe, RouterLink],
  host: {
    'data-theme': 'dark',
    dir: 'ltr',
    lang: 'en',
  },
  providers: [
    { provide: ThemeService, useClass: LandingLockedThemeService },
    { provide: LanguageService, useClass: LandingLockedLanguageService },
  ],
  templateUrl: './landing.html',
  styleUrl: './landing.scss',
})
export class Landing implements OnInit {
  protected readonly sortingAlgorithms = LANDING_ALGORITHMS.filter((a) => a.category === 'sorting');
  protected readonly searchingAlgorithms = LANDING_ALGORITHMS.filter((a) => a.category === 'searching');
  protected readonly graphAlgorithms = LANDING_ALGORITHMS.filter((a) => a.category === 'graph');
  protected readonly tourItems = TOUR_ITEMS;

  protected selectedCommunityTag: string | null = null;
  protected readonly myAlgorithms = signal<AlgorithmRecord[]>([]);
  protected readonly isLoadingMine = signal(false);

  public constructor(
    private readonly _router: Router,
    protected readonly themeService: ThemeService,
    protected readonly languageService: LanguageService,
    protected readonly authService: AuthService,
    protected readonly algorithmCatalog: AlgorithmCatalogService,
  ) {
    effect(() => {
      const user = this.authService.currentUser();
      if (!user) {
        this.myAlgorithms.set([]);
        return;
      }
      void this.refreshMyAlgorithms();
    });
  }

  public ngOnInit(): void {
    void this.algorithmCatalog.loadApproved();
  }

  protected get navLinks(): HeaderNavLink[] {
    const lang = this.languageService.currentLanguage();
    return [
      { label: translate('landing.nav.algorithms', lang), targetId: 'landing-picker' },
      { label: translate('landing.nav.features', lang), targetId: 'landing-features' },
      { label: translate('landing.nav.tour', lang), targetId: 'landing-tour' },
      { label: translate('landing.nav.quiz', lang), targetId: 'landing-quiz' },
      { label: translate('landing.nav.compare', lang), targetId: 'landing-battle' },
    ];
  }

  protected get communityAlgorithms(): AlgorithmRecord[] {
    return this.algorithmCatalog
      .approvedAlgorithms()
      .filter((item) => !(item.isBuiltin && item.slug && CURRICULUM_DUPLICATE_SLUGS.has(item.slug)));
  }

  protected get communityTags(): string[] {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const item of this.communityAlgorithms) {
      for (const tag of item.tags) {
        if (!seen.has(tag)) {
          seen.add(tag);
          tags.push(tag);
        }
      }
    }
    return tags;
  }

  protected get filteredCommunityAlgorithms(): AlgorithmRecord[] {
    const tag = this.selectedCommunityTag;
    if (!tag) {
      return this.communityAlgorithms;
    }
    return this.communityAlgorithms.filter((item) => item.tags.includes(tag));
  }

  protected selectCommunityTag(tag: string | null): void {
    this.selectedCommunityTag = this.selectedCommunityTag === tag ? null : tag;
  }

  protected tagLabel(tagId: string): string {
    return getTagLabel(tagId, 'en');
  }

  protected addAlgorithmForCategory(tag: string | null): void {
    void this._router.navigate(['/submit-algorithm'], {
      queryParams: tag ? { tag } : undefined,
    });
  }

  protected openPlayground(): void {
    void this._router.navigate(['/custom-algorithm']);
  }

  protected openCustomAlgorithm(record: AlgorithmRecord): void {
    void this._router.navigate(['/custom-algorithm'], {
      queryParams: { id: record.id },
    });
  }

  protected statusLabel(status: AlgorithmRecord['status']): string {
    if (status === 'approved') return 'Approved';
    if (status === 'rejected') return 'Rejected';
    return 'Pending Review';
  }

  protected goToRoute(route: string): void {
    this._router.navigateByUrl(`/${route}`);
  }

  protected goToRegister(): void {
    this._router.navigateByUrl('/register');
  }

  protected goToLogin(): void {
    this._router.navigateByUrl('/login');
  }

  protected goToQuiz(): void {
    this._router.navigateByUrl('/algorithms/bubble-sort/test');
  }

  protected scrollToDemo(): void {
    document.getElementById('landing-hero-demo')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  protected scrollToPicker(): void {
    document.getElementById('landing-picker')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected tourImagePath(image: string): string {
    return `/screenshots/${image}`;
  }

  private async refreshMyAlgorithms(): Promise<void> {
    this.isLoadingMine.set(true);
    try {
      const { records } = await this.algorithmCatalog.listMySubmissions();
      this.myAlgorithms.set(records);
    } finally {
      this.isLoadingMine.set(false);
    }
  }
}