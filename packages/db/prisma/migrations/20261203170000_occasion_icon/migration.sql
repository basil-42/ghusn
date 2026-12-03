-- أيقونة المناسبة (D-178): اسم أيقونة تظهر في دائرتها حين لا توجد صورة؛ فارغ = تُستنتج من الاسم
ALTER TABLE "Occasion" ADD COLUMN "icon" VARCHAR(20);
