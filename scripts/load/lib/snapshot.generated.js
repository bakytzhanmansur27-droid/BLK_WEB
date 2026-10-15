// Сгенерировано scripts/load/gen-snapshot.ts из lib/data/supabase.ts — не править руками.
// Снимок кабинета: каждая таблица постранично по 1000 строк (первая страница — с count=exact),
// у inbox и audit_log — limit.
export const SNAPSHOT = [
  {
    "key": "institution",
    "table": "institution_settings",
    "select": "name,short_name,logo_path,accent,kind,bell,slots,grade_scale,weight_rk1,weight_rk2,weight_exam,final_formula,semester1_start,semester1_end,semester2_start,semester2_end,rk1_week,rk2_week,quality_score,attendance_min,updated_at",
    "order": "",
    "limit": null
  },
  {
    "key": "groups",
    "table": "groups",
    "select": "id,course,program,curator_id,headman_id",
    "order": "created_at.asc,id.asc",
    "limit": null
  },
  {
    "key": "rooms",
    "table": "rooms",
    "select": "id,name,capacity,building,type",
    "order": "id.asc",
    "limit": null
  },
  {
    "key": "subjects",
    "table": "subjects",
    "select": "id,name,credits",
    "order": "id.asc",
    "limit": null
  },
  {
    "key": "curriculum",
    "table": "curriculum",
    "select": "id,group_id,semester,subject_id,teacher_id,hours,credits",
    "order": "group_id.asc,semester.asc,subject_id.asc",
    "limit": null
  },
  {
    "key": "students",
    "table": "students",
    "select": "id,full_name,email,group_id,status,archived_at,avatar_path",
    "order": "created_at.desc,id.asc",
    "limit": null
  },
  {
    "key": "teachers",
    "table": "teachers",
    "select": "id,full_name,email,department,position,status,archived_at",
    "order": "created_at.desc,id.asc",
    "limit": null
  },
  {
    "key": "studentPrivate",
    "table": "student_private",
    "select": "student_id,iin",
    "order": "student_id.asc",
    "limit": null
  },
  {
    "key": "teacherPrivate",
    "table": "teacher_private",
    "select": "teacher_id,phone",
    "order": "teacher_id.asc",
    "limit": null
  },
  {
    "key": "teacherSubjects",
    "table": "teacher_subjects",
    "select": "teacher_id,subject_id",
    "order": "teacher_id.asc,subject_id.asc",
    "limit": null
  },
  {
    "key": "lessons",
    "table": "lessons",
    "select": "id,day,slot,group_id,subject_id,teacher_id,room_id,type",
    "order": "day.asc,slot.asc,group_id.asc",
    "limit": null
  },
  {
    "key": "grades",
    "table": "grades",
    "select": "student_id,subject_id,rk1,rk2,exam,updated_at",
    "order": "student_id.asc,subject_id.asc",
    "limit": null
  },
  {
    "key": "attendance",
    "table": "attendance",
    "select": "lesson_id,date,student_id,present,status,method,score,marked_at",
    "order": "date.asc,lesson_id.asc,student_id.asc",
    "limit": null
  },
  {
    "key": "notifications",
    "table": "notifications",
    "select": "id,title,message,type,audience,group_id,status,created_at",
    "order": "created_at.desc,id.asc",
    "limit": null
  },
  {
    "key": "inbox",
    "table": "inbox",
    "select": "id,kind,title,body,target,ref,key,notification_id,created_at,read_at",
    "order": "created_at.desc,id.asc",
    "limit": 200
  },
  {
    "key": "audit",
    "table": "audit_log",
    "select": "id,action,table_name,record_id,old_data,new_data,created_at",
    "order": "id.desc",
    "limit": 30
  },
  {
    "key": "materials",
    "table": "materials",
    "select": "id,teacher_id,group_id,subject_id,assignment_id,category,name,storage_path,size_bytes,created_at",
    "order": "created_at.desc,id.asc",
    "limit": null
  },
  {
    "key": "assignments",
    "table": "assignments",
    "select": "id,subject_id,group_id,teacher_id,title,description,deadline,max_score",
    "order": "deadline.asc,id.asc",
    "limit": null
  },
  {
    "key": "submissions",
    "table": "submissions",
    "select": "id,assignment_id,student_id,file_name,storage_path,size_bytes,status,grade,feedback,submitted_at,reviewed_at",
    "order": "submitted_at.desc,id.asc",
    "limit": null
  },
  {
    "key": "tests",
    "table": "tests",
    "select": "id,title,subject_id,group_id,teacher_id,time_limit_min,status,started_at,created_at",
    "order": "created_at.desc,id.asc",
    "limit": null
  },
  {
    "key": "testQuestions",
    "table": "test_questions",
    "select": "id,test_id,position,text,options",
    "order": "test_id.asc,position.asc",
    "limit": null
  },
  {
    "key": "testKeys",
    "table": "test_question_keys",
    "select": "question_id,correct_options",
    "order": "question_id.asc",
    "limit": null
  },
  {
    "key": "testResults",
    "table": "test_results",
    "select": "id,test_id,student_id,answers,correct_count,total,score,timed_out,submitted_at",
    "order": "submitted_at.asc,id.asc",
    "limit": null
  },
  {
    "key": "deanRequests",
    "table": "dean_requests",
    "select": "id,student_id,type,purpose,language,format,status,created_at",
    "order": "created_at.desc,id.desc",
    "limit": null
  }
];

/** Таблицы канала db:{uid} (postgres_changes без фильтра) */
export const REALTIME_TABLES = ["institution_settings","attendance","grades","assignments","submissions","materials","tests","test_results","notifications","dean_requests"];

export const INBOX_LIMIT = 200;
