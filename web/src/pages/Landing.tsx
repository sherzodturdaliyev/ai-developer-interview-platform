import { Link } from "react-router-dom";

export function Landing() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold text-indigo-700">AI Developer Interview</h1>
      <p className="mt-3 text-lg text-slate-700">
        Dasturchilarni kamera oldida, ovozli suhbat, matn va kod orqali baholash platformasi. Savollarni sun'iy intellekt tayyorlaydi va javoblarni baholaydi, yakuniy qarorni esa inson qabul qiladi.
      </p>
      <ul className="mt-6 list-disc space-y-1 pl-5 text-slate-700">
        <li>Nomzodlar uchun: dasturlash, algoritmlar va ma'lumotlar bazasi bo'yicha intervyu.</li>
        <li>Intervyu davomida kamera majburiy: video yozib olinadi va AI faqat tavsiya xarakterida belgilar qo'yadi. Qaror har doim inson qo'lida.</li>
        <li>HR va texnik rahbar uchun: vakansiyalar, intervyu sozlamalari, hisobotlar va inson xulosasi.</li>
        <li>Administrator uchun: rollar, a'zolar va audit jurnali.</li>
      </ul>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/login" className="rounded-md bg-indigo-600 px-5 py-2 font-medium text-white">Kirish</Link>
        <Link to="/register" className="rounded-md border border-slate-300 bg-white px-5 py-2 font-medium">Nomzod sifatida ro'yxatdan o'tish</Link>
      </div>
    </div>
  );
}
