import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, timeout } from 'rxjs';

import { environment } from '../../environments/environment';

/** Shapes of LearnerDashboardDto.Response on the backend. */
export interface CourseStatus {
  completed: number;
  inProgress: number;
  notStarted: number;
}

export interface QuizScore {
  courseId: number;
  courseName: string;
  quizName: string;
  score: number;
  maxScore: number;
  /** 0-100, whole percent */
  percentage: number;
  passed: boolean;
}

export interface TrainingRecord {
  courseId: number;
  courseName: string;
  totalMinutes: number;
}

export interface LearnerDashboardData {
  passedQuizzes: number;
  /** Pass mark used for "Passed Quizzes" (the LMS has no per-quiz pass mark). */
  passPercent: number;
  enrolledCourses: number;
  completedCourses: number;
  inProgressCourses: number;
  notStartedCourses: number;
  courseStatus: CourseStatus;
  quizCourses: { id: number; name: string }[];
  quizScores: QuizScore[];
  trainingTime: TrainingRecord[];
}

interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

/** If the server does not answer within this time, the dashboard shows the error with Retry. */
const REQUEST_TIMEOUT_MS = 15000;

/** Turns null / undefined / negative / non-numeric values into 0. */
const toCount = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * GET /api/dashboard/learner - ONE request, every number is computed by the server for the logged-in learner.
 * Errors stay HttpErrorResponse so the dashboard can switch on error.status (0 / 401 / 5xx).
 * A request that takes too long fails with a TimeoutError.
 */
@Injectable({ providedIn: 'root' })
export class LearnerDashboardService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiBaseUrl}/api/dashboard/learner`;

  getDashboard(): Observable<LearnerDashboardData> {
    return this.http.get<ApiResponse<LearnerDashboardData>>(this.url).pipe(
      timeout({ first: REQUEST_TIMEOUT_MS }),
      map((res) => this.normalize(res)),
    );
  }

  private normalize(res: ApiResponse<LearnerDashboardData> | null): LearnerDashboardData {
    // A failed or empty response must show the error + Retry, not a blank dashboard.
    if (!res || res.success === false || !res.data) {
      throw new Error(res?.message || 'Invalid dashboard response');
    }

    const data = res.data;
    const status = data.courseStatus;

    return {
      ...data,
      // Cards use the same numbers as the pie chart, so the two can never differ.
      completedCourses: status ? toCount(status.completed) : data.completedCourses,
      inProgressCourses: status ? toCount(status.inProgress) : data.inProgressCourses,
      notStartedCourses: status ? toCount(status.notStarted) : data.notStartedCourses,
      // Passed Quizzes: counted from the same quiz list; failed quizzes are never counted.
      passedQuizzes: Array.isArray(data.quizScores)
        ? this.countPassed(data.quizScores)
        : toCount(data.passedQuizzes),
      quizScores: data.quizScores ?? [],
      // Study time is never null, negative or NaN on the chart.
      trainingTime: (data.trainingTime ?? []).map((record) => ({
        ...record,
        totalMinutes: Math.round(toCount(record.totalMinutes)),
      })),
    };
  }

  /** A quiz is counted once, even if the list has more than one passed attempt of it. */
  private countPassed(scores: QuizScore[]): number {
    return new Set(
      scores
        .filter((quiz) => quiz.passed === true)
        .map((quiz) => `${quiz.courseId}|${quiz.quizName}`),
    ).size;
  }
}