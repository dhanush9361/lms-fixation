import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ImportResult, UserManagementService } from '../../../services/user-management.service';
import {
  GENERIC_ERROR_MESSAGE,
  UNREADABLE_FILE_MESSAGE,
  isValidTemplate,
  readExcelFile,
  saveBlob,
  uploadErrorMessage,
  validateExcelFile,
} from '../../../services/bulk-upload.util';

@Component({
  selector: 'app-bulk-import-modal',
  templateUrl: './bulk-import-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class BulkImportModal {
  private readonly api = inject(UserManagementService);
  private readonly destroyRef = inject(DestroyRef);

  readonly closed = output<void>();
  /** Emitted once after at least one user was imported, so the page can show a toast. */
  readonly imported = output<ImportResult>();

  /** Ignores the result of an older file selection. */
  private pickId = 0;

  protected readonly file = signal<File | null>(null);
  protected readonly uploading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<ImportResult | null>(null);

  /** Used by Cancel / X. During an upload, closing the popup also stops the request. */
  protected close(): void {
    this.clear();
    this.result.set(null);
    this.closed.emit();
  }

  /** An accidental Esc must not stop a running upload. */
  protected onEscape(): void {
    if (!this.uploading()) this.close();
  }

  protected async pick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const f = input.files?.[0] ?? null;
    input.value = '';
    // Cancelling the file dialog changes nothing; a running upload keeps its own file.
    if (!f || this.uploading()) return;

    // A new selection replaces the old file, error and result.
    const pickId = ++this.pickId;
    this.file.set(null);
    this.error.set(null);
    this.result.set(null);

    const problem = validateExcelFile(f);
    if (problem) return this.error.set(problem);

    try {
      const copy = await readExcelFile(f);
      if (pickId === this.pickId) this.file.set(copy);
    } catch {
      if (pickId === this.pickId) this.error.set(UNREADABLE_FILE_MESSAGE);
    }
  }

  protected clear(): void {
    this.pickId++;
    this.file.set(null);
    this.error.set(null);
  }

  protected downloadTemplate(event: Event): void {
    event.preventDefault();
    this.api
      .downloadTemplate()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          if (!isValidTemplate(blob)) return this.error.set(GENERIC_ERROR_MESSAGE);
          this.error.set(null);
          saveBlob(blob, 'Import Users - sample Excel template.xlsx');
        },
        error: () => this.error.set(GENERIC_ERROR_MESSAGE),
      });
  }

  protected upload(): void {
    const f = this.file();
    if (!f || this.uploading()) return;
    this.uploading.set(true);
    this.error.set(null);

    this.api
      .importUsers(f)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.uploading.set(false);
          this.file.set(null);
          this.result.set(r);
          if (r.imported > 0 || (r.failed === 0 && r.total > 0)) this.imported.emit(r);
          if (r.failed === 0) this.closed.emit();
        },
        error: (e: HttpErrorResponse) => {
          this.uploading.set(false);
          // The selected file is kept, so the user can click Upload again to retry.
          this.error.set(uploadErrorMessage(e));
        },
      });
  }

  protected downloadErrors(): void {
    const r = this.result();
    if (!r) return;
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = ['Row,Email,Reason', ...r.errors.map((e) => [e.row || '', esc(e.email), esc(e.reason)].join(','))].join('\n');
    saveBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), 'users-import-errors.csv');
  }
}