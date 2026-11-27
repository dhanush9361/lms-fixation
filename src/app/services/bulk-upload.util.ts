import { HttpErrorResponse } from '@angular/common/http';

/** 10 MB is allowed (inclusive). */
export const MAX_BYTES = 10 * 1024 * 1024;

export const INVALID_FILE_MESSAGE = 'Please select a valid Excel file.';
export const FILE_TOO_LARGE_MESSAGE = 'File exceeds the maximum allowed size of 10 MB.';
export const UNREADABLE_FILE_MESSAGE =
  'Unable to read the selected file. Close it in other programs and select it again.';
export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again later.';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Returns the error for a file that must not be uploaded, otherwise null. */
export function validateExcelFile(file: File): string | null {
  if (!file.name.toLowerCase().endsWith('.xlsx')) return INVALID_FILE_MESSAGE;
  if (file.size > MAX_BYTES) return FILE_TOO_LARGE_MESSAGE;
  return null;
}

/**
 * Copies the file into memory when it is selected, so a later change / lock on the disk file
 * (e.g. open in Excel) cannot break the upload. "USERS.XLSX" is sent as "USERS.xlsx".
 */
export async function readExcelFile(file: File): Promise<File> {
  const content = await file.arrayBuffer();
  return new File([content], file.name.replace(/\.xlsx$/i, '.xlsx'), { type: file.type || XLSX_TYPE });
}

/** Message for a failed upload. The server's own message is shown for 4xx (wrong template, bad rows ...). */
export function uploadErrorMessage(error: HttpErrorResponse): string {
  if (error?.status === 413) return FILE_TOO_LARGE_MESSAGE;
  if (error?.status === 401) return 'Your session has expired. Please log in again.';
  if (error?.status >= 400 && error.status < 500) {
    const message: unknown = error.error?.message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return GENERIC_ERROR_MESSAGE;
}

/** A template download must be a real file, not an empty body or a JSON error. */
export function isValidTemplate(blob: Blob | null): blob is Blob {
  return !!blob && blob.size > 0 && !blob.type.includes('json') && !blob.type.includes('html');
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked a little later so every browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}