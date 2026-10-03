import {
  FileArchive,
  FileSpreadsheet,
  FileText,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { fileExtension } from "@/lib/data";

/** Иконка файла по расширению. */
export function fileIcon(name: string): LucideIcon {
  const ext = fileExtension(name);
  if ([".ppt", ".pptx"].includes(ext)) return Presentation;
  if ([".xls", ".xlsx"].includes(ext)) return FileSpreadsheet;
  if (ext === ".zip") return FileArchive;
  return FileText;
}
