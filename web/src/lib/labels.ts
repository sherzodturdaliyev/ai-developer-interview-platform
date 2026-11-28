import type { Role } from "./api";

export const ROLE_LABEL: Record<Role, string> = {
  CANDIDATE: "Nomzod",
  HR_MANAGER: "HR menejer",
  TECH_LEAD: "Texnik rahbar",
  ADMIN: "Administrator",
};
export const INTERVIEW_STATUS: Record<string, string> = {
  ASSIGNED: "Tayinlangan",
  IN_PROGRESS: "Jarayonda",
  COMPLETED: "Yakunlangan",
  CANCELLED: "Bekor qilingan",
};
export const REPORT_STATUS: Record<string, string> = { DRAFT: "Qoralama", READY: "Tayyor", REVIEWED: "Ko'rib chiqilgan" };
export const EVAL_STATUS: Record<string, string> = {
  PENDING: "Kutilmoqda",
  COMPLETED: "Baholangan",
  FAILED: "Baholanmadi",
  REQUIRES_REVIEW: "Inson ko'rigi kerak",
};
export const LEVEL: Record<string, string> = { JUNIOR: "Junior", MIDDLE: "Middle", SENIOR: "Senior" };
export const VACANCY_STATUS: Record<string, string> = { DRAFT: "Qoralama", OPEN: "Ochiq", CLOSED: "Yopiq" };
export const SECTION: Record<string, string> = { PROGRAMMING: "Dasturlash", ALGORITHMS: "Algoritmlar", DATABASE: "Ma'lumotlar bazasi" };
export const DECISION: Record<string, string> = { RECOMMEND: "Tavsiya etiladi", HOLD: "Kutib turish", NOT_RECOMMEND: "Tavsiya etilmaydi" };

export const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleString("uz-UZ", { dateStyle: "medium", timeStyle: "short" }) : "-");

export const PROCTORING_TYPE: Record<string, string> = {
  EXTRA_PERSON: "Kadrda boshqa odam",
  PHONE_VISIBLE: "Telefon ko'rindi",
  CANDIDATE_ABSENT: "Nomzod kadrda yo'q",
  CAMERA_BLOCKED: "Kamera to'silgan",
  CAMERA_LOST: "Kamera uzildi",
  TAB_HIDDEN: "Oyna yashirildi",
  PROCTORING_UNAVAILABLE: "AI tekshiruvi mavjud emas edi",
};
export const REVIEW_STATE: Record<string, string> = { OPEN: "Ko'rilmagan", DISMISSED: "Rad etilgan belgi", CONFIRMED: "Tasdiqlangan" };
