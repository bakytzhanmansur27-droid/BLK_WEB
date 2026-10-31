/**
 * Единый источник данных BLK_WEB.
 *
 * - types / seed        — схема и демо-данные
 * - calendar / grading  — сетка пар и шкала оценок
 * - selectors           — производные величины (нагрузка, посещаемость, GPA…)
 * - api / store         — чтение/запись; сейчас localStorage, позже — бэкенд
 * - provider            — React-контекст и хуки (useDatabase, useDataApi, …)
 */
export * from "./types";
export * from "./calendar";
export * from "./grading";
export * from "./selectors";
export * from "./files";
export * from "./import";
export * from "./schedule-import";
export * from "./curriculum-import";
export * from "./attendance";
export * from "./profile";
export * from "./inbox";
export * from "./institution";
export * from "./analytics";
export * from "./codes";
export * from "./groups";
export * from "./departments";
export * from "./specialties";
export * from "./modules";
export * from "./study-plan";
export * from "./transcript";
export * from "./test-kinds";
export * from "./payments";
export {
  ASSIGNMENT_DESCRIPTION_MAX,
  ASSIGNMENT_TITLE_MAX,
  DataError,
  LessonConflictError,
  type LessonSaveOptions,
  isCorrectAnswer,
  type AttendanceEntry,
  type DataApi,
  type MaterialInput,
  type ModuleVideoInput,
  type SolutionInput,
  type TestAnswers,
} from "./api";
export { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "./session";
