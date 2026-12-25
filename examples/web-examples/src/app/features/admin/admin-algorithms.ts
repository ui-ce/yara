import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AlgorithmCatalogService } from '../../core/services/algorithm-catalog.service';
import { LanguageService } from '../../core/services/language.service';
import { getTagLabel } from '../../core/data/builtin-algorithms';
import type {
  AlgorithmRecord,
  AlgorithmStatus,
} from '../../core/models/algorithm-catalog.model';

@Component({
  selector: 'algo-admin-algorithms',
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-algorithms.html',
  styleUrl: './admin-algorithms.scss',
})
export class AdminAlgorithmsPage implements OnInit {
  protected readonly statusTabs: Array<{ value: AlgorithmStatus | 'all'; label: string }> = [
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'all', label: 'All' },
  ];

  protected statusFilter: AlgorithmStatus | 'all' = 'pending';
  protected records: AlgorithmRecord[] = [];
  protected reviewNotes: Record<string, string> = {};

  protected isLoading = false;
  protected isSeeding = false;
  protected busyId: string | null = null;
  protected bannerMessage: string | null = null;
  protected errorMessage: string | null = null;

  public constructor(
    private readonly catalogService: AlgorithmCatalogService,
    protected readonly languageService: LanguageService,
  ) {}

  public ngOnInit(): void {
    void this.load();
  }

  protected setFilter(status: AlgorithmStatus | 'all'): void {
    if (this.statusFilter === status) {
      return;
    }
    this.statusFilter = status;
    void this.load();
  }

  protected async load(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = null;

    const { records, error } = await this.catalogService.listForAdmin(this.statusFilter);
    this.isLoading = false;

    if (error) {
      this.errorMessage = error;
      this.records = [];
      return;
    }

    this.records = records;
    for (const rec of records) {
      if (!(rec.id in this.reviewNotes)) {
        this.reviewNotes[rec.id] = rec.reviewNote ?? '';
      }
    }
  }

  protected async review(record: AlgorithmRecord, decision: 'approved' | 'rejected'): Promise<void> {
    this.busyId = record.id;
    this.bannerMessage = null;
    this.errorMessage = null;

    const note = this.reviewNotes[record.id] ?? '';
    const { error } = await this.catalogService.reviewAlgorithm(record.id, decision, note);
    this.busyId = null;

    if (error) {
      this.errorMessage = error;
      return;
    }

    this.bannerMessage =
      decision === 'approved'
        ? `Approved "${record.titleEn}" and published to the catalog.`
        : `Marked "${record.titleEn}" as rejected.`;
    await this.load();
  }

  protected async remove(record: AlgorithmRecord): Promise<void> {
    this.busyId = record.id;
    this.bannerMessage = null;
    this.errorMessage = null;

    const { error } = await this.catalogService.deleteAlgorithm(record.id);
    this.busyId = null;

    if (error) {
      this.errorMessage = error;
      return;
    }

    this.bannerMessage = `Deleted "${record.titleEn}".`;
    await this.load();
  }

  protected async seedBuiltins(): Promise<void> {
    this.isSeeding = true;
    this.bannerMessage = null;
    this.errorMessage = null;

    const { inserted, error } = await this.catalogService.seedBuiltinsToDatabase();
    this.isSeeding = false;

    if (error) {
      this.errorMessage = error;
      return;
    }

    this.bannerMessage =
      inserted > 0
        ? `Seeded ${inserted} built-in algorithm(s) into custom_algorithms.`
        : 'All built-in algorithms are already present in custom_algorithms.';
    await this.load();
  }

  protected exportCurrentAsText(): void {
    const bundle = this.catalogService.exportAsTextBundle(this.records);
    const blob = new Blob([bundle], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `yara-algorithms-${this.statusFilter}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  protected tagLabel(tagId: string): string {
    return getTagLabel(tagId, this.languageService.currentLanguage());
  }
}