import {
  formatClock,
  formatShortDate,
  shortName,
  subjectName,
  type Database,
} from "@/lib/data";
import type {
  ActiveTest,
  Assignment,
  AttachedFile,
  CourseModule,
} from "@/components/student/data";
import { commonMaterials, moduleViews } from "./modules-data";

/**
 * «Как видит студент»: модули группы × дисциплины преподавателя в том виде,
 * в каком их показывает кабинет студента (CourseModuleView), — с реальными
 * данными, включая скрытые от студентов (бейдж «Черновик»). Задания — как у
 * студента, который ещё ничего не сдал; тесты — карточка без вопросов.
 * Только чтение: ничего не пишет.
 */
export type PreviewModule = CourseModule & {
  /** Скрыт от студентов — в предпросмотре с бейджем «Черновик» */
  draft: boolean;
};

export type PreviewTest = { test: ActiveTest; draft: boolean };

export type ModulePreviewData = {
  subject: string;
  modules: PreviewModule[];
  /** «Общее» — материалы дисциплины для всех групп */
  common: AttachedFile[];
  tests: PreviewTest[];
};

const file = ({ id, name, size, storagePath }: AttachedFile): AttachedFile => ({
  id,
  name,
  size,
  storagePath,
});

export function modulePreview(
  db: Database,
  teacherId: string,
  group: string,
  subjectId: string,
): ModulePreviewData {
  const subject = subjectName(db, subjectId);
  const modules = moduleViews(db, teacherId, group, subjectId).map(
    (view): PreviewModule => ({
      module: view.module,
      draft: view.module.hidden,
      files: view.files.map(file),
      videos: view.videos,
      assignments: view.assignments.map(
        ({ assignment: a, files }): Assignment => ({
          id: a.id,
          moduleId: a.moduleId,
          subjectId: a.subjectId,
          subject,
          title: a.title,
          deadline: `${formatShortDate(a.deadline)}, ${formatClock(a.deadline)}`,
          deadlineAt: a.deadline,
          status: "Не сдано",
          description: a.description,
          maxScore: a.maxScore,
          answer: "",
          returned: false,
          files: files.map(file),
        }),
      ),
    }),
  );
  const teacher = db.teachers.find((t) => t.id === teacherId);
  const tests = db.tests
    .filter(
      (t) =>
        t.teacherId === teacherId &&
        t.group === group &&
        t.subjectId === subjectId &&
        t.status !== "Завершен",
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .map((t): PreviewTest => ({
      draft: t.status === "Черновик",
      test: {
        id: t.id,
        title: t.title,
        kind: t.kind,
        subject,
        teacher: teacher ? shortName(teacher.name) : "",
        minutes: t.timeLimit,
        // Вопросы и ответы в предпросмотре не показываются — только число
        questions: db.testQuestions
          .filter((q) => q.testId === t.id)
          .map(({ id }) => ({ id, text: "", options: [] })),
        finished: false,
      },
    }));
  return {
    subject,
    modules,
    common: commonMaterials(db, teacherId, subjectId).map(file),
    tests,
  };
}
