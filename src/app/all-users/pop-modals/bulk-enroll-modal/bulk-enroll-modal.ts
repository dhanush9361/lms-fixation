import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EnrollImportResult, ImportRowError, UnenrollImportResult, UserManagementService } from '../../../services/user-management.service';
import {
  GENERIC_ERROR_MESSAGE,
  UNREADABLE_FILE_MESSAGE,
  isValidTemplate,
  readExcelFile,
  saveBlob,
  uploadErrorMessage,
  validateExcelFile,
} from '../../../services/bulk-upload.util';

/**
 * Bulk Users menu - enroll / unenroll work from an Excel sheet:
 *  - mode 'enroll'   : user + course per row; missing users are created, then enrolled.
 *  - mode 'unenroll' : email + course per row; the user is unenrolled only if he is enrolled in that course,
 *                      every other row is reported with its reason.
 */
@Component({
  selector: 'app-bulk-enroll-modal',
  templateUrl: './bulk-enroll-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class BulkEnrollModal {
  private readonly api = inject(UserManagementService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = input.required<'enroll' | 'unenroll'>();

  readonly closed = output<void>();
  /** 'enroll': emitted when at least one user was enrolled / created. */
  readonly imported = output<EnrollImportResult>();
  /** 'unenroll': emitted when at least one enrollment was removed. */
  readonly unenrolled = output<UnenrollImportResult>();

  protected readonly isEnroll = computed(() => this.mode() === 'enroll');
  /** Ignores the result of an older file selection. */
  private pickId = 0;

  protected readonly file = signal<File | null>(null);
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly enrollResult = signal<EnrollImportResult | null>(null);
  protected readonly unenrollResult = signal<UnenrollImportResult | null>(null);

  protected readonly hasResult = computed(() => !!this.enrollResult() || !!this.unenrollResult());
  /** Rejected rows of whichever result is showing. */
  protected readonly failedRows = computed<ImportRowError[]>(
    () => (this.enrollResult() ?? this.unenrollResult())?.errors ?? [],
  );

  /** Used by Cancel / X. During an upload, closing the popup also stops the request. */
  protected close(): void {
    this.clear();
    this.enrollResult.set(null);
    this.unenrollResult.set(null);
    this.closed.emit();
  }

  /** An accidental Esc must not stop a running upload. */
  protected onEscape(): void {
    if (!this.submitting()) this.close();
  }

  protected async pick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const f = input.files?.[0] ?? null;
    input.value = '';
    // Cancelling the file dialog changes nothing; a running upload keeps its own file.
    if (!f || this.submitting()) return;

    // A new selection replaces the old file, error and result.
    const pickId = ++this.pickId;
    this.file.set(null);
    this.error.set(null);
    this.enrollResult.set(null);
    this.unenrollResult.set(null);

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
    const mode = this.mode();
    (mode === 'enroll' ? this.api.downloadEnrollTemplate() : this.api.downloadUnenrollTemplate())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          if (!isValidTemplate(blob)) return this.error.set(GENERIC_ERROR_MESSAGE);
          this.error.set(null);
          const operation = mode === 'enroll' ? 'Bulk Enrollment' : 'Bulk Unenrollment';
          saveBlob(blob, `${operation} - sample Excel template.xlsx`);
        },
        error: () => this.error.set(GENERIC_ERROR_MESSAGE),
      });
  }

  protected upload(): void {
    const f = this.file();
    if (!f || this.submitting()) return;
    this.submitting.set(true);
    this.error.set(null);

    if (this.isEnroll()) {
      this.api
        .importEnrollments(f)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (r) => {
            this.done();
            this.enrollResult.set(r);
            if (r.enrolled > 0 || r.usersCreated > 0 || (r.failed === 0 && r.total > 0)) this.imported.emit(r);
            if (r.failed === 0) this.closed.emit();
          },
          error: (e: HttpErrorResponse) => this.fail(e),
        });
    } else {
      this.api
        .importUnenrollments(f)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (r) => {
            this.done();
            this.unenrollResult.set(r);
            if (r.unenrolled > 0 || (r.failed === 0 && r.total > 0)) this.unenrolled.emit(r);
            if (r.failed === 0) this.closed.emit();
          },
          error: (e: HttpErrorResponse) => this.fail(e),
        });
    }
  }

  private done(): void {
    this.submitting.set(false);
    this.file.set(null);
  }

  private fail(e: HttpErrorResponse): void {
    this.submitting.set(false);
    // The selected file is kept, so the user can click Upload again to retry.
    this.error.set(uploadErrorMessage(e));
  }

  protected downloadErrors(): void {
    const rows = this.failedRows();
    if (!rows.length) return;
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = ['Row,Email,Reason', ...rows.map((e) => [e.row || '', esc(e.email), esc(e.reason)].join(','))].join('\n');
    saveBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `${this.mode()}-users-errors.csv`);
  }
}