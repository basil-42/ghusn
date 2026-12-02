import { Amiri, IBM_Plex_Sans_Arabic } from "next/font/google";
import localFont from "next/font/local";

// خطوط الهوية (brand-identity §3) — مشتركة بين قوالب الجذر (التشغيل والمتجر)
//
// التحميل المسبق (D-167): ملفات IBM Plex العربية فقط — خط الواجهة الأول. Amiri وCormorant واللاتيني تُطلب
// عند أول استخدام (display: swap). كانت 15 ملفاً تُطلب بأولوية عالية في كل صفحة فتزاحم صورة البانر
// على شبكة الجوال (LCP 4.7 ث في PageSpeed). `subsets` يحدد ما يُحمَّل مسبقاً فقط؛ الأرقام واللاتيني
// باقية عبر unicode-range.
export const plex = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex",
  display: "swap",
});
export const amiri = Amiri({
  subsets: ["arabic"],
  weight: ["400", "700"],
  variable: "--font-amiri",
  display: "swap",
  preload: false,
});
// عناوين الإنجليزي: ملفات محلية (OFL، من Fontsource) — تنزيلها من Google أثناء البناء يفشل في CI
export const cormorant = localFont({
  src: [
    { path: "../fonts/cormorant-garamond/cormorant-garamond-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/cormorant-garamond/cormorant-garamond-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/cormorant-garamond/cormorant-garamond-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-cormorant",
  display: "swap",
  preload: false,
});
export const fontVariables = `${plex.variable} ${amiri.variable} ${cormorant.variable}`;
