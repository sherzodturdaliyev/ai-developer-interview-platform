import type { Level, SectionType } from "@prisma/client";

export interface SeedQuestion {
  type: SectionType;
  topic: string;
  level: Level;
  difficulty: number;
  prompt: string;
  rubric: { criterion: string; weight: number; description: string }[];
  maxScore: number;
}

// Hand-written fallback question bank with rubrics. These are static content, not AI output.
export const FALLBACK_QUESTIONS: SeedQuestion[] = [
  {
    type: "PROGRAMMING",
    topic: "JavaScript",
    level: "JUNIOR",
    difficulty: 1,
    prompt: "JavaScript'da `let`, `const` va `var` o'rtasidagi farqni tushuntiring.",
    rubric: [
      { criterion: "Scope", weight: 3, description: "var funksiya scope'i, let/const blok scope'i ekanini aytadi." },
      { criterion: "Hoisting va TDZ", weight: 3, description: "Hoisting va temporal dead zone haqida to'g'ri tushuntiradi." },
      { criterion: "Qayta tayinlash", weight: 4, description: "const qayta tayinlanmasligi, lekin obyekt ichki holati o'zgarishi mumkinligini aytadi." },
    ],
    maxScore: 10,
  },
  {
    type: "PROGRAMMING",
    topic: "TypeScript",
    level: "MIDDLE",
    difficulty: 3,
    prompt: "TypeScript'da `interface` va `type` farqi nima? Qaysi holatda qaysi birini tanlaysiz?",
    rubric: [
      { criterion: "Declaration merging", weight: 3, description: "Interface'lar birlashishi mumkinligini aytadi." },
      { criterion: "Union va mapped types", weight: 4, description: "Union, intersection va mapped type faqat type bilan ishlashini tushuntiradi." },
      { criterion: "Amaliy tanlov", weight: 3, description: "Aniq mezon bilan tanlovni asoslaydi." },
    ],
    maxScore: 10,
  },
  {
    type: "PROGRAMMING",
    topic: "Node.js",
    level: "SENIOR",
    difficulty: 4,
    prompt: "Node.js event loop fazalarini tushuntiring va `process.nextTick` hamda `setImmediate` farqini ayting.",
    rubric: [
      { criterion: "Event loop fazalari", weight: 4, description: "Timers, poll, check va close fazalarini to'g'ri sanaydi." },
      { criterion: "Microtask navbati", weight: 3, description: "nextTick va promise microtask'lari fazalar orasida bajarilishini aytadi." },
      { criterion: "Oqibatlar", weight: 3, description: "Blokirovka va starvation xavfini misol bilan tushuntiradi." },
    ],
    maxScore: 10,
  },
  {
    type: "ALGORITHMS",
    topic: "Massivlar",
    level: "JUNIOR",
    difficulty: 2,
    prompt: "Massivdagi ikkita sonning yig'indisi berilgan songa tengligini tekshiring. Yechim va vaqt murakkabligini tushuntiring.",
    rubric: [
      { criterion: "To'g'rilik", weight: 4, description: "Hash set yoki ikki ko'rsatkich bilan to'g'ri yechim beradi." },
      { criterion: "Murakkablik", weight: 3, description: "O(n) vaqt va O(n) xotirani to'g'ri baholaydi." },
      { criterion: "Chekka holatlar", weight: 3, description: "Bo'sh massiv va takrorlanuvchi qiymatlarni hisobga oladi." },
    ],
    maxScore: 10,
  },
  {
    type: "ALGORITHMS",
    topic: "Daraxtlar",
    level: "MIDDLE",
    difficulty: 3,
    prompt: "Binar daraxtning balandligini hisoblash algoritmini yozing. Rekursiv va iterativ yondashuvni solishtiring.",
    rubric: [
      { criterion: "Rekursiv yechim", weight: 4, description: "Asosiy holat va rekursiv qadamni to'g'ri yozadi." },
      { criterion: "Iterativ yechim", weight: 3, description: "BFS yoki stek bilan iterativ variantni beradi." },
      { criterion: "Tahlil", weight: 3, description: "Chuqur daraxtda stek to'lib ketish xavfini aytadi." },
    ],
    maxScore: 10,
  },
  {
    type: "ALGORITHMS",
    topic: "Dinamik dasturlash",
    level: "SENIOR",
    difficulty: 5,
    prompt: "Eng uzun umumiy qism ketma-ketlik (LCS) masalasini dinamik dasturlash bilan yeching va xotirani qanday kamaytirish mumkinligini ayting.",
    rubric: [
      { criterion: "Holat va o'tish", weight: 4, description: "dp holati va rekurrent munosabatni to'g'ri aniqlaydi." },
      { criterion: "Murakkablik", weight: 3, description: "O(n*m) vaqtni to'g'ri baholaydi." },
      { criterion: "Xotira optimallashtirish", weight: 3, description: "Ikki qatorga qisqartirishni tushuntiradi." },
    ],
    maxScore: 10,
  },
  {
    type: "DATABASE",
    topic: "SQL",
    level: "JUNIOR",
    difficulty: 1,
    prompt: "INNER JOIN va LEFT JOIN farqini misol bilan tushuntiring.",
    rubric: [
      { criterion: "INNER JOIN", weight: 3, description: "Faqat mos keladigan qatorlar qaytishini aytadi." },
      { criterion: "LEFT JOIN", weight: 4, description: "Chap jadvalning barcha qatorlari va NULL qiymatlarni tushuntiradi." },
      { criterion: "Misol", weight: 3, description: "Aniq jadval misoli keltiradi." },
    ],
    maxScore: 10,
  },
  {
    type: "DATABASE",
    topic: "Indekslar",
    level: "MIDDLE",
    difficulty: 3,
    prompt: "B-tree indeks qanday ishlaydi? Qachon indeks so'rovni sekinlashtirishi mumkin?",
    rubric: [
      { criterion: "Ishlash printsipi", weight: 4, description: "B-tree tuzilmasi va qidiruv murakkabligini tushuntiradi." },
      { criterion: "Yozish narxi", weight: 3, description: "INSERT/UPDATE'da indeks yangilanishi sekinlashtirishini aytadi." },
      { criterion: "Selektivlik", weight: 3, description: "Past selektiv ustunlarda indeks foydasizligini tushuntiradi." },
    ],
    maxScore: 10,
  },
  {
    type: "DATABASE",
    topic: "Tranzaksiyalar",
    level: "SENIOR",
    difficulty: 4,
    prompt: "Tranzaksiya izolyatsiya darajalarini va ularning anomaliyalarini (dirty read, non-repeatable read, phantom) tushuntiring.",
    rubric: [
      { criterion: "Darajalar", weight: 4, description: "Read committed, repeatable read, serializable'ni to'g'ri ta'riflaydi." },
      { criterion: "Anomaliyalar", weight: 4, description: "Har bir anomaliyani qaysi daraja oldini olishini aytadi." },
      { criterion: "Amaliyot", weight: 2, description: "PostgreSQL xatti-harakatiga misol keltiradi." },
    ],
    maxScore: 10,
  },
];
